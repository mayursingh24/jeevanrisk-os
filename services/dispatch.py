"""112-grade automated ambulance dispatch, capability matching, and re-routing engine."""
from flask import g

from data import add_event, log_system, notify, query, save, save_emergency
from services.matching import eta_minutes, haversine_km, rank_hospitals
from util import ApiError, new_id, now_ms


def _vehicle_penalty(emergency, fleet):
    sev = emergency.get("severity", "moderate")
    cat = emergency.get("category", "other")
    vtype = fleet.get("vehicle_type", "bls")
    if cat in ("rescue", "fire", "disaster") and vtype == "rescue":
        return -2.0
    if sev in ("critical", "high"):
        return {"icu_mobile": -2.0, "als": -1.5, "bls": 1.0, "rescue": 1.5}.get(vtype, 0.0)
    return 0.0


def pick_best_ambulance(emergency, exclude_uids=None):
    """Select the nearest suitable AVAILABLE ambulance."""
    excluded = set(exclude_uids or [])
    candidates = []
    for f in query("ambulances", ("status", "==", "AVAILABLE")):
        if f["uid"] in excluded or f.get("active_assignment"):
            continue
        km = None
        if f.get("lat") is not None and f.get("lng") is not None:
            km = haversine_km(emergency["lat"], emergency["lng"], f["lat"], f["lng"])
        sort_km = km if km is not None else 9999.0
        score_key = (sort_km + _vehicle_penalty(emergency, f), sort_km)
        candidates.append((score_key, km, f))
    if not candidates:
        return None, None
    candidates.sort(key=lambda x: x[0])
    _, best_km, best_fleet = candidates[0]
    return best_fleet, best_km


def assign_ambulance(e, fleet, actor_name, auto=False):
    if e["status"] != "reported":
        raise ApiError("This emergency already has an ambulance assigned", 409)
    if fleet.get("status") != "AVAILABLE":
        raise ApiError("That vehicle is not available", 409)

    ts, aid = now_ms(), new_id("AS")
    eta = None
    if fleet.get("lat") is not None and fleet.get("lng") is not None:
        eta = eta_minutes(haversine_km(e["lat"], e["lng"], fleet["lat"], fleet["lng"]))

    save("fleet_assignments", aid, {
        "emergency_id": e["id"],
        "fleet_uid": fleet["uid"],
        "hospital_uid": e.get("hospital_uid"),
        "status": "ASSIGNED",
        "auto_dispatched": auto,
        "history": [{"status": "ASSIGNED", "ms": ts}],
        "eta_min": eta,
        "created_ms": ts,
        "updated_ms": ts,
    })
    save("ambulances", fleet["uid"], {"status": "ASSIGNED", "active_assignment": aid})
    e.update(
        status="dispatched",
        fleet_uid=fleet["uid"],
        fleet_callsign=fleet["callsign"],
        fleet_plate=fleet["plate"],
        fleet_lat=fleet.get("lat"),
        fleet_lng=fleet.get("lng"),
        fleet_location_ms=fleet.get("location_ms"),
        assignment_id=aid,
        assignment_status="ASSIGNED",
        auto_dispatched=auto,
        dispatched_ms=ts,
        eta_min=eta,
    )
    prefix = "112 Auto-Dispatch: " if auto else ""
    add_event(e, f"{prefix}{fleet['callsign']} assigned" + (f" (ETA ~{eta} min)" if eta else ""), actor_name)
    save_emergency(e)

    actor_uid = getattr(g, "uid", None)
    actor_role = g.user.get("role") if getattr(g, "user", None) else "system"
    log_system("ambulance_assigned", actor_uid, actor_role, e["id"], {
        "fleet_uid": fleet["uid"], "assignment_id": aid, "auto": auto,
    })
    notify(e["reporter_uid"], "dispatched", "Ambulance dispatched",
           f"{fleet['callsign']} has been assigned." + (f" Estimated {eta} min." if eta else ""), e["id"])
    if fleet["uid"] != actor_uid:
        notify(fleet["uid"], "dispatch", "PRIORITY DISPATCH: New SOS assigned",
               f"{e['id']} ({e['severity']}): open Dispatch immediately.", e["id"])


def auto_dispatch_emergency(e, exclude_uids=None):
    """Automatically assign the nearest available ambulance and pre-compute top hospital match."""
    matches, _ = rank_hospitals(e, query("hospitals"), now_ms())
    if matches:
        top = matches[0]
        e["recommended_hospital"] = {
            "uid": top["uid"],
            "name": top["name"],
            "distance_km": top["distance_km"],
            "eta_min": top["eta_min"],
            "score": top["score"],
        }

    fleet, _ = pick_best_ambulance(e, exclude_uids=exclude_uids)
    if fleet:
        assign_ambulance(e, fleet, "112 Auto-Dispatch", auto=True)
        return fleet

    add_event(e, "No available ambulance found — escalated to dispatch queue")
    save_emergency(e)
    for admin_user in query("users", ("role", "==", "admin")):
        notify(admin_user["uid"], "escalation", "Unassigned SOS Escalation",
               f"{e['id']} ({e['severity']}) has no available ambulance nearby.", e["id"])
    return None

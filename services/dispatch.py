"""112-grade automated ambulance dispatch, capability matching, and re-routing engine."""
from flask import g

from constants import ASSIGNMENT_TIMEOUT_MS, EMERGENCY_MAX_ACTIVE_MS, SOS_WAIT_TIMEOUT_MS
from data import add_event, doc, log_system, notify, query, release_resources, save, save_emergency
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
        if not f.get("uid") or f["uid"] in excluded or f.get("active_assignment"):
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
    hist_fleets = list(e.get("history_fleet_uids") or [])
    if fleet["uid"] not in hist_fleets:
        hist_fleets.append(fleet["uid"])
    e.update(
        status="dispatched",
        fleet_uid=fleet["uid"],
        history_fleet_uids=hist_fleets,
        fleet_callsign=fleet["callsign"],
        fleet_plate=fleet["plate"],
        fleet_driver_name=fleet.get("driver_name") or fleet.get("operator_name") or actor_name,
        fleet_driver_photo=fleet.get("driver_photo") or "",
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


def _has_reached_hospital(e):
    return (
        e.get("status") in ("handed_over", "completed", "cancelled")
        or e.get("patient_status") == "ADMITTED"
        or e.get("handover_status") == "accepted"
    )


def _last_trip_activity_ms(e):
    step_ms = max(
        e.get("returning_ms") or 0,
        e.get("picked_up_ms") or 0,
        e.get("on_scene_ms") or 0,
        e.get("en_route_ms") or 0,
        e.get("dispatched_ms") or 0,
    )
    return step_ms or (e.get("created_ms") or 0)


def expire_stale_assignment(e, ts=None):
    """Auto-cancel active trips if no response/arrival for 2 hours or un-admitted past 3 hours (Ola/Uber safeguard)."""
    if not e or _has_reached_hospital(e):
        return False
    if e.get("status") not in ("dispatched", "on_scene", "transporting"):
        return False
    now = ts if ts is not None else now_ms()
    last_activity = _last_trip_activity_ms(e)
    idle_2h = bool(last_activity and (now - last_activity) >= ASSIGNMENT_TIMEOUT_MS)
    age_3h = bool(e.get("created_ms") and (now - e["created_ms"]) >= EMERGENCY_MAX_ACTIVE_MS)
    if not (idle_2h or age_3h):
        return False

    old_uid = e.get("fleet_uid")
    old_callsign = e.get("fleet_callsign") or "Ambulance"
    hosp_uid = e.get("hospital_uid")
    reason = (
        "Auto-cancelled: patient did not reach hospital within 3 hours"
        if age_3h and not idle_2h
        else "Auto-cancelled: no ambulance/patient response or hospital arrival within 2 hours"
    )

    if e.get("assignment_id"):
        save("fleet_assignments", e["assignment_id"], {
            "status": "TIMED_OUT",
            "timed_out_ms": now,
            "cancel_reason": reason,
            "updated_ms": now,
        })
    if old_uid:
        f = doc("ambulances", old_uid)
        if f:
            save("ambulances", old_uid, {"status": "AVAILABLE", "active_assignment": None})

    timed_out = list(e.get("timed_out_fleet_uids") or [])
    if old_uid and old_uid not in timed_out:
        timed_out.append(old_uid)
    hist_fleets = list(e.get("history_fleet_uids") or [])
    if old_uid and old_uid not in hist_fleets:
        hist_fleets.append(old_uid)

    release_resources(e)
    add_event(e, reason, "System")
    e.update(
        status="cancelled",
        cancelled_ms=now,
        cancel_reason=reason,
        fleet_uid=None,
        assignment_id=None,
        assignment_status="TIMED_OUT",
        eta_min=None,
        timed_out_fleet_uids=timed_out,
        history_fleet_uids=hist_fleets,
    )
    save_emergency(e)
    log_system("assignment_timed_out", old_uid or e["reporter_uid"], "system", e["id"], {
        "callsign": old_callsign, "reason": reason,
    })
    if old_uid:
        notify(old_uid, "assignment_timeout", "Order auto-cancelled (2h timeout)",
               f"{e['id']} was auto-cancelled because it was not completed or admitted within 2 hours.", e["id"])
    notify(e["reporter_uid"], "assignment_timeout", "Emergency auto-cancelled",
           f"{e['id']} was auto-cancelled after 2–3 hours without hospital arrival. Please send a new SOS or call 112 if still needed.", e["id"])
    if hosp_uid:
        notify(hosp_uid, "assignment_timeout", "Incoming order auto-cancelled",
               f"{e['id']} did not arrive within 2–3 hours and was auto-cancelled.", e["id"])
    return True


def expire_stale_sos(e, ts=None):
    """Auto-cancel an unanswered SOS after 3 minutes or any un-admitted open SOS past 3 hours."""
    if not e or _has_reached_hospital(e):
        return False
    now = ts if ts is not None else now_ms()
    over_max_age = bool(e.get("created_ms") and (now - e["created_ms"]) >= EMERGENCY_MAX_ACTIVE_MS)
    if e.get("status") != "reported" or e.get("fleet_uid"):
        if not over_max_age:
            return False
    anchor = e.get("reopened_ms") or e.get("created_ms") or 0
    over_wait_3m = bool(anchor and (now - anchor) >= SOS_WAIT_TIMEOUT_MS)
    if not (over_wait_3m or over_max_age):
        return False
    reason = (
        "Auto-cancelled: emergency exceeded 3-hour active limit without hospital admission"
        if over_max_age and e.get("fleet_uid")
        else "Auto-cancelled: no responder accepted within 3 minutes"
    )
    e.update(
        status="cancelled",
        cancelled_ms=now,
        cancel_reason=reason,
    )
    release_resources(e)
    add_event(e, reason + " — please try again", "System")
    save_emergency(e)
    log_system("sos_auto_cancelled_3m", e["reporter_uid"], "system", e["id"], {"reason": reason})
    notify(
        e["reporter_uid"],
        "sos_expired",
        "SOS auto-cancelled",
        f"{e['id']}: {reason}. You can send a new SOS anytime.",
        e["id"],
    )
    return True


def expire_stale_assignments(emergencies=None):
    """Check open emergencies for 3-minute SOS expiry and 2-hour ambulance timeout."""
    ts = now_ms()
    items = emergencies if emergencies is not None else query("emergencies")
    changed = False
    for e in items:
        if expire_stale_assignment(e, ts=ts):
            changed = True
        if expire_stale_sos(e, ts=ts):
            changed = True
    return changed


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
        if admin_user.get("uid"):
            notify(admin_user["uid"], "escalation", "Unassigned SOS Escalation",
               f"{e['id']} ({e['severity']}) has no available ambulance nearby.", e["id"])
    return None

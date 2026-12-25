"""SOS activation, volunteer discovery/response, hospital & ambulance matching, and incident history."""
from flask import Blueprint, current_app, g

from auth import require_auth
from constants import CATEGORIES, OPEN_STATUSES, SEVERITIES
from data import (add_event, can_view, doc, get_emergency, is_responder, log_system, notify, query,
                  release_resources, save, save_emergency)
from services.dispatch import assign_ambulance, auto_dispatch_emergency, expire_stale_assignment, expire_stale_assignments, expire_stale_sos
from services.matching import eta_minutes, haversine_km, rank_hospitals
from util import ApiError, body, boolean, choice, new_id, now_ms, number, ok, phone, rate_limit, text

bp = Blueprint("emergencies", __name__, url_prefix="/api")
MAX_NOTIFIED = 15
MAX_VOLUNTEERS = 1  # exclusive first-accept-wins assignment
LOCATION_MAX_AGE_MS = 60 * 60 * 1000  # ignore volunteer positions older than an hour


def nearby_volunteers(e):
    radius = current_app.config["VOLUNTEER_RADIUS_KM"]
    in_radius, fallback = [], []
    for v in query("volunteers"):
        if not v.get("uid") or v["uid"] == e["reporter_uid"] or v.get("active_emergency"):
            continue
        if v.get("lat") is not None and v.get("lng") is not None:
            km = haversine_km(e["lat"], e["lng"], v["lat"], v["lng"])
            item = (km, 0 if v.get("verified") else 1, v)
            if km <= radius and v.get("available"):
                in_radius.append(item)
            else:
                fallback.append(item)
        else:
            fallback.append((9999.0, 0 if v.get("verified") else 1, v))
    in_radius.sort(key=lambda x: (x[0], x[1]))
    if in_radius:
        return [(km, v) for km, _, v in in_radius[:MAX_NOTIFIED]]
    fallback.sort(key=lambda x: (x[0], x[1]))
    return [(km, v) for km, _, v in fallback[:MAX_NOTIFIED]]


def nearby_ambulances(e):
    """AVAILABLE ambulances nearest-first, falling back to all non-busy if none are AVAILABLE."""
    avail, fallback = [], []
    for f in query("ambulances"):
        if not f.get("uid") or f["uid"] == e["reporter_uid"] or f.get("active_assignment"):
            continue
        km = haversine_km(e["lat"], e["lng"], f["lat"], f["lng"]) if (f.get("lat") is not None and f.get("lng") is not None) else 9999.0
        if f.get("status") == "AVAILABLE":
            avail.append((km, f))
        else:
            fallback.append((km, f))
    pool = avail or fallback
    pool.sort(key=lambda x: x[0])
    return pool[:MAX_NOTIFIED]


@bp.post("/emergencies")
@require_auth("victim", "admin")
@rate_limit(limit=20, window_sec=60)
def create_emergency():
    b = body()
    category = choice(b, "category", CATEGORIES)
    severity = choice(b, "severity", SEVERITIES)
    lat = number(b, "lat", -90, 90, required=True)
    lng = number(b, "lng", -180, 180, required=True)
    contact = phone(b, "contact_phone")
    description = text(b, "description", 1000)
    address = text(b, "address", 250)
    people_affected = number(b, "people_affected", 1, 500, integer=True) or 1
    additional_info = text(b, "additional_info", 500)

    open_now = [x for x in query("emergencies", ("reporter_uid", "==", g.uid)) if x["status"] in OPEN_STATUSES]
    if len(open_now) >= 3:
        raise ApiError("You already have 3 open emergencies. Cancel one before reporting another.", 429)

    expire_stale_assignments(query("emergencies", ("reporter_uid", "==", g.uid)))
    eid = new_id("JR")
    while doc("emergencies", eid):
        expire_stale_assignments(query("emergencies", ("reporter_uid", "==", g.uid)))
    eid = new_id("JR")
    ts = now_ms()
    e = {
        "id": eid,
        "reporter_uid": g.uid,
        "reporter_name": g.user["name"],
        "contact_phone": contact,
        "category": category,
        "severity": severity,
        "description": description,
        "address": address,
        "people_affected": people_affected,
        "additional_info": additional_info,
        "lat": lat,
        "lng": lng,
        "status": "reported",
        "created_ms": ts,
        "notified_uids": [],
        "notified_fleet_uids": [],
        "notified_hospital_uids": [],
        "volunteer_uids": [],
        "volunteers": [],
        "declined_uids": [],
        "declined_fleet_uids": [],
        "declined_hospital_uids": [],
        "fleet_uid": None,
        "fleet_callsign": None,
        "assignment_id": None,
        "assignment_status": None,
        "hospital_uid": None,
        "hospital_name": None,
        "handover_id": None,
        "handover_status": None,
        "timeline": [],
    }
    add_event(e, "Emergency registered", g.user["name"])
    nearby_vols = nearby_volunteers(e)
    nearby_fleets = nearby_ambulances(e)
    all_hospitals = query("hospitals")
    hosp_matches, _ = rank_hospitals(e, all_hospitals, ts)
    notified_hosp_ids = [m["uid"] for m in hosp_matches[:MAX_NOTIFIED]]
    for h in all_hospitals:
        if len(notified_hosp_ids) >= MAX_NOTIFIED:
            break
        if (
            h.get("uid")
            and h["uid"] != g.uid
            and h["uid"] not in notified_hosp_ids
            and h.get("accepting", True)
            and h.get("er_status", "open") != "diverting"
            and (h.get("beds_available") or 0) > 0
        ):
            notified_hosp_ids.append(h["uid"])
    if not notified_hosp_ids:
        notified_hosp_ids = [h["uid"] for h in all_hospitals if h.get("uid") and h["uid"] != g.uid][:MAX_NOTIFIED]

    e["notified_uids"] = [v["uid"] for _, v in nearby_vols]
    e["notified_fleet_uids"] = [f["uid"] for _, f in nearby_fleets]
    e["notified_hospital_uids"] = notified_hosp_ids
    if hosp_matches:
        top = hosp_matches[0]
        e["recommended_hospital"] = {
            "uid": top["uid"], "name": top["name"], "distance_km": top["distance_km"],
            "eta_min": top["eta_min"], "score": top["score"],
        }

    add_event(
        e,
        f"Alerted {len(nearby_vols)} volunteer(s), {len(nearby_fleets)} ambulance(s), {len(e['notified_hospital_uids'])} hospital(s)",
    )
    save_emergency(e)
    log_system("emergency_created", g.uid, g.user["role"], eid, {"category": category, "severity": severity})

    label = CATEGORIES[category]["label"]
    for km, v in nearby_vols:
        ea_id = new_id("EA")
        save("emergency_assignments", ea_id, {
            "emergency_id": eid,
            "volunteer_uid": v["uid"],
            "status": "notified",
            "distance_km": round(km, 2),
            "created_ms": ts,
            "updated_ms": ts,
        })
        notify(v["uid"], "volunteer_request", f"{severity.capitalize()}: {label}",
               f"About {km:.1f} km from you. Open Requests to accept or decline.", eid)

    for km, f in nearby_fleets:
        dist_txt = f"About {km:.1f} km away. " if km < 9000 else ""
        notify(f["uid"], "dispatch_request", f"SOS Dispatch: {label} ({severity})",
               f"{dist_txt}First ambulance to accept receives this call.", eid)

    brief = (description or additional_info or "No details provided yet").strip()[:120]
    match_by_uid = {m["uid"]: m for m in hosp_matches}
    for h_uid in e["notified_hospital_uids"]:
        m = match_by_uid.get(h_uid)
        dist_note = f"{m['distance_km']} km away · " if m else ""
        notify(
            h_uid,
            "hospital_alert",
            f"ER Prepare: {label} ({severity})",
            f"{dist_note}{people_affected} patient(s) — {brief}",
            eid,
        )

    for admin_user in query("users", ("role", "==", "admin")):
        if admin_user.get("uid") and admin_user["uid"] != g.uid:
            notify(admin_user["uid"], "sos_broadcast", f"New SOS {eid}: {label} ({severity})",
                   f"Alerted {len(nearby_vols)} vol, {len(nearby_fleets)} amb, {len(e['notified_hospital_uids'])} hosp.", eid)

    want_auto = boolean(b, "auto_dispatch") if "auto_dispatch" in b else current_app.config.get("AUTO_DISPATCH", False)
    dispatched_fleet = auto_dispatch_emergency(e) if want_auto else None
    return ok({
        "emergency": e,
        "volunteers_notified": len(nearby_vols),
        "ambulances_notified": len(nearby_fleets),
        "hospitals_notified": len(e["notified_hospital_uids"]),
        "auto_dispatched": bool(dispatched_fleet),
    }, 201)


def _strip_for_role(e, role):
    if role == "fleet" and "receipt" in e:
        out = dict(e)
        out.pop("receipt", None)
        return out
    return e


@bp.get("/emergencies")
@require_auth()
def list_emergencies():
    role, uid = g.user["role"], g.uid
    if role == "victim":
        rows = query("emergencies", ("reporter_uid", "==", uid))
        expire_stale_assignments(rows)
    elif role == "volunteer":
        rows = query("emergencies", ("notified_uids", "array_contains", uid))
        expire_stale_assignments(rows)
    elif role == "fleet":
        cand = {r["id"]: r for r in query("emergencies", ("status", "==", "reported"))
                + query("emergencies", ("notified_fleet_uids", "array_contains", uid))
                + query("emergencies", ("history_fleet_uids", "array_contains", uid))
                + query("emergencies", ("fleet_uid", "==", uid))}
        expire_stale_assignments(list(cand.values()))
        rows = [
            r for r in cand.values()
            if r.get("fleet_uid") == uid
            or uid in (r.get("history_fleet_uids") or [])
            or (
                r.get("status") == "reported"
                and not r.get("fleet_uid")
                and uid not in (r.get("declined_fleet_uids") or [])
                and uid not in (r.get("timed_out_fleet_uids") or [])
            )
        ]
    elif role == "hospital":
        hosp_rows = {r["id"]: r for r in query("emergencies", ("notified_hospital_uids", "array_contains", uid))
                     + query("emergencies", ("hospital_uid", "==", uid))}
        for r in query("emergencies"):
            if r.get("status") in ("reported", "dispatched", "on_scene", "transporting") and not r.get("hospital_uid"):
                hosp_rows[r["id"]] = r
        expire_stale_assignments(list(hosp_rows.values()))
        rows = [
            r for r in hosp_rows.values()
            if r.get("hospital_uid") == uid
            or (
                not r.get("hospital_uid")
                and r.get("status") in ("reported", "dispatched", "on_scene", "transporting")
                and uid not in (r.get("declined_hospital_uids") or [])
            )
        ]
    else:
        rows = query("emergencies")
        expire_stale_assignments(rows)
    return ok({"emergencies": [_strip_for_role(r, role) for r in sorted(rows, key=lambda r: -r["created_ms"])[:200]]})


@bp.get("/emergencies/<eid>")
@require_auth()
def get_one(eid):
    e = get_emergency(eid)
    expire_stale_assignment(e)
    expire_stale_sos(e)
    if not can_view(g.user, e):
        raise ApiError("You do not have access to this emergency", 403)
    return ok({"emergency": _strip_for_role(e, g.user["role"])})


@bp.get("/emergencies/<eid>/history")
@require_auth()
def get_history(eid):
    e = get_emergency(eid)
    if not can_view(g.user, e):
        raise ApiError("You do not have access to this emergency", 403)
    rows = query("incident_history", ("emergency_id", "==", eid))
    return ok({"history": sorted(rows, key=lambda r: r["created_ms"])})


@bp.post("/emergencies/<eid>/cancel")
@require_auth("victim", "admin")
def cancel(eid):
    e = get_emergency(eid)
    allowed = ("reported", "dispatched") if g.user["role"] == "victim" else OPEN_STATUSES
    if g.user["role"] == "victim" and e["reporter_uid"] != g.uid:
        raise ApiError("This is not your emergency", 403)
    if e["status"] not in allowed:
        raise ApiError("This emergency can no longer be cancelled here. Contact the crew or an administrator.", 409)
    if e.get("assignment_id"):
        save("fleet_assignments", e["assignment_id"], {"status": "CANCELLED", "updated_ms": now_ms()})
        if e.get("fleet_uid"):
            notify(e["fleet_uid"], "cancelled", "Call cancelled", f"{eid} was cancelled.", eid)
    release_resources(e)
    e.update(status="cancelled", assignment_status=None, cancelled_ms=now_ms())
    add_event(e, "Emergency cancelled", g.user["name"])
    save_emergency(e)
    log_system("emergency_cancelled", g.uid, g.user["role"], eid)
    return ok({"emergency": e})


@bp.post("/emergencies/<eid>/respond")
@require_auth("volunteer")
def respond(eid):
    e = get_emergency(eid)
    action = choice(body(), "action", ("accept", "reject"))
    if g.uid not in e["notified_uids"]:
        raise ApiError("This request was not sent to you", 403)
    if e["status"] not in OPEN_STATUSES:
        raise ApiError("This emergency is closed", 409)
    if g.uid in e["volunteer_uids"] or g.uid in e["declined_uids"]:
        raise ApiError("You already responded to this request", 409)

    ts = now_ms()
    existing_ea = [x for x in query("emergency_assignments", ("emergency_id", "==", eid)) if x.get("volunteer_uid") == g.uid]
    ea_id = existing_ea[0]["id"] if existing_ea else new_id("EA")

    if action == "reject":
        e["declined_uids"].append(g.uid)
        save("emergency_assignments", ea_id, {"emergency_id": eid, "volunteer_uid": g.uid, "status": "rejected", "updated_ms": ts})
        add_event(e, "A volunteer declined")
    else:
        v = doc("volunteers", g.uid) or {}
        if v.get("active_emergency"):
            raise ApiError("Finish your current emergency first", 409)
        if len(e["volunteer_uids"]) >= MAX_VOLUNTEERS:
            raise ApiError("Enough volunteers are already on their way", 409)
        e["volunteer_uids"].append(g.uid)
        e["volunteers"].append({
            "uid": g.uid,
            "name": g.user["name"],
            "phone": g.user["phone"],
            "skills": v.get("skills", []),
            "verified": bool(v.get("verified", False)),
            "status": "ACCEPTED",
            "rescue_progress": "",
            "accepted_ms": ts,
        })
        save("volunteers", g.uid, {"active_emergency": eid})
        save("emergency_assignments", ea_id, {"emergency_id": eid, "volunteer_uid": g.uid, "status": "accepted", "updated_ms": ts})
        add_event(e, "Volunteer accepted", g.user["name"])
        notify(e["reporter_uid"], "volunteer_accepted", "A volunteer is on the way",
               f"{g.user['name']} accepted your request.", eid)
    save_emergency(e)
    return ok({"emergency": e})


@bp.post("/emergencies/<eid>/volunteer-progress")
@require_auth("volunteer")
def volunteer_progress(eid):
    """Accepted volunteer updates arrival status and rescue progress."""
    e = get_emergency(eid)
    if e["status"] not in OPEN_STATUSES:
        raise ApiError("This emergency is closed", 409)
    if g.uid not in e.get("volunteer_uids", []):
        raise ApiError("Accept this emergency first", 403)
    b = body()
    v_status = choice(b, "status", ("EN_ROUTE", "ON_SCENE", "ASSISTING", "COMPLETED"), required=False)
    progress = text(b, "rescue_progress", 250)
    if not v_status and not progress:
        raise ApiError("Provide a status or rescue progress note")
    ts = now_ms()
    for vol in e.get("volunteers", []):
        if vol["uid"] == g.uid:
            if v_status:
                vol["status"] = v_status
            if progress:
                vol["rescue_progress"] = progress
            vol["updated_ms"] = ts
    msg_parts = []
    if v_status:
        msg_parts.append(f"Volunteer {v_status.replace('_', ' ').lower()}")
    if progress:
        msg_parts.append(progress)
    add_event(e, ": ".join(msg_parts), g.user["name"])
    save_emergency(e)
    if v_status == "ON_SCENE":
        notify(e["reporter_uid"], "volunteer_on_scene", "Volunteer arrived",
               f"{g.user['name']} is on scene.", eid)
    return ok({"emergency": e})


@bp.get("/emergencies/<eid>/hospital-matches")
@require_auth("admin", "fleet", "volunteer")
def hospital_matches(eid):
    e = get_emergency(eid)
    if not (is_responder(g.user, e) or (g.user["role"] == "fleet" and e["status"] == "reported")):
        raise ApiError("Only people assigned to this emergency can see matches", 403)
    matches, excluded = rank_hospitals(e, query("hospitals"), now_ms())
    return ok({"matches": matches, "excluded": excluded})


@bp.get("/emergencies/<eid>/fleet-options")
@require_auth("admin")
def fleet_options(eid):
    e = get_emergency(eid)
    options = []
    for f in query("ambulances", ("status", "==", "AVAILABLE")):
        if not f.get("uid"):
            continue
        km = haversine_km(e["lat"], e["lng"], f["lat"], f["lng"]) if (f.get("lat") is not None and f.get("lng") is not None) else None
        options.append({
            "uid": f["uid"],
            "callsign": f.get("callsign", ""),
            "vehicle_type": f.get("vehicle_type", ""),
            "plate": f.get("plate", ""),
            "driver_name": f.get("driver_name", f.get("operator_name", "")),
            "distance_km": None if km is None else round(km, 1),
            "eta_min": None if km is None else eta_minutes(km),
        })
    options.sort(key=lambda o: (o["distance_km"] is None, o["distance_km"] or 0))
    return ok({"fleets": options})


@bp.post("/emergencies/<eid>/fleet-decline")
@require_auth("fleet")
def fleet_decline(eid):
    """Assigned ambulance cancels its active order with a mandatory reason; records history, notifies all parties, and reopens/reroutes."""
    e = get_emergency(eid)
    if e.get("fleet_uid") != g.uid:
        raise ApiError("This call is not assigned to you", 403)
    if e.get("status") not in ("dispatched", "on_scene", "transporting"):
        raise ApiError("Cannot cancel after patient handover or completion", 409)
    reason = text(body(), "reason", 300, required=True)
    ts = now_ms()
    callsign = e.get("fleet_callsign") or "Ambulance"
    driver_name = e.get("fleet_driver_name") or g.user["name"]
    prev_hospital_uid = e.get("hospital_uid")

    if e.get("assignment_id"):
        save("fleet_assignments", e["assignment_id"], {
            "status": "CANCELLED",
            "decline_reason": reason,
            "cancel_reason": reason,
            "cancelled_ms": ts,
            "updated_ms": ts,
        })
    save("ambulances", g.uid, {"status": "AVAILABLE", "active_assignment": None})

    declined = list(e.get("declined_fleet_uids") or [])
    if g.uid not in declined:
        declined.append(g.uid)
    hist_fleets = list(e.get("history_fleet_uids") or [])
    if g.uid not in hist_fleets:
        hist_fleets.append(g.uid)
    cancellations = list(e.get("fleet_cancellations") or [])
    cancellations.append({
        "uid": g.uid,
        "callsign": callsign,
        "driver_name": driver_name,
        "reason": reason,
        "ms": ts,
    })

    add_event(e, f"{callsign} cancelled order (Reason: {reason}) — returned to dispatch", driver_name)
    e.update(
        status="reported",
        reopened_ms=ts,
        fleet_uid=None,
        fleet_callsign=None,
        fleet_plate=None,
        fleet_driver_name=None,
        fleet_driver_photo=None,
        fleet_lat=None,
        fleet_lng=None,
        fleet_location_ms=None,
        assignment_id=None,
        assignment_status=None,
        declined_fleet_uids=declined,
        history_fleet_uids=hist_fleets,
        fleet_cancellations=cancellations,
        eta_min=None,
    )
    save_emergency(e)
    log_system("fleet_declined", g.uid, "fleet", eid, {"reason": reason, "callsign": callsign})

    notify(e["reporter_uid"], "fleet_cancelled", "Ambulance cancelled order",
           f"{callsign} cancelled: {reason}. Searching for the next available ambulance.", eid)
    if prev_hospital_uid:
        notify(prev_hospital_uid, "fleet_cancelled", "Assigned ambulance cancelled",
               f"{callsign} cancelled {eid}: {reason}. Reassigning ambulance.", eid)
    for admin_user in query("users", ("role", "==", "admin")):
        notify(admin_user["uid"], "fleet_cancelled", f"Ambulance cancelled {eid}",
               f"{callsign} ({driver_name}) cancelled: {reason}", eid)

    rerouted = auto_dispatch_emergency(e, exclude_uids=declined) if current_app.config.get("AUTO_DISPATCH") else None
    return ok({"emergency": e, "rerouted": bool(rerouted)})


@bp.post("/emergencies/<eid>/fleet-respond")
@require_auth("fleet")
def fleet_respond(eid):
    """Broadcast first-accept-wins for available ambulances: accept claims the call, reject hides it."""
    e = get_emergency(eid)
    expire_stale_assignment(e)
    expire_stale_sos(e)
    action = choice(body(), "action", ("accept", "reject"))
    if e["status"] not in OPEN_STATUSES:
        raise ApiError("This emergency is closed", 409)
    declined = list(e.get("declined_fleet_uids") or [])
    if g.uid in declined:
        raise ApiError("You already declined this emergency", 409)
    if action == "reject":
        if e.get("fleet_uid") == g.uid:
            raise ApiError("Use decline & re-route for a call already assigned to you", 409)
        declined.append(g.uid)
        e["declined_fleet_uids"] = declined
        add_event(e, "An ambulance unit declined")
        save_emergency(e)
        return ok({"emergency": e})

    if e["status"] != "reported" or e.get("fleet_uid"):
        raise ApiError("Another ambulance already accepted this emergency", 409)
    fleet = doc("ambulances", g.uid)
    if not fleet or fleet.get("status") != "AVAILABLE":
        raise ApiError("Switch your vehicle to On Duty (Available) before accepting calls", 409)
    assign_ambulance(e, fleet, g.user["name"], auto=False)
    return ok({"emergency": e})


@bp.post("/emergencies/<eid>/hospital-respond")
@require_auth("hospital")
def hospital_respond(eid):
    """Broadcast first-accept-wins for hospitals: accept reserves readiness as destination hospital."""
    e = get_emergency(eid)
    expire_stale_assignment(e)
    expire_stale_sos(e)
    action = choice(body(), "action", ("accept", "reject"))
    if e["status"] not in OPEN_STATUSES:
        raise ApiError("This emergency is closed", 409)
    declined = list(e.get("declined_hospital_uids") or [])
    if g.uid in declined:
        raise ApiError("You already declined this emergency", 409)
    if action == "reject":
        if e.get("hospital_uid") == g.uid:
            raise ApiError("You are already the assigned hospital for this emergency", 409)
        declined.append(g.uid)
        e["declined_hospital_uids"] = declined
        add_event(e, f"{g.user['name']} declined incoming alert")
        save_emergency(e)
        return ok({"emergency": e})

    if e.get("hospital_uid"):
        raise ApiError("Another hospital already accepted this emergency", 409)
    h = doc("hospitals", g.uid)
    if not h or not h.get("accepting", True) or h.get("er_status") == "diverting":
        raise ApiError("Switch your ER to accepting patients before claiming emergencies", 409)
    if h.get("beds_available", 0) <= 0:
        raise ApiError("Update free beds above 0 before accepting incoming emergencies", 409)

    e.update(
        hospital_uid=h["uid"],
        hospital_name=h["name"],
        hospital_address=h.get("address", ""),
        hospital_phone=h.get("phone", ""),
        hospital_lat=h.get("lat"),
        hospital_lng=h.get("lng"),
    )
    add_event(e, f"Hospital accepted readiness: {h['name']}", g.user["name"])
    save_emergency(e)
    if e.get("assignment_id"):
        save("fleet_assignments", e["assignment_id"], {"hospital_uid": h["uid"], "updated_ms": now_ms()})
    notify(e["reporter_uid"], "hospital_assigned", "Hospital ready", f"{h['name']} accepted your emergency.", eid)
    if e.get("fleet_uid"):
        notify(e["fleet_uid"], "hospital_assigned", "Destination hospital ready", f"{h['name']} accepted {eid}.", eid)
    log_system("hospital_accepted_broadcast", g.uid, "hospital", eid, {"hospital_name": h["name"]})
    return ok({"emergency": e})


@bp.post("/emergencies/<eid>/patient-location")
@require_auth("victim")
def update_patient_location(eid):
    """Reporter streams updated live GPS coordinates while emergency is active."""
    e = get_emergency(eid)
    if e["reporter_uid"] != g.uid:
        raise ApiError("This is not your emergency", 403)
    if e["status"] not in ("reported", "dispatched", "on_scene"):
        raise ApiError("Location updates are only active before transport begins", 409)
    b = body()
    lat = number(b, "lat", -90, 90, required=True)
    lng = number(b, "lng", -180, 180, required=True)
    ts = now_ms()
    e.update(lat=lat, lng=lng, patient_location_ms=ts)
    if e.get("fleet_lat") is not None and e.get("fleet_lng") is not None:
        e["eta_min"] = eta_minutes(haversine_km(lat, lng, e["fleet_lat"], e["fleet_lng"]))
    save_emergency(e)
    return ok({"lat": lat, "lng": lng, "patient_location_ms": ts})

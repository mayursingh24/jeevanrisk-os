"""Volunteers, ambulances and hospitals manage themselves; dispatch and full ambulance lifecycle."""
import re
from urllib.parse import urlparse

from flask import Blueprint, current_app, g, request
import requests

from auth import require_auth
from constants import (ASSIGNMENT_FLOW, ER_STATUSES, EMERGENCY_STATUS_FOR, HOSPITAL_FACILITIES,
                       NEXT_STEP, OPEN_STATUSES, SPECIALTIES, STEP_TIMESTAMP, VEHICLE_TYPES, VOLUNTEER_SKILLS)
from data import (add_event, doc, get_emergency, log_system, notify, query, release_resources, save, save_emergency)
from services.dispatch import assign_ambulance, expire_stale_assignments
from services.matching import eta_minutes, haversine_km
from util import (ApiError, body, boolean, choice, new_id, now_ms, number, ok, photo_data_url, string_list, text)

bp = Blueprint("responders", __name__, url_prefix="/api")

_GMAPS_HOSTS = {"maps.google.com", "www.google.com", "google.com", "maps.app.goo.gl", "goo.gl"}


def _extract_coords_from_url(url_str):
    decoded = url_str.replace("%2C", ",").replace("%2c", ",")
    for pat in (
        r"@(-?\d+\.\d+),(-?\d+\.\d+)",
        r"[?&](?:q|ll|query|destination|center)=(-?\d+\.\d+),(-?\d+\.\d+)",
        r"!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)",
    ):
        m = re.search(pat, decoded)
        if m:
            lat, lng = float(m.group(1)), float(m.group(2))
            if -90 <= lat <= 90 and -180 <= lng <= 180:
                return lat, lng
    return None


@bp.get("/geocode")
@require_auth(allow_new=True)
def geocode_location():
    """Resolve a Google Maps URL or hospital address into latitude/longitude."""
    q = (request.args.get("q") or "").strip()
    if not q or len(q) > 400:
        raise ApiError("Enter a Google Maps link or address to look up")

    # 1. Direct coordinates or Google Maps URL
    if q.startswith(("http://", "https://")):
        host = (urlparse(q).hostname or "").lower()
        if host not in _GMAPS_HOSTS:
            raise ApiError("Only Google Maps links or plain addresses are supported")
        coords = _extract_coords_from_url(q)
        if not coords:
            try:
                r = requests.get(
                    q,
                    allow_redirects=True,
                    headers={"User-Agent": "Mozilla/5.0 (compatible; JeevanRiskOS/1.0)"},
                    timeout=8,
                )
                coords = _extract_coords_from_url(r.url) or _extract_coords_from_url(r.text[:16000])
            except Exception:
                coords = None
        if not coords:
            raise ApiError("Could not extract coordinates from that Google Maps link", 400)
        return ok({"lat": round(coords[0], 6), "lng": round(coords[1], 6), "source": "google_maps_link"})

    # 2. Google Maps Geocoding API if configured
    gkey = current_app.config.get("GOOGLE_MAPS_API_KEY")
    if gkey:
        try:
            r = requests.get(
                "https://maps.googleapis.com/maps/api/geocode/json",
                params={"address": q, "key": gkey},
                timeout=8,
            )
            data = r.json()
            if data.get("status") == "OK" and data.get("results"):
                loc = data["results"][0]["geometry"]["location"]
                return ok({
                    "lat": round(float(loc["lat"]), 6),
                    "lng": round(float(loc["lng"]), 6),
                    "formatted_address": data["results"][0].get("formatted_address", q),
                    "source": "google_geocoding",
                })
        except Exception:
            pass

    # 3. OpenStreetMap Nominatim fallback
    try:
        r = requests.get(
            "https://nominatim.openstreetmap.org/search",
            params={"q": q, "format": "json", "limit": 1},
            headers={"User-Agent": "JeevanRiskOS/1.0"},
            timeout=8,
        )
        rows = r.json()
        if rows:
            return ok({
                "lat": round(float(rows[0]["lat"]), 6),
                "lng": round(float(rows[0]["lon"]), 6),
                "formatted_address": rows[0].get("display_name", q),
                "source": "openstreetmap",
            })
    except Exception:
        pass
    raise ApiError("Could not find coordinates for that address. Try pasting a Google Maps link or picking on the map.", 404)


def _location(b, update):
    if "lat" in b or "lng" in b:
        update["lat"] = number(b, "lat", -90, 90, required=True)
        update["lng"] = number(b, "lng", -180, 180, required=True)
        update["location_ms"] = now_ms()


@bp.patch("/volunteers/me")
@require_auth("volunteer")
def update_volunteer():
    b, v, upd = body(), doc("volunteers", g.uid), {}
    _location(b, upd)
    if "skills" in b:
        upd["skills"] = string_list(b, "skills", VOLUNTEER_SKILLS)
    if "qualifications" in b:
        upd["qualifications"] = text(b, "qualifications", 200)
    if "available" in b:
        want = boolean(b, "available")
        if want and (upd.get("lat", v.get("lat")) is None):
            raise ApiError("Share your location before going available", 409)
        upd["available"] = want
    save("volunteers", g.uid, upd)
    return ok({"profile": doc("volunteers", g.uid)})


@bp.patch("/fleets/me")
@require_auth("fleet")
def update_fleet():
    expire_stale_assignments(query("emergencies", ("fleet_uid", "==", g.uid)))
    b, f, upd = body(), doc("ambulances", g.uid), {}
    _location(b, upd)
    if "status" in b:
        if f.get("active_assignment"):
            raise ApiError("Finish the current assignment before changing status", 409)
        upd["status"] = choice(b, "status", ("AVAILABLE", "OFFLINE"))
        if upd["status"] == "AVAILABLE" and upd.get("lat", f.get("lat")) is None:
            raise ApiError("Share the vehicle location before going available", 409)
    if "callsign" in b:
        upd["callsign"] = text(b, "callsign", 30, required=True)
    if "plate" in b:
        upd["plate"] = text(b, "plate", 20, required=True).upper()
    if "driver_name" in b:
        upd["driver_name"] = text(b, "driver_name", 80, required=True)
    if "driver_photo" in b:
        upd["driver_photo"] = photo_data_url(b, "driver_photo")
        save("users", g.uid, {"photo_url": upd["driver_photo"], "updated_ms": now_ms()})
    if "vehicle_type" in b:
        upd["vehicle_type"] = choice(b, "vehicle_type", VEHICLE_TYPES)
    if "ambulance_type" in b:
        atype = choice(b, "ambulance_type", ("private", "tie_up", "govt"))
        upd["ambulance_type"] = atype
        if atype != "tie_up":
            upd["partner_hospital_uid"] = ""
            upd["partner_hospital_name"] = ""
    if "partner_hospital_uid" in b and upd.get("ambulance_type", f.get("ambulance_type", "private")) == "tie_up":
        ph_uid = text(b, "partner_hospital_uid", 120)
        if ph_uid:
            ph = doc("hospitals", ph_uid)
            if not ph:
                raise ApiError("Selected partner hospital not found", 404)
            upd["partner_hospital_uid"] = ph_uid
            upd["partner_hospital_name"] = ph.get("name") or ""
        else:
            upd["partner_hospital_uid"] = ""
            upd["partner_hospital_name"] = ""
    save("ambulances", g.uid, upd)
    # Sync live ambulance GPS, callsign, driver name & photo onto its active emergency if assigned
    if f.get("active_assignment") and any(k in upd for k in ("lat", "callsign", "plate", "driver_name", "driver_photo")):
        active_es = [x for x in query("emergencies", ("fleet_uid", "==", g.uid)) if x["status"] in OPEN_STATUSES]
        for active_e in active_es:
            if "lat" in upd:
                active_e.update(
                    fleet_lat=upd["lat"],
                    fleet_lng=upd["lng"],
                    fleet_location_ms=upd["location_ms"],
                    eta_min=eta_minutes(haversine_km(active_e["lat"], active_e["lng"], upd["lat"], upd["lng"])),
                )
            if "callsign" in upd:
                active_e["fleet_callsign"] = upd["callsign"]
            if "plate" in upd:
                active_e["fleet_plate"] = upd["plate"]
            if "driver_name" in upd:
                active_e["fleet_driver_name"] = upd["driver_name"]
            if "driver_photo" in upd:
                active_e["fleet_driver_photo"] = upd["driver_photo"]
            save_emergency(active_e)
    return ok({"profile": doc("ambulances", g.uid)})


@bp.post("/fleets/me/location")
@require_auth("fleet")
def update_fleet_location():
    """Live GPS telemetry update from an active ambulance device."""
    expire_stale_assignments(query("emergencies", ("fleet_uid", "==", g.uid)))
    b = body()
    lat = number(b, "lat", -90, 90, required=True)
    lng = number(b, "lng", -180, 180, required=True)
    ts = now_ms()
    save("ambulances", g.uid, {"lat": lat, "lng": lng, "location_ms": ts})
    for active_e in query("emergencies", ("fleet_uid", "==", g.uid)):
        if active_e["status"] in OPEN_STATUSES:
            active_e.update(
                fleet_lat=lat,
                fleet_lng=lng,
                fleet_location_ms=ts,
                eta_min=eta_minutes(haversine_km(active_e["lat"], active_e["lng"], lat, lng)),
            )
            save_emergency(active_e)
    return ok({"lat": lat, "lng": lng, "location_ms": ts})


@bp.patch("/hospitals/me")
@require_auth("hospital")
def update_hospital():
    b, h, upd = body(), doc("hospitals", g.uid), {}
    _location(b, upd)
    if "name" in b:
        upd["name"] = text(b, "name", 120, required=True)
    if "address" in b:
        upd["address"] = text(b, "address", 200)
    if "specialties" in b:
        upd["specialties"] = string_list(b, "specialties", SPECIALTIES)
    if "facilities" in b:
        upd["facilities"] = string_list(b, "facilities", HOSPITAL_FACILITIES)
    if "er_status" in b:
        upd["er_status"] = choice(b, "er_status", ER_STATUSES)
    if "accepting" in b:
        upd["accepting"] = boolean(b, "accepting")
    if "capability_level" in b:
        upd["capability_level"] = number(b, "capability_level", 1, 3, required=True, integer=True)

    total = number(b, "beds_total", 0, 5000, integer=True) if "beds_total" in b else h.get("beds_total", 0)
    free = number(b, "beds_available", 0, 5000, integer=True) if "beds_available" in b else h.get("beds_available", 0)
    if free > total:
        raise ApiError("Available beds cannot exceed total beds")

    icu_total = number(b, "icu_total", 0, 1000, integer=True) if "icu_total" in b else h.get("icu_total", 0)
    icu_free = number(b, "icu_available", 0, 1000, integer=True) if "icu_available" in b else h.get("icu_available", 0)
    if icu_free > icu_total:
        raise ApiError("Available ICU beds cannot exceed total ICU beds")
    if icu_total > total:
        raise ApiError("Total ICU beds cannot exceed total hospital beds")

    upd.update(beds_total=total, beds_available=free, icu_total=icu_total, icu_available=icu_free, updated_ms=now_ms())
    save("hospitals", g.uid, upd)
    return ok({"profile": doc("hospitals", g.uid)})


@bp.get("/hospitals")
@require_auth("admin", "fleet", "volunteer")
def list_hospitals():
    return ok({"hospitals": query("hospitals")})


@bp.get("/fleets")
@require_auth("admin")
def list_fleets():
    return ok({"fleets": query("ambulances")})


@bp.get("/volunteers")
@require_auth("admin")
def list_volunteers():
    return ok({"volunteers": query("volunteers")})


# ---- dispatch & lifecycle -----------------------------------------------------------------

@bp.post("/emergencies/<eid>/assign")
@require_auth("admin", "fleet")
def assign(eid):
    """Admin picks a vehicle; a fleet operator can claim a call for their own vehicle."""
    e = get_emergency(eid)
    uid = g.uid if g.user["role"] == "fleet" else choice(body(), "fleet_uid", [f["uid"] for f in query("ambulances") if f.get("uid")])
    assign_ambulance(e, doc("ambulances", uid), g.user["name"], auto=False)
    return ok({"emergency": e})


@bp.post("/emergencies/<eid>/destination")
@require_auth("admin", "fleet")
def destination(eid):
    e = get_emergency(eid)
    if g.user["role"] == "fleet" and e.get("fleet_uid") != g.uid:
        raise ApiError("This call is not assigned to you", 403)
    if e["status"] not in OPEN_STATUSES or not e.get("fleet_uid"):
        raise ApiError("Assign an ambulance first", 409)
    if e.get("handover_status") in ("sent", "accepted"):
        raise ApiError("A handover is already in progress for this hospital", 409)
    h = doc("hospitals", choice(body(), "hospital_uid", [x["uid"] for x in query("hospitals") if x.get("uid")]))
    if not h.get("accepting", True) or h.get("er_status") == "diverting":
        raise ApiError("That hospital is not accepting patients right now", 409)
    if h.get("beds_available", 0) <= 0:
        raise ApiError("That hospital reports no free beds. Ask them to update capacity, or choose another.", 409)
    e.update(
        hospital_uid=h["uid"],
        hospital_name=h["name"],
        hospital_address=h.get("address", ""),
        hospital_phone=h.get("phone", ""),
        hospital_lat=h.get("lat"),
        hospital_lng=h.get("lng"),
    )
    add_event(e, f"Destination set: {h['name']}", g.user["name"])
    save_emergency(e)
    save("fleet_assignments", e["assignment_id"], {"hospital_uid": h["uid"], "updated_ms": now_ms()})
    notify(h["uid"], "inbound_patient", "Patient inbound", f"{e['id']} ({e['severity']}) is heading to you.", eid)
    return ok({"emergency": e})


@bp.post("/emergencies/<eid>/drop-patient")
@require_auth("fleet", "admin")
def drop_patient(eid):
    """Ambulance confirms physical arrival at hospital ER, records its own fare, and frees the vehicle."""
    e = get_emergency(eid)
    if g.user["role"] == "fleet" and e.get("fleet_uid") != g.uid:
        raise ApiError("This call is not assigned to you", 403)
    if e.get("handover_status") != "accepted" and e.get("status") != "handed_over":
        raise ApiError("Hospital must accept handover before marking drop complete", 409)
    b = request.get_json(silent=True) or {}
    amb_amount = round(float(number(b, "ambulance_charge", 0, 10_000_000, required=False) or 0.0), 2)
    amb_payer = choice(
        b,
        "ambulance_payer",
        ("Patient (Direct)", "Hospital (On Bill)", "Free / Govt Scheme"),
        required=False,
        default="Hospital (On Bill)",
    )
    amb_note = text(b, "ambulance_payment_note", 200)
    ts = now_ms()
    amb_billing = {
        "amount": amb_amount,
        "payer": amb_payer,
        "note": amb_note,
        "submitted_by": g.user["name"],
        "submitted_ms": ts,
    }
    e.update(
        fleet_dropped=True,
        fleet_dropped_ms=ts,
        assignment_status="COMPLETED",
        patient_status=e.get("patient_status") or "ARRIVED_AT_ER",
        ambulance_billing=amb_billing,
    )
    if e.get("assignment_id"):
        save("fleet_assignments", e["assignment_id"], {"status": "COMPLETED", "ambulance_billing": amb_billing, "updated_ms": ts})
    if e.get("fleet_uid"):
        save("ambulances", e["fleet_uid"], {"status": "AVAILABLE", "active_assignment": None})
    fare_txt = f" (Fare ₹{amb_amount:,.0f} · {amb_payer})" if amb_amount > 0 else f" ({amb_payer})"
    add_event(e, f"{e.get('fleet_callsign') or 'Ambulance'} arrived at {e.get('hospital_name') or 'hospital'} and dropped patient{fare_txt} — trip completed", g.user["name"])
    save_emergency(e)
    if e.get("hospital_uid"):
        notify(e["hospital_uid"], "patient_arrived", "Patient arrived at ER door", f"{e.get('fleet_callsign') or 'Ambulance'} dropped {e['id']}{fare_txt}.", eid)
    notify(e["reporter_uid"], "patient_arrived", "Arrived at hospital", f"You have been dropped at {e.get('hospital_name') or 'the hospital'}{fare_txt}.", eid)
    log_system("patient_dropped", g.uid, g.user["role"], eid, {"hospital_uid": e.get("hospital_uid"), "ambulance_charge": amb_amount, "payer": amb_payer})
    return ok({"emergency": e})


@bp.post("/emergencies/<eid>/advance")
@require_auth("admin", "fleet")
def advance(eid):
    """ASSIGNED -> EN_ROUTE -> ON_SCENE -> PATIENT_PICKED_UP -> EN_ROUTE_TO_HOSPITAL -> COMPLETED."""
    return _advance(get_emergency(eid), request.get_json(silent=True) or {})


def _advance(e, b):
    if g.user["role"] == "fleet" and e.get("fleet_uid") != g.uid:
        raise ApiError("This call is not assigned to you", 403)
    cur = e.get("assignment_status")
    if not cur:
        raise ApiError("No ambulance is assigned yet", 409)
    nxt = NEXT_STEP.get(cur)
    if not nxt:
        raise ApiError("This assignment is already complete", 409)

    reason = text(b, "reason", 300)
    if b.get("no_transport") is True and cur in ("ON_SCENE", "PATIENT_PICKED_UP"):
        if not reason:
            raise ApiError("Give a reason when no patient is transported")
        nxt = "EN_ROUTE_TO_HOSPITAL"
        e["no_transport_reason"] = reason
    if nxt == "PATIENT_PICKED_UP" and not e.get("hospital_uid"):
        raise ApiError("Choose a destination hospital before marking the patient picked up", 409)
    if nxt == "EN_ROUTE_TO_HOSPITAL" and "no_transport_reason" not in e:
        ho = doc("hospital_handovers", e["handover_id"]) if e.get("handover_id") else None
        if not ho or ho["status"] != "accepted":
            raise ApiError("The hospital has not accepted the handover yet. If no patient was transported, record a reason.", 409)

    ts = now_ms()
    a = doc("fleet_assignments", e["assignment_id"])
    history = a.get("history", []) + [{"status": nxt, "ms": ts}]
    save("fleet_assignments", e["assignment_id"], {"status": nxt, "history": history, "updated_ms": ts})
    e["assignment_status"] = nxt
    e[STEP_TIMESTAMP[nxt]] = ts
    if nxt in EMERGENCY_STATUS_FOR:
        e["status"] = EMERGENCY_STATUS_FOR[nxt]
    add_event(e, f"Ambulance status: {nxt.replace('_', ' ')}", g.user["name"])

    if nxt == "COMPLETED":
        release_resources(e, fleet_status="AVAILABLE")
        notify(e["reporter_uid"], "completed", "Emergency closed", f"{e['id']} has been completed.", e["id"])
        log_system("emergency_completed", g.uid, g.user["role"], e["id"])
    else:
        save("ambulances", e["fleet_uid"], {"status": nxt})
    save_emergency(e)
    return ok({"emergency": e})

"""End-to-end tests of the complete JeevanRisk OS workflow, RBAC, verification, and AI handling."""
from unittest.mock import MagicMock, patch
import pytest

from app import create_app
from tests.fakes import fake_backend

LUCKNOW = (26.8467, 80.9462)


@pytest.fixture()
def env():
    backend, claims = fake_backend()
    app = create_app({
        "JR_BACKEND": backend,
        "TESTING": True,
        "ADMIN_EMAILS": {"boss@example.com"},
        "FIREBASE_WEB": {"apiKey": "x"},
        "GEMINI_API_KEY": "",
        "AUTO_DISPATCH": False,
    })
    return app.test_client(), backend, claims, app


def H(uid, email=None, verified=1):
    return {"Authorization": f"Bearer {uid}|{email or uid + '@example.com'}|{verified}"}


def call(c, method, path, who=None, json=None, expect=None):
    r = getattr(c, method)(path, headers=who or {}, json=json)
    if expect is not None:
        assert r.status_code == expect, f"{method.upper()} {path} -> {r.status_code} {r.get_json()}"
    return r.get_json()


def register_all(c):
    call(c, "post", "/api/auth/register", H("boss", "boss@example.com"), {"role": "victim", "name": "Boss", "phone": "9999999999"}, 201)
    call(c, "post", "/api/auth/register", H("vic"), {"role": "victim", "name": "Asha", "phone": "+91 98765 43210"}, 201)
    call(c, "post", "/api/auth/register", H("vol"), {"role": "volunteer", "name": "Ravi", "phone": "9876500001", "skills": ["cpr"], "qualifications": "Red Cross CPR"}, 201)
    call(c, "post", "/api/auth/register", H("vol2"), {"role": "volunteer", "name": "Far Away", "phone": "9876500002"}, 201)
    call(c, "post", "/api/auth/register", H("amb"), {"role": "fleet", "name": "Imran", "phone": "9876500003", "callsign": "Alpha-1", "vehicle_type": "als", "plate": "up32 ab 1234"}, 201)
    call(c, "post", "/api/auth/register", H("hosp"), {
        "role": "hospital", "name": "Dr Mehta", "phone": "9876500004",
        "hospital_name": "City Heart Hospital", "beds_total": 20, "icu_total": 5,
        "specialties": ["cardiology", "general"], "facilities": ["icu", "cath_lab"], "capability_level": 3,
    }, 201)
    call(c, "post", "/api/auth/register", H("hosp2"), {
        "role": "hospital", "name": "Dr Rao", "phone": "9876500005",
        "hospital_name": "Full Hospital", "beds_total": 0,
    }, 201)


def test_full_workflow(env):
    c, backend, claims, _ = env
    register_all(c)
    assert claims["boss"]["role"] == "admin"
    assert claims["vic"]["role"] == "victim"
    assert call(c, "get", "/api/me", H("boss"), expect=200)["user"]["role"] == "admin"

    # Admin verifies volunteer & hospital
    call(c, "post", "/api/admin/verify/volunteer/vol", H("boss"), {"verified": True}, 200)
    call(c, "post", "/api/admin/verify/hospital/hosp", H("boss"), {"verified": True}, 200)
    assert backend.db.data["volunteers"]["vol"]["verified"] is True
    assert backend.db.data["hospitals"]["hosp"]["verified"] is True

    # Responders set up locations and availability
    call(c, "patch", "/api/volunteers/me", H("vol"), {"lat": 26.85, "lng": 80.95, "available": True}, 200)
    call(c, "patch", "/api/volunteers/me", H("vol2"), {"lat": 28.61, "lng": 77.20, "available": True}, 200)
    call(c, "patch", "/api/fleets/me", H("amb"), {"lat": 26.83, "lng": 80.92, "status": "AVAILABLE"}, 200)
    call(c, "patch", "/api/hospitals/me", H("hosp"), {"lat": 26.86, "lng": 80.94, "beds_available": 6, "icu_available": 2}, 200)
    call(c, "patch", "/api/hospitals/me", H("hosp2"), {"lat": 26.847, "lng": 80.946}, 200)

    # SOS broadcasts to nearby volunteers, available ambulances, and eligible hospitals
    sos = call(c, "post", "/api/emergencies", H("vic"), {
        "category": "cardiac", "severity": "critical", "lat": LUCKNOW[0], "lng": LUCKNOW[1],
        "address": "Hazratganj Crossing", "people_affected": 1, "additional_info": "Near gate 2",
        "contact_phone": "9876543210", "description": "Chest pain",
    }, 201)
    assert sos["ambulances_notified"] == 1 and sos["hospitals_notified"] == 1
    eid = sos["emergency"]["id"]
    assert eid.startswith("JR-") and sos["volunteers_notified"] == 1

    # STEP 2: Volunteer
    assert [e["id"] for e in call(c, "get", "/api/emergencies", H("vol"))["emergencies"]] == [eid]
    assert call(c, "get", "/api/emergencies", H("vol2"))["emergencies"] == []
    call(c, "post", f"/api/emergencies/{eid}/respond", H("vol2"), {"action": "accept"}, 403)
    call(c, "post", f"/api/emergencies/{eid}/respond", H("vol"), {"action": "accept"}, 200)
    call(c, "post", f"/api/emergencies/{eid}/respond", H("vol"), {"action": "accept"}, 409)
    vp = call(c, "post", f"/api/emergencies/{eid}/volunteer-progress", H("vol"), {"status": "ON_SCENE", "rescue_progress": "CPR started"}, 200)
    assert vp["emergency"]["volunteers"][0]["status"] == "ON_SCENE"
    call(c, "post", f"/api/emergencies/{eid}/scene-assessment", H("vol"), {"patients": 1, "conscious": "yes", "breathing": "yes", "hazards": "none"}, 200)
    call(c, "post", f"/api/emergencies/{eid}/scene-assessment", H("vic"), {"patients": 1}, 403)

    # STEP 3: Hospital matching
    m = call(c, "get", f"/api/emergencies/{eid}/hospital-matches", H("boss"), expect=200)
    assert [x["name"] for x in m["matches"]] == ["City Heart Hospital"]
    assert m["matches"][0]["specialty_match"] and m["matches"][0]["verified"]
    assert m["excluded"][0]["reason"] == "No beds available"
    call(c, "get", f"/api/emergencies/{eid}/hospital-matches", H("vic"), expect=403)

    # STEP 4: Ambulance dispatch & full lifecycle (ASSIGNED -> EN_ROUTE -> ON_SCENE -> PATIENT_PICKED_UP -> EN_ROUTE_TO_HOSPITAL -> COMPLETED)
    call(c, "post", f"/api/emergencies/{eid}/assign", H("vol"), {}, 403)
    opts = call(c, "get", f"/api/emergencies/{eid}/fleet-options", H("boss"), expect=200)["fleets"]
    assert opts[0]["callsign"] == "Alpha-1" and opts[0]["eta_min"] >= 1
    call(c, "post", f"/api/emergencies/{eid}/assign", H("amb"), expect=200)
    call(c, "post", f"/api/emergencies/{eid}/assign", H("amb"), expect=409)
    call(c, "post", f"/api/emergencies/{eid}/advance", H("amb"), expect=200)      # -> EN_ROUTE
    call(c, "post", f"/api/emergencies/{eid}/advance", H("amb"), expect=200)      # -> ON_SCENE
    call(c, "post", f"/api/emergencies/{eid}/advance", H("amb"), expect=409)      # PATIENT_PICKED_UP needs hospital
    call(c, "post", f"/api/emergencies/{eid}/destination", H("amb"), {"hospital_uid": "hosp2"}, 409)
    call(c, "post", f"/api/emergencies/{eid}/destination", H("amb"), {"hospital_uid": "hosp"}, 200)

    # STEP 5: Assessment
    call(c, "post", f"/api/emergencies/{eid}/handover", H("amb"), expect=409)
    call(c, "post", f"/api/emergencies/{eid}/assessment", H("amb"), {
        "condition": "critical", "complaint": "Crushing chest pain", "age": 58, "sex": "male",
        "breathing_status": "Labored", "visible_injuries": "None", "reported_symptoms": "Diaphoresis",
        "checklist": {"airway": True, "breathing": True}, "vitals": {"hr": 110, "spo2": 94},
    }, 201)
    call(c, "post", f"/api/emergencies/{eid}/assessment", H("amb"), {"condition": "critical", "complaint": "x", "vitals": {"spo2": 140}}, 400)
    call(c, "get", f"/api/emergencies/{eid}/assessments", H("vic"), expect=403)
    assert all(a["kind"] == "scene" for a in call(c, "get", f"/api/emergencies/{eid}/assessments", H("vol"))["assessments"])
    call(c, "post", f"/api/emergencies/{eid}/advance", H("amb"), expect=200)      # -> PATIENT_PICKED_UP

    # STEP 6: Handover & Completion
    ho = call(c, "post", f"/api/emergencies/{eid}/handover", H("amb"), expect=201)["handover_id"]
    call(c, "post", f"/api/emergencies/{eid}/advance", H("amb"), expect=200)      # -> EN_ROUTE_TO_HOSPITAL (allowed before handover accept)
    call(c, "post", f"/api/emergencies/{eid}/advance", H("amb"), expect=409)      # -> COMPLETED needs hospital acceptance
    call(c, "post", f"/api/handovers/{ho}/respond", H("hosp2"), {"action": "accept"}, 403)
    call(c, "post", f"/api/handovers/{ho}/ai-draft", H("amb"), expect=503)        # AI not configured
    call(c, "post", f"/api/handovers/{ho}/respond", H("hosp"), {"action": "accept"}, 200)
    assert backend.db.data["hospitals"]["hosp"]["beds_available"] == 5
    ps = call(c, "post", f"/api/handovers/{ho}/status", H("hosp"), {"patient_status": "ADMITTED"}, 200)
    assert ps["patient_status"] == "ADMITTED"
    assert call(c, "get", f"/api/emergencies/{eid}", H("vic"))["emergency"]["status"] == "handed_over"
    call(c, "post", f"/api/emergencies/{eid}/advance", H("amb"), expect=200)      # -> COMPLETED
    done = call(c, "get", f"/api/emergencies/{eid}", H("vic"))["emergency"]
    assert done["status"] == "completed" and done["assignment_status"] == "COMPLETED"
    assert backend.db.data["ambulances"]["amb"]["status"] == "AVAILABLE"
    assert backend.db.data["volunteers"]["vol"]["active_emergency"] is None

    # STEP 7: History, logs, stats, notifications
    hist = call(c, "get", f"/api/emergencies/{eid}/history", H("vic"), expect=200)["history"]
    assert len(hist) >= 5
    s = call(c, "get", "/api/admin/stats", H("boss"), expect=200)
    assert s["emergencies"]["completed"] == 1 and s["emergencies"]["active"] == 0
    assert s["volunteers"]["verified"] == 1 and s["hospitals"]["verified"] == 1
    assert s["response_minutes"]["to_dispatch"] is not None
    call(c, "get", "/api/admin/stats", H("vic"), expect=403)
    logs = call(c, "get", "/api/admin/logs", H("boss"), expect=200)["logs"]
    assert len(logs) >= 4
    csv_r = c.get("/api/admin/report", headers=H("boss"))
    assert csv_r.status_code == 200 and b"Category,Severity" in csv_r.data
    call(c, "post", "/api/admin/users/vol2/active", H("boss"), {"active": False}, 200)
    call(c, "get", "/api/me", H("vol2"), expect=403)
    call(c, "post", "/api/admin/users/vol2/active", H("boss"), {"active": True}, 200)
    call(c, "get", "/api/me", H("vol2"), expect=200)
    notes = call(c, "get", "/api/notifications", H("vic"))["notifications"]
    assert {"volunteer_accepted", "dispatched", "completed"} <= {n["type"] for n in notes}


def test_auth_profile_and_config(env):
    c, _, _, _ = env
    call(c, "get", "/api/me", expect=401)
    call(c, "post", "/api/auth/register", H("boss", "boss@example.com"), {"role": "victim", "name": "Boss", "phone": "9999999999"}, 201)
    call(c, "post", "/api/auth/register", H("vic"), {"role": "victim", "name": "Asha", "phone": "9876543210"}, 201)
    upd = call(c, "patch", "/api/me", H("vic"), {"name": "Asha Updated", "phone": "9876543211"}, 200)
    assert upd["user"]["name"] == "Asha Updated"
    cfg = call(c, "patch", "/api/admin/config", H("boss"), {"volunteer_radius_km": 12}, 200)
    assert cfg["volunteer_radius_km"] == 12
    call(c, "patch", "/api/admin/config", H("vic"), {"volunteer_radius_km": 12}, 403)


def test_ai_endpoints_missing_and_mocked(env):
    c, _, _, flask_app = env
    register_all(c)

    # Missing key -> 503
    call(c, "post", "/api/ai/assistant", json={"question": "What to do for chest pain?"}, expect=503)
    call(c, "post", "/api/ai/summarize-incident", who=H("vic"), json={"description": "Two people hurt"}, expect=503)
    call(c, "post", "/api/admin/ai-insights", who=H("boss"), expect=503)

    # Invalid key (403 from Gemini) -> 502
    flask_app.config["GEMINI_API_KEY"] = "bad-key"
    bad_resp = MagicMock(status_code=403)
    with patch("services.ai.requests.post", return_value=bad_resp):
        call(c, "post", "/api/ai/assistant", json={"question": "Help?"}, expect=502)

    # Valid Gemini responses
    ok_assistant = MagicMock(status_code=200)
    ok_assistant.json.return_value = {"candidates": [{"content": {"parts": [{"text": "Call 112 immediately and stay calm."}]}}]}
    with patch("services.ai.requests.post", return_value=ok_assistant):
        res = call(c, "post", "/api/ai/assistant", json={"question": "Someone fainted"}, expect=200)
        assert res["ai_generated"] is True and "112" in res["notice"]

    ok_summary = MagicMock(status_code=200)
    ok_summary.json.return_value = {"candidates": [{"content": {"parts": [{"text": '{"incident_category":"Road Accident","reported_affected_people":"2","key_information":["2 injured"],"missing_information":["Exact landmark"],"suggested_priority_for_human_review":"high - multiple injuries"}'}]}}]}
    with patch("services.ai.requests.post", return_value=ok_summary):
        res = call(c, "post", "/api/ai/summarize-incident", who=H("vic"), json={"description": "Two people injured in road accident"}, expect=200)
        assert res["incident_category"] == "Road Accident" and res["ai_generated"] is True

    ok_insights = MagicMock(status_code=200)
    ok_insights.json.return_value = {"candidates": [{"content": {"parts": [{"text": "- 0 active emergencies"}]}}]}
    with patch("services.ai.requests.post", return_value=ok_insights):
        res = call(c, "post", "/api/admin/ai-insights", who=H("boss"), expect=200)
        assert res["ai_generated"] is True and "insights" in res


def test_112_auto_dispatch_reroute_and_gps(env):
    c, backend, _, _ = env
    register_all(c)
    call(c, "post", "/api/auth/register", H("amb2"), {
        "role": "fleet", "name": "Vikram", "phone": "9876500009",
        "callsign": "Bravo-2", "vehicle_type": "bls", "plate": "UP32XY9999",
    }, 201)
    call(c, "patch", "/api/fleets/me", H("amb"), {"lat": 26.847, "lng": 80.946, "status": "AVAILABLE"}, 200)
    call(c, "patch", "/api/fleets/me", H("amb2"), {"lat": 26.860, "lng": 80.960, "status": "AVAILABLE"}, 200)
    call(c, "patch", "/api/hospitals/me", H("hosp"), {"lat": 26.86, "lng": 80.94, "beds_available": 6}, 200)

    # SOS with auto_dispatch=True automatically dispatches nearest ALS ambulance (Alpha-1) and suggests City Heart Hospital
    sos = call(c, "post", "/api/emergencies", H("vic"), {
        "category": "cardiac", "severity": "critical", "lat": LUCKNOW[0], "lng": LUCKNOW[1],
        "contact_phone": "9876543210", "description": "Immediate chest pain", "auto_dispatch": True,
    }, 201)
    assert sos["auto_dispatched"] is True
    e = sos["emergency"]
    eid = e["id"]
    assert e["status"] == "dispatched"
    assert e["fleet_uid"] == "amb"
    assert e["assignment_status"] == "ASSIGNED"
    assert e["recommended_hospital"]["name"] == "City Heart Hospital"

    # Alpha-1 declines (with auto_dispatch enabled via admin config) -> automatically re-routes to Bravo-2 (amb2)
    call(c, "patch", "/api/admin/config", H("boss"), {"auto_dispatch": True}, 200)
    reroute = call(c, "post", f"/api/emergencies/{eid}/fleet-decline", H("amb"), {"reason": "Mechanical fault"}, 200)
    assert reroute["rerouted"] is True
    assert reroute["emergency"]["fleet_uid"] == "amb2"
    assert backend.db.data["ambulances"]["amb"]["status"] == "AVAILABLE"

    # Bravo-2 sends real GPS update -> syncs onto the active emergency
    call(c, "post", "/api/fleets/me/location", H("amb2"), {"lat": 26.851, "lng": 80.949}, 200)
    updated = call(c, "get", f"/api/emergencies/{eid}", H("vic"), expect=200)["emergency"]
    assert updated["fleet_lat"] == 26.851 and updated["fleet_lng"] == 80.949


def test_broadcast_first_accept_wins_race(env):
    c, _, _, _ = env
    register_all(c)
    call(c, "post", "/api/auth/register", H("amb2"), {
        "role": "fleet", "name": "Vikram", "phone": "9876500009",
        "callsign": "Bravo-2", "vehicle_type": "bls", "plate": "UP32XY9999",
    }, 201)
    call(c, "post", "/api/auth/register", H("hosp3"), {
        "role": "hospital", "name": "Dr Sen", "phone": "9876500010",
        "hospital_name": "Metro ER", "beds_total": 10, "lat": 26.852, "lng": 80.950,
    }, 201)
    call(c, "patch", "/api/fleets/me", H("amb"), {"lat": 26.847, "lng": 80.946, "status": "AVAILABLE"}, 200)
    call(c, "patch", "/api/fleets/me", H("amb2"), {"lat": 26.860, "lng": 80.960, "status": "AVAILABLE"}, 200)
    call(c, "patch", "/api/hospitals/me", H("hosp"), {"lat": 26.86, "lng": 80.94, "beds_available": 6}, 200)

    # Broadcast SOS alerts both ambulances and both hospitals
    sos = call(c, "post", "/api/emergencies", H("vic"), {
        "category": "cardiac", "severity": "critical", "lat": LUCKNOW[0], "lng": LUCKNOW[1],
        "contact_phone": "9876543210", "description": "Cardiac emergency",
    }, 201)
    eid = sos["emergency"]["id"]
    assert sos["ambulances_notified"] == 2 and sos["hospitals_notified"] == 2

    # First ambulance accepts -> wins; second ambulance gets 409
    call(c, "post", f"/api/emergencies/{eid}/fleet-respond", H("amb2"), {"action": "reject"}, 200)
    call(c, "post", f"/api/emergencies/{eid}/fleet-respond", H("amb"), {"action": "accept"}, 200)
    call(c, "post", f"/api/emergencies/{eid}/fleet-respond", H("amb2"), {"action": "accept"}, 409)

    # First hospital accepts -> wins; second hospital gets 409
    call(c, "post", f"/api/emergencies/{eid}/hospital-respond", H("hosp3"), {"action": "accept"}, 200)
    call(c, "post", f"/api/emergencies/{eid}/hospital-respond", H("hosp"), {"action": "accept"}, 409)
    assert call(c, "get", f"/api/emergencies/{eid}", H("vic"), expect=200)["emergency"]["hospital_uid"] == "hosp3"

    # Patient live GPS update syncs to the active emergency and recalculates ETA
    pl = call(c, "post", f"/api/emergencies/{eid}/patient-location", H("vic"), {"lat": 26.849, "lng": 80.948}, 200)
    assert pl["lat"] == 26.849 and pl["lng"] == 80.948
    call(c, "post", f"/api/emergencies/{eid}/patient-location", H("amb"), {"lat": 26.849, "lng": 80.948}, 403)

    # Admin received simultaneous broadcast alert
    admin_notes = call(c, "get", "/api/notifications", H("boss"))["notifications"]
    assert "sos_broadcast" in {n["type"] for n in admin_notes}

    # Google Maps URL extraction via /api/geocode
    geo = call(c, "get", "/api/geocode?q=https://www.google.com/maps/place/Hospital/@26.8612,80.9415,15z", H("hosp"), expect=200)
    assert geo["lat"] == 26.8612 and geo["lng"] == 80.9415 and geo["source"] == "google_maps_link"
    call(c, "get", "/api/geocode?q=https://evil.example.com/@26.86,80.94", H("hosp"), expect=400)


def test_hospital_multi_order_driver_photo_timeout_and_delete(env):
    c, backend, claims, _ = env
    register_all(c)
    sample_photo = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/"

    # Driver uploads profile photo and goes AVAILABLE
    call(c, "patch", "/api/fleets/me", H("amb"), {
        "lat": 26.847, "lng": 80.946, "status": "AVAILABLE", "driver_photo": sample_photo,
    }, 200)
    call(c, "patch", "/api/hospitals/me", H("hosp"), {"lat": 26.86, "lng": 80.94, "beds_available": 5}, 200)

    # Create two separate emergencies and verify the same hospital can accept both
    s1 = call(c, "post", "/api/emergencies", H("vic"), {
        "category": "cardiac", "severity": "critical", "lat": LUCKNOW[0], "lng": LUCKNOW[1],
        "contact_phone": "9876543210", "description": "Case 1",
    }, 201)["emergency"]["id"]
    s2 = call(c, "post", "/api/emergencies", H("vic"), {
        "category": "trauma", "severity": "high", "lat": LUCKNOW[0] + 0.01, "lng": LUCKNOW[1],
        "contact_phone": "9876543210", "description": "Case 2",
    }, 201)["emergency"]["id"]

    call(c, "post", f"/api/emergencies/{s1}/hospital-respond", H("hosp"), {"action": "accept"}, 200)
    call(c, "post", f"/api/emergencies/{s2}/hospital-respond", H("hosp"), {"action": "accept"}, 200)
    hosp_list = call(c, "get", "/api/emergencies", H("hosp"), expect=200)["emergencies"]
    assert {e["id"] for e in hosp_list if e.get("hospital_uid") == "hosp"} == {s1, s2}

    # Ambulance accepts s1 -> driver photo is visible to both patient and hospital
    call(c, "post", f"/api/emergencies/{s1}/fleet-respond", H("amb"), {"action": "accept"}, 200)
    pat_view = call(c, "get", f"/api/emergencies/{s1}", H("vic"), expect=200)["emergency"]
    hosp_view = call(c, "get", f"/api/emergencies/{s1}", H("hosp"), expect=200)["emergency"]
    assert pat_view["fleet_driver_photo"] == sample_photo
    assert hosp_view["fleet_driver_photo"] == sample_photo

    # Active ambulance cannot delete account mid-order
    call(c, "delete", "/api/me", H("amb"), expect=409)

    # Simulate 2 hours + 1 second elapsed -> active order auto-cancels completely and frees ambulance
    backend.db.collection("emergencies").document(s1).set({"dispatched_ms": 1}, merge=True)
    timed_out_view = call(c, "get", f"/api/emergencies/{s1}", H("vic"), expect=200)["emergency"]
    assert timed_out_view["status"] == "cancelled" and timed_out_view["fleet_uid"] is None
    assert "amb" in timed_out_view["history_fleet_uids"]
    assert call(c, "get", "/api/me", H("amb"), expect=200)["profile"]["status"] == "AVAILABLE"

    # Simulate 3+ hours since SOS creation even with recent dispatch -> hard auto-cancels if not admitted to hospital
    call(c, "post", f"/api/emergencies/{s2}/fleet-respond", H("amb"), {"action": "accept"}, 200)
    backend.db.collection("emergencies").document(s2).set({"created_ms": 1}, merge=True)
    hard_cap_view = call(c, "get", f"/api/emergencies/{s2}", H("vic"), expect=200)["emergency"]
    assert hard_cap_view["status"] == "cancelled" and hard_cap_view["fleet_uid"] is None
    assert call(c, "get", "/api/me", H("amb"), expect=200)["profile"]["status"] == "AVAILABLE"

    # Now ambulance can delete account cleanly
    call(c, "delete", "/api/me", H("amb"), expect=200)
    assert "amb" not in claims
    call(c, "get", "/api/me", H("amb"), expect=403)


def test_ambulance_cancel_reason_saved_in_all_histories(env):
    c, backend, _, _ = env
    register_all(c)
    call(c, "patch", "/api/fleets/me", H("amb"), {"lat": 26.847, "lng": 80.946, "status": "AVAILABLE"}, 200)
    call(c, "patch", "/api/hospitals/me", H("hosp"), {"lat": 26.86, "lng": 80.94, "beds_available": 6}, 200)

    sos = call(c, "post", "/api/emergencies", H("vic"), {
        "category": "cardiac", "severity": "critical", "lat": LUCKNOW[0], "lng": LUCKNOW[1],
        "contact_phone": "9876543210", "description": "Needs ambulance cancel check",
    }, 201)
    eid = sos["emergency"]["id"]

    call(c, "post", f"/api/emergencies/{eid}/hospital-respond", H("hosp"), {"action": "accept"}, 200)
    call(c, "post", f"/api/emergencies/{eid}/fleet-respond", H("amb"), {"action": "accept"}, 200)

    # Reason is required when cancelling
    call(c, "post", f"/api/emergencies/{eid}/fleet-decline", H("amb"), {"reason": ""}, 400)

    # Cancel with valid reason -> clears assignment, notifies victim & hospital, stays in amb history
    cancelled = call(c, "post", f"/api/emergencies/{eid}/fleet-decline", H("amb"), {"reason": "Flat tire near bypass"}, 200)["emergency"]
    assert cancelled["status"] == "reported" and cancelled["fleet_uid"] is None
    assert cancelled["fleet_cancellations"][0]["reason"] == "Flat tire near bypass"
    assert "amb" in cancelled["history_fleet_uids"]
    assert call(c, "get", "/api/me", H("amb"), expect=200)["profile"]["status"] == "AVAILABLE"

    # Saved in ambulance, patient, hospital, and admin emergency records + incident_history
    assert any(e["id"] == eid and e["fleet_cancellations"][0]["reason"] == "Flat tire near bypass"
               for e in call(c, "get", "/api/emergencies", H("amb"))["emergencies"])
    assert any(e["id"] == eid and e["fleet_cancellations"][0]["reason"] == "Flat tire near bypass"
               for e in call(c, "get", "/api/emergencies", H("vic"))["emergencies"])
    assert any(e["id"] == eid and e["fleet_cancellations"][0]["reason"] == "Flat tire near bypass"
               for e in call(c, "get", "/api/emergencies", H("hosp"))["emergencies"])
    assert any(e["id"] == eid and e["fleet_cancellations"][0]["reason"] == "Flat tire near bypass"
               for e in call(c, "get", "/api/emergencies", H("boss"))["emergencies"])
    assert "fleet_cancelled" in {n["type"] for n in call(c, "get", "/api/notifications", H("vic"))["notifications"]}
    assert "fleet_cancelled" in {n["type"] for n in call(c, "get", "/api/notifications", H("hosp"))["notifications"]}

    # Orphan documents without 'uid' must not crash SOS broadcast
    backend.db.collection("ambulances").document("orphan-amb").set({"status": "AVAILABLE"})
    backend.db.collection("hospitals").document("orphan-hosp").set({"accepting": True, "beds_available": 5})
    backend.db.collection("volunteers").document("orphan-vol").set({"available": True})
    call(c, "post", "/api/emergencies", H("vic"), {
        "category": "medical", "severity": "high", "lat": LUCKNOW[0], "lng": LUCKNOW[1],
        "contact_phone": "9876543210", "description": "Orphan guard test",
    }, 201)


def test_discharge_receipt_charges_discount_and_subsidy(env):
    c, backend, _, _ = env
    register_all(c)
    call(c, "patch", "/api/fleets/me", H("amb"), {"lat": 26.847, "lng": 80.946, "status": "AVAILABLE"}, 200)
    call(c, "patch", "/api/hospitals/me", H("hosp"), {"lat": 26.86, "lng": 80.94, "beds_available": 5}, 200)

    eid = call(c, "post", "/api/emergencies", H("vic"), {
        "category": "cardiac", "severity": "critical", "lat": LUCKNOW[0], "lng": LUCKNOW[1],
        "contact_phone": "9876543210", "description": "Chest pain",
    }, 201)["emergency"]["id"]
    call(c, "post", f"/api/emergencies/{eid}/hospital-respond", H("hosp"), {"action": "accept"}, 200)
    call(c, "post", f"/api/emergencies/{eid}/fleet-respond", H("amb"), {"action": "accept"}, 200)
    call(c, "post", f"/api/emergencies/{eid}/assessment", H("amb"), {
        "condition": "serious", "complaint": "Chest pain", "patient_name": "Asha",
    }, 201)
    ho = call(c, "post", f"/api/emergencies/{eid}/handover", H("amb"), expect=201)["handover_id"]
    call(c, "post", f"/api/handovers/{ho}/respond", H("hosp"), {"action": "accept"}, 200)

    # Ambulance confirms physical drop at ER door with its own fare -> frees ambulance and records arrival
    dropped = call(c, "post", f"/api/emergencies/{eid}/drop-patient", H("amb"), {
        "ambulance_charge": 1500, "ambulance_payer": "Hospital (On Bill)", "ambulance_payment_note": "AC ALS unit",
    }, 200)["emergency"]
    assert dropped["fleet_dropped"] is True and dropped["assignment_status"] == "COMPLETED"
    assert dropped["ambulance_billing"]["amount"] == 1500.0
    assert dropped["ambulance_billing"]["payer"] == "Hospital (On Bill)"
    assert call(c, "get", "/api/me", H("amb"), expect=200)["profile"]["status"] == "AVAILABLE"

    res = call(c, "post", f"/api/handovers/{ho}/status", H("hosp"), {
        "patient_status": "DISCHARGED",
        "receipt": {
            "ambulance_charge": 1500,
            "er_charge": 1000,
            "bed_icu_charge": 4000,
            "medicines_charge": 1200,
            "diagnostics_charge": 800,
            "other_charge": 500,
            "discount": 1000,
            "subsidy": 2500,
            "subsidy_scheme": "Ayushman Bharat / PM-JAY",
            "payment_method": "UPI",
            "payment_status": "Paid",
            "notes": "Settled at ER counter",
        },
    }, 200)
    rec = res["receipt"]
    assert rec["receipt_no"].startswith("RCP-")
    assert rec["subtotal"] == 9000.0
    assert rec["discount"] == 1000.0
    assert rec["subsidy"] == 2500.0
    assert rec["net_payable"] == 5500.0
    assert rec["subsidy_scheme"] == "Ayushman Bharat / PM-JAY"

    pat_e = call(c, "get", f"/api/emergencies/{eid}", H("vic"), expect=200)["emergency"]
    assert pat_e["status"] == "completed"
    assert pat_e["receipt"]["net_payable"] == 5500.0
    # Privacy: ambulance must NOT see hospital's full discharge receipt
    amb_e = call(c, "get", f"/api/emergencies/{eid}", H("amb"), expect=200)["emergency"]
    assert "receipt" not in amb_e
    assert amb_e["ambulance_billing"]["amount"] == 1500.0
    assert call(c, "get", "/api/me", H("amb"), expect=200)["profile"]["status"] == "AVAILABLE"
    assert "receipt" in {n["type"] for n in call(c, "get", "/api/notifications", H("vic"))["notifications"]}


def test_isolation_and_three_min_sos_auto_cancel(env):
    c, backend, _, _ = env
    register_all(c)
    call(c, "post", "/api/auth/register", H("amb2"), {
        "role": "fleet", "name": "Vikram", "phone": "9876500009",
        "callsign": "Bravo-2", "vehicle_type": "bls", "plate": "UP32XY9999",
    }, 201)
    call(c, "post", "/api/auth/register", H("hosp3"), {
        "role": "hospital", "name": "Dr Sen", "phone": "9876500010",
        "hospital_name": "Metro ER", "beds_total": 10, "lat": 26.852, "lng": 80.950,
    }, 201)
    call(c, "patch", "/api/fleets/me", H("amb"), {"lat": 26.847, "lng": 80.946, "status": "AVAILABLE"}, 200)
    call(c, "patch", "/api/fleets/me", H("amb2"), {"lat": 26.85, "lng": 80.95, "status": "AVAILABLE"}, 200)
    call(c, "patch", "/api/hospitals/me", H("hosp"), {"lat": 26.86, "lng": 80.94, "beds_available": 6}, 200)

    # Create SOS -> both hospitals & both ambulances initially see it
    sos = call(c, "post", "/api/emergencies", H("vic"), {
        "category": "cardiac", "severity": "critical", "lat": LUCKNOW[0], "lng": LUCKNOW[1],
        "contact_phone": "9876543210", "description": "Emergency isolation check",
    }, 201)
    eid = sos["emergency"]["id"]

    # First hospital & ambulance claim it -> MUST vanish from the other hospital & ambulance lists + 403 on detail
    call(c, "post", f"/api/emergencies/{eid}/hospital-respond", H("hosp"), {"action": "accept"}, 200)
    call(c, "post", f"/api/emergencies/{eid}/fleet-respond", H("amb"), {"action": "accept"}, 200)
    assert eid not in [e["id"] for e in call(c, "get", "/api/emergencies", H("hosp3"), expect=200)["emergencies"]]
    assert eid not in [e["id"] for e in call(c, "get", "/api/emergencies", H("amb2"), expect=200)["emergencies"]]
    call(c, "get", f"/api/emergencies/{eid}", H("hosp3"), expect=403)
    call(c, "get", f"/api/emergencies/{eid}", H("amb2"), expect=403)

    # Second unanswered SOS older than 3 minutes auto-cancels for victim, hospitals, and ambulances
    s2 = call(c, "post", "/api/emergencies", H("vic"), {
        "category": "medical", "severity": "high", "lat": LUCKNOW[0], "lng": LUCKNOW[1],
        "contact_phone": "9876543210", "description": "Stale 3-minute test",
    }, 201)["emergency"]["id"]
    backend.db.collection("emergencies").document(s2).set({"created_ms": 1}, merge=True)
    expired = call(c, "get", f"/api/emergencies/{s2}", H("vic"), expect=200)["emergency"]
    assert expired["status"] == "cancelled"
    assert any(e["id"] == s2 and e["status"] == "cancelled" for e in call(c, "get", "/api/emergencies", H("vic"))["emergencies"])
    assert s2 not in [e["id"] for e in call(c, "get", "/api/emergencies", H("hosp3"))["emergencies"]]
    assert s2 not in [e["id"] for e in call(c, "get", "/api/emergencies", H("amb2"))["emergencies"]]


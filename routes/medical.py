"""Scene assessment, paramedic checklist, patient assessment, hospital handover, AI draft."""
from flask import Blueprint, g

from auth import require_auth
from constants import CATEGORIES, PARAMEDIC_CHECKLIST, SEVERITIES
from data import (add_event, doc, get_emergency, is_responder, log_system, notify, query, save, save_emergency)
from services.ai import draft_handover
from util import ApiError, body, boolean, choice, new_id, now_ms, number, ok, text

bp = Blueprint("medical", __name__, url_prefix="/api")
YNU = ("yes", "no", "unknown")
CHECK_LABELS = dict(PARAMEDIC_CHECKLIST)


def _require_open(e):
    if e["status"] in ("completed", "cancelled"):
        raise ApiError("This emergency is closed", 409)


@bp.post("/emergencies/<eid>/scene-assessment")
@require_auth("volunteer", "fleet", "admin")
def scene_assessment(eid):
    e, b = get_emergency(eid), body()
    if not is_responder(g.user, e):
        raise ApiError("Accept this request before reporting from the scene", 403)
    _require_open(e)
    rec = {
        "emergency_id": eid,
        "kind": "scene",
        "author_uid": g.uid,
        "author_name": g.user["name"],
        "responder_role": g.user["role"],
        "patients": number(b, "patients", 0, 100, required=True, integer=True),
        "conscious": choice(b, "conscious", YNU, default="unknown"),
        "breathing": choice(b, "breathing", YNU, default="unknown"),
        "severe_bleeding": choice(b, "severe_bleeding", YNU, default="unknown"),
        "hazards": text(b, "hazards", 300),
        "notes": text(b, "notes", 500),
        "created_ms": now_ms(),
    }
    severity = choice(b, "severity", SEVERITIES, required=False)
    save("patient_assessments", new_id("SA"), rec)
    add_event(e, f"Scene assessment: {rec['patients']} patient(s)", g.user["name"])
    if severity and severity != e["severity"]:
        add_event(e, f"Severity changed from {e['severity']} to {severity}", g.user["name"])
        e["severity"] = severity
    save_emergency(e)
    return ok({"assessment": rec})


def _vitals(b):
    v = b.get("vitals") or {}
    if not isinstance(v, dict):
        raise ApiError("Vitals must be an object")
    out = {
        "hr": number(v, "hr", 0, 300),
        "bp_sys": number(v, "bp_sys", 0, 320),
        "bp_dia": number(v, "bp_dia", 0, 220),
        "spo2": number(v, "spo2", 0, 100),
        "rr": number(v, "rr", 0, 80),
        "temp_c": number(v, "temp_c", 25, 45),
        "gcs": number(v, "gcs", 3, 15, integer=True),
    }
    return {k: x for k, x in out.items() if x is not None}


@bp.post("/emergencies/<eid>/assessment")
@require_auth("fleet", "admin")
def patient_assessment(eid):
    e, b = get_emergency(eid), body()
    if g.user["role"] == "fleet" and e.get("fleet_uid") != g.uid:
        raise ApiError("This call is not assigned to you", 403)
    if not e.get("fleet_uid"):
        raise ApiError("Assign an ambulance before recording a patient assessment", 409)
    _require_open(e)
    ticks = b.get("checklist") or {}
    if not isinstance(ticks, dict) or any(k not in CHECK_LABELS for k in ticks):
        raise ApiError("Unknown checklist item")
    rec = {
        "emergency_id": eid,
        "kind": "paramedic",
        "author_uid": g.uid,
        "author_name": g.user["name"],
        "responder_identity": f"{g.user['name']} ({g.user['role']})",
        "checklist": {k: bool(ticks.get(k)) for k in CHECK_LABELS},
        "vitals": _vitals(b),
        "avpu": choice(b, "avpu", ("A", "V", "P", "U"), required=False, default=None),
        "breathing_status": text(b, "breathing_status", 120),
        "visible_injuries": text(b, "visible_injuries", 300),
        "reported_symptoms": text(b, "reported_symptoms", 300),
        "basic_observations": text(b, "basic_observations", 300),
        "condition": choice(b, "condition", ("stable", "serious", "critical")),
        "complaint": text(b, "complaint", 300, required=True),
        "patient": {
            "name": text(b, "patient_name", 80),
            "age": number(b, "age", 0, 120, integer=True),
            "sex": choice(b, "sex", ("female", "male", "other", "unknown"), default="unknown"),
        },
        "interventions": text(b, "interventions", 500),
        "allergies": text(b, "allergies", 200),
        "medications": text(b, "medications", 300),
        "notes": text(b, "notes", 500),
        "created_ms": now_ms(),
    }
    paid = new_id("PA")
    save("patient_assessments", paid, rec)
    e["last_assessment_id"] = paid
    e["last_assessment_condition"] = rec["condition"]
    e["last_assessment_complaint"] = rec["complaint"]
    add_event(e, f"Patient assessed: {rec['condition']} ({rec['complaint'][:80]})", g.user["name"])
    save_emergency(e)
    notify(e["reporter_uid"], "assessment", "Patient assessment recorded", f"Crew assessed patient: {rec['condition']}.", eid)
    if e.get("hospital_uid"):
        notify(e["hospital_uid"], "assessment", "Assessment ready", f"{eid}: {rec['condition']} — {rec['complaint'][:80]}", eid)
    return ok({"assessment": rec}, 201)


@bp.get("/emergencies/<eid>/assessments")
@require_auth("volunteer", "fleet", "admin")
def list_assessments(eid):
    e = get_emergency(eid)
    if not is_responder(g.user, e):
        raise ApiError("You do not have access to these assessments", 403)
    rows = query("patient_assessments", ("emergency_id", "==", eid))
    if g.user["role"] == "volunteer":
        rows = [r for r in rows if r["kind"] == "scene"]
    return ok({"assessments": sorted(rows, key=lambda r: -r["created_ms"])})


def _latest(rows, kind):
    rows = sorted((r for r in rows if r["kind"] == kind), key=lambda r: -r["created_ms"])
    return rows[0] if rows else None


def build_summary(e, fleet):
    rows = query("patient_assessments", ("emergency_id", "==", e["id"]))
    pa, scene = _latest(rows, "paramedic"), _latest(rows, "scene")
    if not pa:
        raise ApiError("Record a patient assessment before sending the handover", 409)
    ticks = pa["checklist"]
    cat_label = CATEGORIES.get(e["category"], {}).get("label", e["category"])
    return {
        "incident": {
            "id": e["id"],
            "category": cat_label,
            "severity": e["severity"],
            "description": e["description"],
            "address": e.get("address", ""),
            "lat": e["lat"],
            "lng": e["lng"],
            "reported_ms": e["created_ms"],
        },
        "patient": pa["patient"],
        "condition": pa["condition"],
        "complaint": pa["complaint"],
        "vitals": pa["vitals"],
        "avpu": pa["avpu"],
        "breathing_status": pa.get("breathing_status", ""),
        "visible_injuries": pa.get("visible_injuries", ""),
        "reported_symptoms": pa.get("reported_symptoms", ""),
        "basic_observations": pa.get("basic_observations", ""),
        "interventions": pa["interventions"],
        "allergies": pa["allergies"],
        "medications": pa["medications"],
        "notes": pa["notes"],
        "checklist_done": [CHECK_LABELS[k] for k, v in ticks.items() if v],
        "checklist_missing": [CHECK_LABELS[k] for k, v in ticks.items() if not v],
        "scene": None if not scene else {k: scene[k] for k in ("patients", "conscious", "breathing", "severe_bleeding", "hazards")},
        "crew": {"callsign": fleet.get("callsign"), "plate": fleet.get("plate"), "author": pa["author_name"]},
        "assessed_ms": pa["created_ms"],
    }


@bp.post("/emergencies/<eid>/handover")
@require_auth("fleet", "admin")
def send_handover(eid):
    e = get_emergency(eid)
    if g.user["role"] == "fleet" and e.get("fleet_uid") != g.uid:
        raise ApiError("This call is not assigned to you", 403)
    _require_open(e)
    if not e.get("hospital_uid"):
        raise ApiError("Choose a destination hospital first", 409)
    if e.get("handover_status") in ("sent", "accepted"):
        raise ApiError("A handover has already been sent", 409)
    summary = build_summary(e, doc("ambulances", e["fleet_uid"]) or {})
    hid, ts = new_id("HO"), now_ms()
    save("hospital_handovers", hid, {
        "emergency_id": eid,
        "hospital_uid": e["hospital_uid"],
        "fleet_uid": e["fleet_uid"],
        "status": "sent",
        "summary": summary,
        "ai_summary": None,
        "sent_ms": ts,
        "responded_ms": None,
        "response_note": "",
    })
    e.update(handover_id=hid, handover_status="sent", handover_note="", handover_summary=summary)
    add_event(e, f"Handover sent to {e['hospital_name']}", g.user["name"])
    save_emergency(e)
    log_system("handover_sent", g.uid, g.user["role"], eid, {"handover_id": hid, "hospital_uid": e["hospital_uid"]})
    notify(e["hospital_uid"], "handover", "Handover received", f"{eid}: review and accept or decline.", eid)
    notify(e["reporter_uid"], "handover", "Handover sent to hospital", f"{e['hospital_name']} received your handover details.", eid)
    return ok({"handover_id": hid}, 201)


def _handover_for(hid):
    h = doc("hospital_handovers", hid)
    if not h:
        raise ApiError("Handover not found", 404)
    return h


@bp.post("/handovers/<hid>/respond")
@require_auth("hospital")
def respond_handover(hid):
    h, b = _handover_for(hid), body()
    if h["hospital_uid"] != g.uid:
        raise ApiError("This handover was not sent to your hospital", 403)
    if h["status"] != "sent":
        raise ApiError("You already responded to this handover", 409)
    action, note = choice(b, "action", ("accept", "decline")), text(b, "note", 300)
    e, ts = get_emergency(h["emergency_id"]), now_ms()
    status = "accepted" if action == "accept" else "declined"
    save("hospital_handovers", hid, {"status": status, "responded_ms": ts, "response_note": note})
    if action == "accept":
        hosp = doc("hospitals", g.uid)
        save("hospitals", g.uid, {"beds_available": max(0, hosp.get("beds_available", 0) - 1), "updated_ms": ts})
        e.update(status="handed_over", handover_status="accepted", handed_over_ms=ts)
        if e.get("fleet_uid"):
            save("ambulances", e["fleet_uid"], {"status": "AVAILABLE", "active_assignment": None})
        add_event(e, f"{e['hospital_name']} accepted the patient — ambulance trip completed", g.user["name"])
        notify(e["fleet_uid"], "handover_accepted", "Handover complete — you are free", f"{e['hospital_name']} accepted {e['id']}. Moved to History.", e["id"])
        notify(e["reporter_uid"], "handover_accepted", "Hospital accepted you", f"{e['hospital_name']} accepted your handover.", e["id"])
    else:
        e.update(hospital_uid=None, hospital_name=None, handover_id=None, handover_status="declined", handover_note=note)
        save("fleet_assignments", e["assignment_id"], {"hospital_uid": None, "updated_ms": ts})
        add_event(e, f"Handover declined: {note or 'no reason given'}", g.user["name"])
        notify(e["fleet_uid"], "handover_declined", "Handover declined", f"Choose another hospital for {e['id']}.", e["id"])
    save_emergency(e)
    log_system("handover_" + status, g.uid, "hospital", e["id"], {"handover_id": hid})
    return ok({"status": status})


RECEIPT_FIELDS = (
    ("ambulance_charge", "Ambulance / Transport"),
    ("er_charge", "ER / Consultation"),
    ("bed_icu_charge", "Bed / ICU Charges"),
    ("medicines_charge", "Medicines & Consumables"),
    ("diagnostics_charge", "Lab / Diagnostics"),
    ("other_charge", "Other Charges"),
)


def _build_and_save_receipt(e, h, raw, actor_name, ts):
    """Validate billing numbers, compute subtotal/net payable server-side, and save receipt onto handover + emergency."""
    raw = raw if isinstance(raw, dict) else {}
    items = []
    subtotal = 0.0
    for key, label in RECEIPT_FIELDS:
        val = number(raw, key, 0, 10_000_000, required=False)
        amt = round(float(val), 2) if val is not None else 0.0
        if amt > 0:
            items.append({"key": key, "label": label, "amount": amt})
            subtotal += amt
    subtotal = round(subtotal, 2)
    discount = round(float(number(raw, "discount", 0, 10_000_000, required=False) or 0.0), 2)
    subsidy = round(float(number(raw, "subsidy", 0, 10_000_000, required=False) or 0.0), 2)
    subsidy_scheme = text(raw, "subsidy_scheme", 120)
    payment_method = choice(
        raw,
        "payment_method",
        ("UPI", "Cash", "Card", "Insurance", "Govt Scheme", "Free / Waived"),
        required=False,
        default="UPI",
    )
    payment_status = choice(
        raw,
        "payment_status",
        ("Paid", "Pending", "Waived"),
        required=False,
        default="Paid",
    )
    notes = text(raw, "notes", 400)
    net_payable = round(max(0.0, subtotal - discount - subsidy), 2)

    existing = e.get("receipt") or h.get("receipt") or {}
    receipt_no = existing.get("receipt_no") or new_id("RCP")
    rec = {
        "receipt_no": receipt_no,
        "emergency_id": e["id"],
        "handover_id": h["id"],
        "hospital_uid": h["hospital_uid"],
        "hospital_name": e.get("hospital_name") or "",
        "patient_name": (h.get("summary", {}).get("patient", {}) or {}).get("name") or e.get("reporter_name") or "",
        "currency": "INR",
        "items": items,
        "subtotal": subtotal,
        "discount": discount,
        "subsidy": subsidy,
        "subsidy_scheme": subsidy_scheme,
        "net_payable": net_payable,
        "payment_method": payment_method,
        "payment_status": payment_status,
        "notes": notes,
        "issued_by": actor_name,
        "issued_ms": ts,
    }
    save("receipts", receipt_no, rec)
    save("hospital_handovers", h["id"], {"receipt": rec, "updated_ms": ts})
    e["receipt"] = rec
    add_event(
        e,
        f"Discharge receipt {receipt_no} issued (Charges ₹{subtotal:,.0f}, Discount ₹{discount:,.0f}, Subsidy ₹{subsidy:,.0f}, Net ₹{net_payable:,.0f})",
        actor_name,
    )
    notify(
        e["reporter_uid"],
        "receipt",
        "Discharge receipt ready",
        f"{e.get('hospital_name') or 'Hospital'} issued receipt {receipt_no}: Net payable ₹{net_payable:,.0f} ({payment_status}).",
        e["id"],
    )
    return rec


@bp.post("/handovers/<hid>/status")
@require_auth("hospital")
def update_handover_status(hid):
    """Hospital updates patient arrival / admission progress after accepting handover."""
    h, b = _handover_for(hid), body()
    if h["hospital_uid"] != g.uid:
        raise ApiError("This handover was not sent to your hospital", 403)
    if h["status"] != "accepted":
        raise ApiError("Accept the handover before updating patient status", 409)
    patient_status = choice(b, "patient_status", ("ARRIVED_AT_ER", "ADMITTED", "IN_TREATMENT", "STABILIZED", "DISCHARGED"))
    note = text(b, "note", 300)
    ts = now_ms()
    save("hospital_handovers", hid, {"patient_status": patient_status, "patient_status_note": note, "updated_ms": ts})
    e = get_emergency(h["emergency_id"])
    e["patient_status"] = patient_status
    receipt = None
    if patient_status == "DISCHARGED":
        e.update(status="completed", assignment_status="COMPLETED", completed_ms=ts)
        if e.get("assignment_id"):
            save("fleet_assignments", e["assignment_id"], {"status": "COMPLETED", "updated_ms": ts})
        if e.get("fleet_uid"):
            save("ambulances", e["fleet_uid"], {"status": "AVAILABLE", "active_assignment": None})
        from data import release_resources
        release_resources(e)
        if isinstance(b.get("receipt"), dict):
            receipt = _build_and_save_receipt(e, h, b["receipt"], g.user["name"], ts)
    add_event(e, f"Hospital status: {patient_status.replace('_', ' ')}" + (f" ({note})" if note else ""), g.user["name"])
    save_emergency(e)
    notify(e["reporter_uid"], "hospital_status", "Hospital status update", f"{e['id']}: {patient_status.replace('_', ' ')}", e["id"])
    if e.get("fleet_uid"):
        notify(e["fleet_uid"], "hospital_status", "Hospital status update", f"{e['id']}: {patient_status.replace('_', ' ')}", e["id"])
    log_system("handover_patient_status", g.uid, "hospital", e["id"], {"patient_status": patient_status})
    return ok({"patient_status": patient_status, "receipt": receipt})


@bp.post("/handovers/<hid>/receipt")
@require_auth("hospital")
def save_handover_receipt(hid):
    """Hospital creates or updates the discharge billing receipt for an accepted handover."""
    h, b = _handover_for(hid), body()
    if h["hospital_uid"] != g.uid:
        raise ApiError("This handover was not sent to your hospital", 403)
    if h["status"] != "accepted":
        raise ApiError("Accept the handover before issuing a receipt", 409)
    e = get_emergency(h["emergency_id"])
    ts = now_ms()
    receipt = _build_and_save_receipt(e, h, b, g.user["name"], ts)
    save_emergency(e)
    log_system("receipt_issued", g.uid, "hospital", e["id"], {"receipt_no": receipt["receipt_no"], "net_payable": receipt["net_payable"]})
    return ok({"receipt": receipt})


@bp.post("/handovers/<hid>/ai-draft")
@require_auth("fleet", "admin")
def ai_draft(hid):
    h = _handover_for(hid)
    e = get_emergency(h["emergency_id"])
    if g.user["role"] == "fleet" and e.get("fleet_uid") != g.uid:
        raise ApiError("This call is not assigned to you", 403)
    if h["status"] != "sent":
        raise ApiError("Drafts can only be created while the handover is waiting for the hospital", 409)
    text_out, model = draft_handover(h["summary"])
    draft = {"handover_id": hid, "text": text_out, "model": model, "generated_ms": now_ms(), "open": True}
    save("ai_drafts", hid, draft)
    return ok({"ai_summary": {"text": text_out, "model": model, "reviewed": False}})


@bp.post("/handovers/<hid>/ai-review")
@require_auth("fleet", "admin")
def ai_review(hid):
    h, b = _handover_for(hid), body()
    e = get_emergency(h["emergency_id"])
    if g.user["role"] == "fleet" and e.get("fleet_uid") != g.uid:
        raise ApiError("This call is not assigned to you", 403)
    draft = doc("ai_drafts", hid)
    if not draft or not draft.get("open"):
        raise ApiError("There is no AI draft to review", 409)
    if boolean(b, "approve"):
        save("hospital_handovers", hid, {
            "ai_summary": {
                "text": text(b, "text", 1500, required=True),
                "model": draft["model"],
                "reviewed": True,
                "reviewed_by": g.user["name"],
                "reviewed_ms": now_ms(),
            }
        })
        add_event(e, "AI-drafted summary approved for the hospital", g.user["name"])
    else:
        add_event(e, "AI-drafted summary discarded", g.user["name"])
    save("ai_drafts", hid, {"open": False})
    save_emergency(e)
    return ok({})

"""Firestore access in one place, so routes stay short and tests can swap in a fake database."""
from flask import current_app

from util import ApiError, new_id, now_ms


def jr():
    return current_app.extensions["jr"]


def doc(collection, doc_id):
    snap = jr().db.collection(collection).document(doc_id).get()
    if not snap.exists:
        return None
    d = snap.to_dict()
    d["id"] = snap.id
    return d


def save(collection, doc_id, data):
    """Merge-write. Note: lists are replaced whole, so send the full list."""
    clean = {k: v for k, v in data.items() if k != "id"}
    jr().db.collection(collection).document(doc_id).set(clean, merge=True)


def delete_doc(collection, doc_id):
    jr().db.collection(collection).document(doc_id).delete()


def query(collection, *filters):
    q = jr().db.collection(collection)
    for field, op, value in filters:
        q = q.where(field, op, value)
    return [dict(s.to_dict(), id=s.id) for s in q.stream()]


def notify(uid, kind, title, body_text, emergency_id=None):
    save("notifications", new_id("NT"), {
        "user_uid": uid, "type": kind, "title": title, "body": body_text,
        "emergency_id": emergency_id, "read": False, "created_ms": now_ms(),
    })


def log_system(action, actor_uid=None, actor_role=None, target_id=None, details=None):
    """Immutable audit trail in system_logs."""
    save("system_logs", new_id("LOG"), {
        "action": action,
        "actor_uid": actor_uid,
        "actor_role": actor_role,
        "target_id": target_id,
        "details": details or {},
        "created_ms": now_ms(),
    })


def record_history(eid, event_text, status=None, by=None):
    """Write an entry to incident_history collection."""
    save("incident_history", new_id("HIST"), {
        "emergency_id": eid,
        "status": status,
        "event": event_text,
        "by": by,
        "created_ms": now_ms(),
    })


def get_emergency(eid):
    e = doc("emergencies", eid)
    if not e:
        raise ApiError("Emergency not found", 404)
    return e


def add_event(e, text, by=None):
    e.setdefault("timeline", []).append({"ms": now_ms(), "text": text, "by": by})
    record_history(e["id"], text, status=e.get("status"), by=by)


def save_emergency(e):
    e["updated_ms"] = now_ms()  # the frontend uses this to know when to redraw
    save("emergencies", e["id"], e)


def can_view(user, e):
    uid, role = user["uid"], user["role"]
    if role == "admin" or e["reporter_uid"] == uid or uid in e.get("notified_uids", []):
        return True
    if role == "fleet":
        if e.get("fleet_uid"):
            return e["fleet_uid"] == uid or uid in (e.get("history_fleet_uids") or [])
        if uid in (e.get("history_fleet_uids") or []):
            return True
        if uid in (e.get("declined_fleet_uids") or []):
            return False
        return e["status"] == "reported" or uid in e.get("notified_fleet_uids", [])
    if role == "hospital":
        if e.get("hospital_uid"):
            return e["hospital_uid"] == uid
        if uid in (e.get("declined_hospital_uids") or []):
            return e["status"] in ("completed", "cancelled")
        return e["status"] in ("reported", "dispatched", "on_scene", "transporting") or uid in e.get("notified_hospital_uids", [])
    return e.get("fleet_uid") == uid or e.get("hospital_uid") == uid


def is_responder(user, e):
    """Admin, an accepted volunteer, or the assigned fleet."""
    uid = user["uid"]
    return user["role"] == "admin" or uid in e.get("volunteer_uids", []) or e.get("fleet_uid") == uid


def release_resources(e, fleet_status="AVAILABLE"):
    """Free volunteers and the ambulance when an emergency ends."""
    for uid in e.get("volunteer_uids", []):
        save("volunteers", uid, {"active_emergency": None})
    if e.get("fleet_uid"):
        save("ambulances", e["fleet_uid"], {"status": fleet_status, "active_assignment": None})

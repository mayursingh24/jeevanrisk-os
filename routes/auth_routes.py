"""Registration, profile settings, and 'who am I'. Roles are stored in Firestore and mirrored as Firebase custom claims."""
from flask import Blueprint, current_app, g

from auth import require_auth
from constants import (HOSPITAL_FACILITIES, ROLES, SPECIALTIES, VEHICLE_TYPES, VOLUNTEER_SKILLS)
from data import delete_doc, doc, jr, log_system, query, save
from services.dispatch import expire_stale_assignments
from util import (ApiError, body, choice, now_ms, number, ok, phone, photo_data_url, rate_limit, string_list, text)

bp = Blueprint("auth", __name__, url_prefix="/api")
PROFILE_COLLECTION = {"volunteer": "volunteers", "fleet": "ambulances", "hospital": "hospitals"}


def load_profile(user):
    col = PROFILE_COLLECTION.get(user["role"])
    return doc(col, user["uid"]) if col else None


@bp.post("/auth/register")
@require_auth(allow_new=True)
@rate_limit(limit=20, window_sec=60)
def register():
    if g.user:  # already registered: harmless to call twice
        return ok({"user": g.user, "profile": load_profile(g.user)})
    b = body()
    email = (g.token.get("email") or "").lower()
    role = choice(b, "role", ROLES)
    if email and email in current_app.config["ADMIN_EMAILS"]:
        if not g.token.get("email_verified"):
            raise ApiError("Verify your email address (or sign in with Google) to activate the admin account", 403)
        role = "admin"
    name = text(b, "name", 80, required=True)
    ts = now_ms()
    user = {
        "uid": g.uid,
        "email": email,
        "name": name,
        "phone": phone(b, "phone"),
        "role": role,
        "verified": role in ("admin", "victim"),
        "created_ms": ts,
    }
    if role == "volunteer":
        profile = {
            "uid": g.uid,
            "name": name,
            "phone": user["phone"],
            "available": False,
            "verified": False,
            "qualifications": text(b, "qualifications", 200),
            "skills": string_list(b, "skills", VOLUNTEER_SKILLS),
            "lat": None,
            "lng": None,
            "location_ms": 0,
            "active_emergency": None,
            "created_ms": ts,
        }
    elif role == "fleet":
        d_photo = photo_data_url(b, "driver_photo") if "driver_photo" in b else ""
        if d_photo:
            user["photo_url"] = d_photo
        profile = {
            "uid": g.uid,
            "operator_name": name,
            "driver_name": text(b, "driver_name", 80) or name,
            "driver_photo": d_photo,
            "phone": user["phone"],
            "callsign": text(b, "callsign", 30, required=True),
            "vehicle_type": choice(b, "vehicle_type", VEHICLE_TYPES),
            "plate": text(b, "plate", 20, required=True).upper(),
            "status": "OFFLINE",
            "lat": None,
            "lng": None,
            "location_ms": 0,
            "active_assignment": None,
            "created_ms": ts,
        }
    elif role == "hospital":
        total = number(b, "beds_total", 0, 5000, required=True, integer=True)
        icu_total = number(b, "icu_total", 0, total, integer=True) or 0
        lat = number(b, "lat", -90, 90)
        lng = number(b, "lng", -180, 180)
        profile = {
            "uid": g.uid,
            "name": text(b, "hospital_name", 120, required=True),
            "address": text(b, "address", 200),
            "phone": user["phone"],
            "specialties": string_list(b, "specialties", SPECIALTIES),
            "facilities": string_list(b, "facilities", HOSPITAL_FACILITIES),
            "beds_total": total,
            "beds_available": total,
            "icu_total": icu_total,
            "icu_available": icu_total,
            "er_status": "open",
            "accepting": True,
            "verified": False,
            "capability_level": number(b, "capability_level", 1, 3, integer=True) or 2,
            "lat": lat,
            "lng": lng,
            "updated_ms": ts,
            "created_ms": ts,
        }
    else:
        profile = None

    save("users", g.uid, user)
    if profile:
        save(PROFILE_COLLECTION[role], g.uid, profile)
    jr().set_claims(g.uid, {"role": role})
    log_system("user_registered", g.uid, role, g.uid, {"email": email})
    return ok({"user": user, "profile": profile}, 201)


@bp.get("/me")
@require_auth()
def me():
    if g.user["role"] == "fleet":
        expire_stale_assignments(query("emergencies", ("fleet_uid", "==", g.uid)))
    return ok({"user": g.user, "profile": load_profile(g.user)})


@bp.patch("/me")
@require_auth()
def update_me():
    b = body()
    upd = {}
    if "name" in b:
        upd["name"] = text(b, "name", 80, required=True)
    if "phone" in b:
        upd["phone"] = phone(b, "phone")
    if "photo_url" in b:
        upd["photo_url"] = photo_data_url(b, "photo_url")
    if upd:
        upd["updated_ms"] = now_ms()
        save("users", g.uid, upd)
        col = PROFILE_COLLECTION.get(g.user["role"])
        if col and g.user["role"] == "volunteer":
            save(col, g.uid, {k: v for k, v in upd.items() if k in ("name", "phone")})
        elif col and g.user["role"] == "fleet":
            fleet_upd = {}
            if "name" in upd:
                fleet_upd["operator_name"] = upd["name"]
            if "phone" in upd:
                fleet_upd["phone"] = upd["phone"]
            if "photo_url" in upd:
                fleet_upd["driver_photo"] = upd["photo_url"]
            if fleet_upd:
                save(col, g.uid, fleet_upd)
            if "photo_url" in upd:
                for active_e in query("emergencies", ("fleet_uid", "==", g.uid)):
                    if active_e.get("status") not in ("completed", "cancelled"):
                        save("emergencies", active_e["id"], {"fleet_driver_photo": upd["photo_url"]})
        elif col and g.user["role"] == "hospital" and "phone" in upd:
            save(col, g.uid, {"phone": upd["phone"]})
    updated_user = doc("users", g.uid)
    return ok({"user": updated_user, "profile": load_profile(updated_user)})


@bp.delete("/me")
@require_auth()
def delete_me():
    """Delete the signed-in user's profile, role record, and auth account."""
    role = g.user["role"]
    if role == "fleet":
        f = doc("ambulances", g.uid)
        if f and f.get("active_assignment"):
            raise ApiError("Finish or release your active dispatch before deleting your account", 409)
    col = PROFILE_COLLECTION.get(role)
    if col:
        delete_doc(col, g.uid)
    delete_doc("users", g.uid)
    log_system("account_deleted", g.uid, role, g.uid, {"email": g.user.get("email", "")})
    try:
        jr().delete_user(g.uid)
    except Exception:
        pass
    return ok({"deleted": True})

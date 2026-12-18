"""Admin endpoints: operational stats, user/volunteer/hospital verification, audit logs, and platform config."""
from flask import Blueprint, Response, current_app, g

from auth import require_auth
from constants import OPEN_STATUSES, ROLES
from data import delete_doc, doc, log_system, notify, query, save
from services.dispatch import expire_stale_assignments
from util import ApiError, body, boolean, choice, now_ms, number, ok

bp = Blueprint("admin", __name__, url_prefix="/api")


def _avg_minutes(pairs):
    vals = [b - a for a, b in pairs if a and b and b >= a]
    return round(sum(vals) / len(vals) / 60000, 1) if vals else None


def _count(rows, key):
    out = {}
    for r in rows:
        out[r.get(key)] = out.get(r.get(key), 0) + 1
    return out


def compute_stats():
    es = query("emergencies")
    expire_stale_assignments(es)
    vols = query("volunteers")
    fleets = query("ambulances")
    hosp = query("hospitals")
    users = query("users")
    return {
        "emergencies": {
            "total": len(es),
            "active": sum(e["status"] in OPEN_STATUSES for e in es),
            "completed": sum(e["status"] == "completed" for e in es),
            "cancelled": sum(e["status"] == "cancelled" for e in es),
            "unassigned": sum(e["status"] == "reported" for e in es),
            "by_status": _count(es, "status"),
            "by_severity": _count(es, "severity"),
            "by_category": _count(es, "category"),
        },
        "response_minutes": {
            "to_dispatch": _avg_minutes((e["created_ms"], e.get("dispatched_ms")) for e in es),
            "dispatch_to_scene": _avg_minutes((e.get("dispatched_ms"), e.get("on_scene_ms")) for e in es),
            "scene_to_handover": _avg_minutes((e.get("on_scene_ms"), e.get("handed_over_ms")) for e in es),
        },
        "users": {"total": len(users), "verified": sum(bool(u.get("verified")) for u in users)},
        "volunteers": {
            "total": len(vols),
            "available": sum(bool(v.get("available")) for v in vols),
            "verified": sum(bool(v.get("verified")) for v in vols),
            "busy": sum(bool(v.get("active_emergency")) for v in vols),
        },
        "fleets": {
            "total": len(fleets),
            "available": sum(f.get("status") == "AVAILABLE" for f in fleets),
            "busy": sum(f.get("status") not in ("AVAILABLE", "OFFLINE") for f in fleets),
        },
        "hospitals": {
            "total": len(hosp),
            "verified": sum(bool(h.get("verified")) for h in hosp),
            "accepting": sum(bool(h.get("accepting")) and h.get("er_status") != "diverting" for h in hosp),
            "beds_available": sum(h.get("beds_available", 0) for h in hosp),
            "icu_available": sum(h.get("icu_available", 0) for h in hosp),
        },
    }


@bp.get("/admin/stats")
@require_auth("admin")
def stats():
    return ok(compute_stats())


@bp.get("/admin/users")
@require_auth("admin")
def list_users():
    rows = query("users")
    return ok({"users": sorted(rows, key=lambda u: -u.get("created_ms", 0))})


@bp.post("/admin/verify/<target_type>/<uid>")
@require_auth("admin")
def verify_entity(target_type, uid):
    col_map = {"user": "users", "volunteer": "volunteers", "hospital": "hospitals"}
    if target_type not in col_map:
        raise ApiError("Invalid verification target", 400)
    col = col_map[target_type]
    rec = doc(col, uid)
    if not rec:
        raise ApiError(f"{target_type.capitalize()} not found", 404)
    verified = boolean(body(), "verified", default=True)
    ts = now_ms()
    save(col, uid, {"verified": verified, "verified_by": g.user["name"], "verified_ms": ts})
    if target_type in ("volunteer", "hospital"):
        save("users", uid, {"verified": verified})
    log_system("entity_verification", g.uid, "admin", uid, {"target_type": target_type, "verified": verified})
    notify(uid, "verification", "Verification updated",
           f"Your {target_type} profile has been {'verified' if verified else 'unverified'} by an administrator.")
    return ok({"verified": verified, "uid": uid, "target_type": target_type})


@bp.post("/admin/users/<uid>/active")
@require_auth("admin")
def set_user_active(uid):
    u = doc("users", uid)
    if not u:
        raise ApiError("User not found", 404)
    if uid == g.uid:
        raise ApiError("You cannot deactivate your own admin account", 409)
    active = boolean(body(), "active")
    save("users", uid, {"active": active, "updated_ms": now_ms()})
    log_system("user_active_changed", g.uid, "admin", uid, {"active": active})
    return ok({"uid": uid, "active": active})


@bp.post("/admin/users/<uid>/role")
@require_auth("admin")
def set_user_role(uid):
    u = doc("users", uid)
    if not u:
        raise ApiError("User not found", 404)
    if uid == g.uid:
        raise ApiError("You cannot change your own admin role", 409)
    role = choice(body(), "role", (*ROLES, "admin"), required=True)
    save("users", uid, {"role": role, "updated_ms": now_ms()})
    log_system("user_role_changed", g.uid, "admin", uid, {"role": role})
    return ok({"uid": uid, "role": role})


@bp.delete("/admin/users/<uid>")
@require_auth("admin")
def admin_delete_user(uid):
    u = doc("users", uid)
    if not u:
        raise ApiError("User not found", 404)
    if uid == g.uid:
        raise ApiError("You cannot delete your own admin account", 409)
    for col in ("volunteers", "ambulances", "hospitals"):
        if doc(col, uid):
            delete_doc(col, uid)
    delete_doc("users", uid)
    current_app.extensions["backend"]["delete_user"](uid)
    log_system("user_deleted", g.uid, "admin", uid, {"role": u.get("role")})
    return ok({"deleted": True, "uid": uid})


@bp.post("/admin/fleets/<uid>/status")
@require_auth("admin")
def admin_set_fleet_status(uid):
    f = doc("ambulances", uid)
    if not f:
        raise ApiError("Ambulance not found", 404)
    status = choice(body(), "status", ("AVAILABLE", "OFFLINE"), required=True)
    patch = {"status": status, "updated_ms": now_ms()}
    if status in ("AVAILABLE", "OFFLINE"):
        patch["active_assignment"] = None
    save("ambulances", uid, patch)
    log_system("fleet_status_override", g.uid, "admin", uid, {"status": status})
    return ok({"uid": uid, "status": status})


@bp.get("/admin/report")
@require_auth("admin")
def export_report():
    """Export all recorded emergencies as CSV for operational reporting."""
    import csv
    import io
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["ID", "Category", "Severity", "Status", "Reporter", "Ambulance", "Hospital", "Created_ms", "Dispatched_ms", "On_Scene_ms", "Completed_ms"])
    for e in sorted(query("emergencies"), key=lambda x: -x.get("created_ms", 0)):
        writer.writerow([
            e.get("id"), e.get("category"), e.get("severity"), e.get("status"),
            e.get("reporter_name"), e.get("fleet_callsign") or "", e.get("hospital_name") or "",
            e.get("created_ms") or "", e.get("dispatched_ms") or "", e.get("on_scene_ms") or "", e.get("completed_ms") or "",
        ])
    return Response(buf.getvalue(), mimetype="text/csv", headers={"Content-Disposition": "attachment; filename=jeevanrisk-report.csv"})


@bp.get("/admin/logs")
@require_auth("admin")
def list_logs():
    rows = query("system_logs")
    return ok({"logs": sorted(rows, key=lambda r: -r.get("created_ms", 0))[:100]})


@bp.get("/admin/config")
@require_auth("admin")
def get_platform_config():
    stored = doc("config", "platform") or {}
    return ok({
        "volunteer_radius_km": stored.get("volunteer_radius_km", current_app.config["VOLUNTEER_RADIUS_KM"]),
        "auto_dispatch": stored.get("auto_dispatch", current_app.config.get("AUTO_DISPATCH", True)),
    })


@bp.patch("/admin/config")
@require_auth("admin")
def update_platform_config():
    b = body()
    stored = doc("config", "platform") or {}
    patch = {"updated_ms": now_ms()}
    if "volunteer_radius_km" in b:
        r = number(b, "volunteer_radius_km", 1, 100, required=True)
        current_app.config["VOLUNTEER_RADIUS_KM"] = r
        patch["volunteer_radius_km"] = r
        log_system("config_updated", g.uid, "admin", "platform", {"volunteer_radius_km": r})
    if "auto_dispatch" in b:
        ad = boolean(b, "auto_dispatch")
        current_app.config["AUTO_DISPATCH"] = ad
        patch["auto_dispatch"] = ad
        log_system("config_updated", g.uid, "admin", "platform", {"auto_dispatch": ad})
    save("config", "platform", patch)
    merged = {**stored, **patch}
    return ok({
        "volunteer_radius_km": merged.get("volunteer_radius_km", current_app.config["VOLUNTEER_RADIUS_KM"]),
        "auto_dispatch": merged.get("auto_dispatch", current_app.config.get("AUTO_DISPATCH", True)),
    })

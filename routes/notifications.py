from flask import Blueprint, g

from auth import require_auth
from data import delete_doc, doc, query, save
from util import ApiError, ok

bp = Blueprint("notifications", __name__, url_prefix="/api")


@bp.get("/notifications")
@require_auth()
def mine():
    rows = query("notifications", ("user_uid", "==", g.uid))
    return ok({"notifications": sorted(rows, key=lambda r: -r["created_ms"])[:50]})


@bp.post("/notifications/<nid>/read")
@require_auth()
def mark_read(nid):
    n = doc("notifications", nid)
    if not n or n["user_uid"] != g.uid:
        raise ApiError("Notification not found", 404)
    save("notifications", nid, {"read": True})
    return ok({})


@bp.post("/notifications/read-all")
@require_auth()
def mark_all():
    for n in query("notifications", ("user_uid", "==", g.uid), ("read", "==", False)):
        save("notifications", n["id"], {"read": True})
    return ok({})


@bp.post("/notifications/clear")
@require_auth()
def clear_all():
    for n in query("notifications", ("user_uid", "==", g.uid)):
        if n.get("id"):
            delete_doc("notifications", n["id"])
    return ok({})

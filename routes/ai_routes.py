"""Gemini AI endpoints: incident summarizer, hospital explanation, emergency info assistant, admin insights."""
from flask import Blueprint, g

from auth import require_auth
from constants import CATEGORIES
from data import get_emergency, is_responder, log_system, query
from routes.admin import compute_stats
from services.ai import (emergency_info_assistant, explain_hospital_recommendations,
                         generate_admin_insights, summarize_incident)
from services.matching import rank_hospitals
from util import ApiError, body, now_ms, ok, rate_limit, text

bp = Blueprint("ai", __name__, url_prefix="/api")


@bp.post("/ai/summarize-incident")
@require_auth()
@rate_limit(limit=20, window_sec=60)
def ai_summarize_incident():
    b = body()
    description = text(b, "description", 1000, required=True)
    category = text(b, "category", 60)
    severity = text(b, "severity", 30)
    cat_label = CATEGORIES.get(category, {}).get("label", category) if category else None
    result = summarize_incident(description, cat_label, severity or None)
    log_system("ai_incident_summary", g.uid, g.user["role"], None, {"model": result.get("model")})
    return ok(result)


@bp.post("/emergencies/<eid>/ai-hospital-explain")
@require_auth("admin", "fleet", "volunteer")
@rate_limit(limit=20, window_sec=60)
def ai_hospital_explain(eid):
    e = get_emergency(eid)
    if not (is_responder(g.user, e) or (g.user["role"] == "fleet" and e["status"] == "reported")):
        raise ApiError("Only assigned responders can request hospital AI explanations", 403)
    matches, _ = rank_hospitals(e, query("hospitals"), now_ms())
    if not matches:
        raise ApiError("No eligible hospitals available to explain", 409)
    result = explain_hospital_recommendations(e, matches)
    return ok(result)


@bp.post("/ai/assistant")
@rate_limit(limit=20, window_sec=60)
def ai_assistant():
    b = body()
    question = text(b, "question", 500, required=True)
    result = emergency_info_assistant(question)
    return ok(result)


@bp.post("/admin/ai-insights")
@require_auth("admin")
@rate_limit(limit=15, window_sec=60)
def ai_admin_insights():
    stats = compute_stats()
    result = generate_admin_insights(stats)
    log_system("ai_admin_insights", g.uid, "admin", None, {"model": result.get("model")})
    return ok(result)

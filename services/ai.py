"""Gemini AI integration (server-side only).

All AI outputs are clearly labeled as AI-generated assistance for human review.
AI must never fabricate hospital beds, specialists, or medical diagnoses.
"""
import json
import re

import requests
from flask import current_app

from util import ApiError

HANDOVER_PROMPT = """You are helping a paramedic prepare a short verbal handover for a hospital emergency department.
Use ONLY the facts in the JSON below. Do not invent diagnoses, medications, vitals or history.
If something is missing write "not recorded". Use this order: Situation, Background, Assessment, Recommendation.
Keep it under 120 words, plain language, no markdown.

JSON:
{payload}
"""

INCIDENT_PROMPT = """You are an emergency dispatch triage assistant. Analyze the incident description below and return a JSON object with these exact keys:
- "incident_category": string (best matching category)
- "reported_affected_people": string (number or "not specified")
- "key_information": array of short strings (facts explicitly stated)
- "missing_information": array of short strings (important details not yet provided)
- "suggested_priority_for_human_review": string ("low", "moderate", "high", or "critical" with brief operational rationale; do NOT make a medical diagnosis)

Incident details:
{payload}
"""

HOSPITAL_EXPLAIN_PROMPT = """You are explaining hospital recommendation scores to an emergency dispatcher.
Use ONLY the verified hospital records in the JSON below. NEVER invent bed counts, ICU beds, specialists, capabilities, distances, or travel times.
In 2-4 concise sentences, explain why the top hospital(s) scored highest and note any important caveats (such as unverified status or stale capacity data).

JSON:
{payload}
"""

ASSISTANT_PROMPT = """You are the JeevanRisk OS Emergency Information Assistant.
Provide calm, safe, general emergency-process guidance for the user's question.
RULES:
1. If the situation could be life-threatening, ALWAYS clearly direct the user to call local emergency services (such as 112 or 911) immediately.
2. Never claim to replace emergency professionals or give a medical diagnosis.
3. Keep the response concise (under 150 words) and practical.

User question: {question}
"""

ADMIN_INSIGHTS_PROMPT = """You are an operations analyst for JeevanRisk OS.
Summarize the real operational metrics below into 4 concise bullet points covering:
1. Emergency volume & severity trends
2. Response-time patterns
3. Hospital capacity & volunteer/fleet availability
4. Potential operational bottlenecks

Use ONLY the numbers provided in the JSON. Do not invent any figures.

Metrics JSON:
{payload}
"""


def ai_enabled():
    return bool(current_app.config.get("GEMINI_API_KEY"))


def _call_gemini(prompt_text, json_mode=False):
    key = current_app.config.get("GEMINI_API_KEY")
    if not key:
        raise ApiError("Gemini AI is not configured on this server (GEMINI_API_KEY missing)", 503)
    model = current_app.config.get("GEMINI_MODEL", "gemini-3.5-flash-lite")
    body = {"contents": [{"parts": [{"text": prompt_text}]}]}
    if json_mode:
        body["generationConfig"] = {"responseMimeType": "application/json"}
    try:
        r = requests.post(
            f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
            headers={"x-goog-api-key": key, "Content-Type": "application/json"},
            json=body,
            timeout=20,
        )
        if r.status_code in (400, 401, 403):
            raise ApiError("Gemini API key is invalid or rejected by Google AI", 502)
        r.raise_for_status()
        text_out = r.json()["candidates"][0]["content"]["parts"][0]["text"].strip()
        return text_out, model
    except ApiError:
        raise
    except Exception:
        raise ApiError("The AI service did not respond. Please proceed manually.", 502)


def draft_handover(summary):
    safe = json.loads(json.dumps(summary))
    safe.get("patient", {}).pop("name", None)
    return _call_gemini(HANDOVER_PROMPT.format(payload=json.dumps(safe)))


def summarize_incident(description, category=None, severity=None):
    payload = {"description": description, "reported_category": category, "reported_severity": severity}
    raw, model = _call_gemini(INCIDENT_PROMPT.format(payload=json.dumps(payload)), json_mode=True)
    cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw).strip()
    try:
        parsed = json.loads(cleaned)
    except ValueError:
        raise ApiError("AI returned an unreadable format. Please review the description manually.", 502)
    required = ("incident_category", "reported_affected_people", "key_information",
                "missing_information", "suggested_priority_for_human_review")
    if not isinstance(parsed, dict) or not all(k in parsed for k in required):
        raise ApiError("AI response missed required structured fields.", 502)
    parsed["ai_generated"] = True
    parsed["model"] = model
    parsed["disclaimer"] = "AI-generated operational summary for human review only. Not a medical diagnosis."
    return parsed


def explain_hospital_recommendations(emergency, matches):
    safe_e = {"category": emergency.get("category"), "severity": emergency.get("severity")}
    top = [{k: m[k] for k in ("name", "score", "distance_km", "eta_min", "beds_available", "icu_available",
                              "specialty_match", "er_status", "verified", "data_fresh", "breakdown")}
           for m in matches[:5]]
    text_out, model = _call_gemini(HOSPITAL_EXPLAIN_PROMPT.format(payload=json.dumps({"emergency": safe_e, "top_matches": top})))
    return {"explanation": text_out, "model": model, "ai_generated": True}


def emergency_info_assistant(question):
    text_out, model = _call_gemini(ASSISTANT_PROMPT.format(question=question))
    return {
        "answer": text_out,
        "model": model,
        "ai_generated": True,
        "notice": "For life-threatening emergencies, call local emergency services (112 / 911) immediately.",
    }


def generate_admin_insights(stats):
    text_out, model = _call_gemini(ADMIN_INSIGHTS_PROMPT.format(payload=json.dumps(stats)))
    return {
        "insights": text_out,
        "model": model,
        "ai_generated": True,
        "disclaimer": "AI-generated operational summary based on recorded platform metrics.",
    }

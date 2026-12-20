"""Hospital matching: transparent 100-point score with configurable weights.

  distance 30 | specialty 25 | beds & ICU 15 | ER status 10 | facility & capability 15 | recently updated 5

Hospitals that cannot take the patient are excluded and listed with the reason,
so a human dispatcher can see why a nearby hospital is missing.
"""
import math

from constants import CATEGORIES

WEIGHTS = {
    "distance": 30,
    "specialty": 25,
    "beds": 15,
    "er_status": 10,
    "capability": 15,
    "responsiveness": 5,
}
FAR_KM = 30          # distance score reaches 0 at this range
STALE_MIN = 60       # hospital data older than this counts as not recently confirmed
ROAD_FACTOR = 1.3    # straight-line -> rough road distance
AVG_SPEED_KMH = 40   # rough urban ambulance speed


def haversine_km(lat1, lng1, lat2, lng2):
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def eta_minutes(km):
    """Estimate only. Straight-line distance, not live traffic."""
    return max(1, round(km * ROAD_FACTOR / AVG_SPEED_KMH * 60))


def rank_hospitals(emergency, hospitals, now_ms, weights=None):
    w = weights or WEIGHTS
    cat = emergency.get("category", "other")
    need = CATEGORIES.get(cat, CATEGORIES["other"])["specialty"]
    serious = emergency.get("severity") in ("high", "critical")
    matches, excluded = [], []

    for h in hospitals:
        if not h.get("uid"):
            continue
        name = h.get("name") or "Hospital"
        reason = None
        if h.get("lat") is None or h.get("lng") is None:
            reason = "No location on file"
        elif not h.get("accepting", True):
            reason = "Not accepting patients"
        elif h.get("er_status") == "diverting":
            reason = "Emergency department is diverting patients"
        elif h.get("beds_available", 0) <= 0:
            reason = "No beds available"
        if reason:
            excluded.append({"uid": h["uid"], "name": name, "reason": reason})
            continue

        km = haversine_km(emergency["lat"], emergency["lng"], h["lat"], h["lng"])
        has_specialty = need == "general" or need in h.get("specialties", [])
        total, free = h.get("beds_total") or 0, h.get("beds_available", 0)
        icu_free = h.get("icu_available", 0)
        icu_total = h.get("icu_total", 0)
        facilities = h.get("facilities", [])

        beds_score = w["beds"] * min(1, free / 5)
        if total and free / total < 0.1:
            beds_score *= 0.5  # nearly full
        if serious and icu_free > 0:
            beds_score = min(w["beds"], beds_score + 3)

        level = h.get("capability_level", 2)
        cap_score = w["capability"] * (level / 3 if serious else 0.6)
        if serious and ("icu" in facilities or "trauma_bay" in facilities):
            cap_score = min(w["capability"], cap_score + 2)

        fresh = now_ms - h.get("updated_ms", 0) <= STALE_MIN * 60000
        parts = {
            "distance": w["distance"] * max(0, 1 - km / FAR_KM),
            "specialty": w["specialty"] if has_specialty else 0,
            "beds": beds_score,
            "er_status": w["er_status"] if h.get("er_status", "open") == "open" else w["er_status"] * 0.4,
            "capability": cap_score,
            "responsiveness": w["responsiveness"] if fresh else 0,
        }
        reasons = []
        if has_specialty:
            reasons.append(f"Has {need} specialty")
        if serious and icu_free > 0:
            reasons.append(f"{icu_free} ICU bed(s) free")
        if h.get("verified"):
            reasons.append("Verified hospital")

        matches.append({
            "uid": h["uid"],
            "name": name,
            "address": h.get("address", ""),
            "lat": h["lat"],
            "lng": h["lng"],
            "verified": bool(h.get("verified", False)),
            "score": round(sum(parts.values()), 1),
            "breakdown": {k: round(v, 1) for k, v in parts.items()},
            "reasons": reasons,
            "distance_km": round(km, 1),
            "eta_min": eta_minutes(km),
            "beds_available": free,
            "beds_total": total,
            "icu_available": icu_free,
            "icu_total": icu_total,
            "facilities": facilities,
            "er_status": h.get("er_status", "open"),
            "capability_level": level,
            "specialty_match": has_specialty,
            "needed_specialty": need,
            "data_fresh": fresh,
        })

    matches.sort(key=lambda m: (-m["score"], m["distance_km"]))
    return matches, excluded

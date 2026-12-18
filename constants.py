"""Shared lists used by both the API and the frontend (served from /api/meta)."""

ROLES = ("victim", "volunteer", "fleet", "hospital")  # 'admin' can never be self-selected
SEVERITIES = ("low", "moderate", "high", "critical")

# category -> label shown to people, and the hospital specialty it needs
CATEGORIES = {
    "road_accident": {"label": "Road Accident", "specialty": "trauma"},
    "cardiac": {"label": "Cardiac Emergency", "specialty": "cardiology"},
    "breathing": {"label": "Breathing Difficulty", "specialty": "pulmonology"},
    "fire": {"label": "Fire Emergency", "specialty": "burns"},
    "medical": {"label": "Medical Emergency", "specialty": "general"},
    "trauma": {"label": "Injury / Trauma", "specialty": "trauma"},
    "disaster": {"label": "Natural Disaster", "specialty": "trauma"},
    "rescue": {"label": "Rescue Request", "specialty": "trauma"},
    "other": {"label": "Other", "specialty": "general"},
}

SPECIALTIES = [
    "cardiology", "trauma", "neurology", "pulmonology",
    "burns", "obstetrics", "toxicology", "orthopedics", "general",
]

HOSPITAL_FACILITIES = {
    "icu": "Intensive Care Unit (ICU)",
    "trauma_bay": "Trauma Bay",
    "ventilator": "Ventilator Support",
    "blood_bank": "Blood Bank",
    "burn_unit": "Burn Unit",
    "cath_lab": "Cath Lab",
    "ct_scan": "CT / MRI Imaging",
    "ot": "24/7 Operating Theatre",
}

ER_STATUSES = ("open", "busy", "diverting")

VEHICLE_TYPES = {
    "bls": "Basic Life Support (BLS)",
    "als": "Advanced Life Support (ALS)",
    "icu_mobile": "Mobile ICU",
    "rescue": "Rescue / Extrication",
}

VOLUNTEER_SKILLS = {
    "first_aid": "First Aid",
    "cpr": "CPR Trained",
    "medical_professional": "Doctor / Nurse / Paramedic",
    "emt": "EMT / First Responder",
    "driver": "Has a Vehicle",
    "rescue": "Search & Rescue",
}

OPEN_STATUSES = ("reported", "dispatched", "on_scene", "transporting", "handed_over")
SOS_WAIT_TIMEOUT_MS = 3 * 60 * 1000  # 3 minutes max wait for initial SOS acceptance
ASSIGNMENT_TIMEOUT_MS = 2 * 60 * 60 * 1000  # 2 hours max without progress/hospital arrival
EMERGENCY_MAX_ACTIVE_MS = 3 * 60 * 60 * 1000  # 3 hours hard max active limit before hospital admission

# Fleet lifecycle: AVAILABLE -> ASSIGNED -> EN_ROUTE -> ON_SCENE -> PATIENT_PICKED_UP -> EN_ROUTE_TO_HOSPITAL -> COMPLETED
ASSIGNMENT_FLOW = (
    "ASSIGNED",
    "EN_ROUTE",
    "ON_SCENE",
    "PATIENT_PICKED_UP",
    "EN_ROUTE_TO_HOSPITAL",
    "COMPLETED",
)
NEXT_STEP = {a: b for a, b in zip(ASSIGNMENT_FLOW, ASSIGNMENT_FLOW[1:])}
EMERGENCY_STATUS_FOR = {
    "ASSIGNED": "dispatched",
    "EN_ROUTE": "dispatched",
    "ON_SCENE": "on_scene",
    "PATIENT_PICKED_UP": "transporting",
    "EN_ROUTE_TO_HOSPITAL": "transporting",
    "COMPLETED": "completed",
}
STEP_TIMESTAMP = {
    "ASSIGNED": "dispatched_ms",
    "EN_ROUTE": "en_route_ms",
    "ON_SCENE": "on_scene_ms",
    "PATIENT_PICKED_UP": "picked_up_ms",
    "EN_ROUTE_TO_HOSPITAL": "returning_ms",
    "COMPLETED": "completed_ms",
}

PARAMEDIC_CHECKLIST = [
    ("scene_safe", "Scene is safe"),
    ("airway", "Airway is clear"),
    ("breathing", "Breathing assessed"),
    ("circulation", "Pulse and circulation checked"),
    ("bleeding", "Major bleeding controlled"),
    ("consciousness", "Consciousness level recorded"),
    ("spine", "Spinal precautions considered"),
    ("allergies", "Allergies asked"),
    ("medications", "Current medications asked"),
    ("history", "Relevant medical history asked"),
]

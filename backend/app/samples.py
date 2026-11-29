"""Sample data: 12 test utterances with pre-computed extractions."""

from __future__ import annotations

SAMPLES = [
    {
        "id": 1,
        "utterance": "Sunita Devi, saat mahina pregnant hai, weight bawan kilo, BP normal hai, tees iron ki goli de di, agli visit das December ko.",
        "extraction": {
            "language_mix": "hinglish",
            "records": [{
                "beneficiary_name": "Sunita Devi",
                "category": "pregnant_woman",
                "pregnancy_month": 7,
                "age_months": None,
                "weight_kg": 52.0,
                "height_cm": None,
                "bp_status": "normal",
                "symptoms": [],
                "supplements": [{"type": "ifa", "quantity": 30}],
                "referral": {"referred": False, "to": None},
                "next_visit_date": None,
                "next_visit_offset_days": 13,
                "uncertain_fields": [],
                "readback_text": "Sunita Devi, saat mahina pregnant, weight 52 kilo, BP normal, IFA 30 goli, agli visit 10 December. Theek hai?"
            }]
        },
        "tests": "Hindi number words, date parsing, complete record"
    },
    {
        "id": 2,
        "utterance": "Meena Kumari, paanch mahina pregnant, iron goli de di.",
        "extraction": {
            "language_mix": "hinglish",
            "records": [{
                "beneficiary_name": "Meena Kumari",
                "category": "pregnant_woman",
                "pregnancy_month": 5,
                "age_months": None,
                "weight_kg": None,
                "height_cm": None,
                "bp_status": None,
                "symptoms": [],
                "supplements": [{"type": "ifa", "quantity": None}],
                "referral": {"referred": False, "to": None},
                "next_visit_date": None,
                "uncertain_fields": [],
                "readback_text": "Meena Kumari, paanch mahina pregnant, IFA di. Weight kitna tha?"
            }]
        },
        "followup_answers": {
            "weight_kg": {"value": 64.0, "label": "64 kilo"},
            "next_visit_date": {"offset_days": 7, "label": "7 din baad"}
        },
        "tests": "Two-question follow-up: weight then next visit"
    },
    {
        "id": 3,
        "utterance": "Raju, dui bochhor, ojon shat point paanch kilo, jor ache.",
        "extraction": {
            "language_mix": "benglish",
            "records": [{
                "beneficiary_name": "Raju",
                "category": "child_under_6",
                "pregnancy_month": None,
                "age_months": 24,
                "weight_kg": 7.5,
                "height_cm": None,
                "bp_status": None,
                "symptoms": ["fever"],
                "supplements": [],
                "referral": {"referred": False, "to": None},
                "next_visit_date": None,
                "uncertain_fields": [],
                "readback_text": "Raju, 24 months, ojon 7.5 kilo, jor ache. Theek hai?"
            }]
        },
        "tests": "Benglish, decimal point, year-to-month conversion"
    },
    {
        "id": 4,
        "utterance": "Rina Das, choy mash pregnant, weight fifty five kilo, iron tablet thirty diyechi, porer visit porshu.",
        "extraction": {
            "language_mix": "benglish",
            "records": [{
                "beneficiary_name": "Rina Das",
                "category": "pregnant_woman",
                "pregnancy_month": 6,
                "age_months": None,
                "weight_kg": 55.0,
                "height_cm": None,
                "bp_status": None,
                "symptoms": [],
                "supplements": [{"type": "ifa", "quantity": 30}],
                "referral": {"referred": False, "to": None},
                "next_visit_date": None,
                "next_visit_offset_days": 2,
                "uncertain_fields": [],
                "readback_text": "Rina Das, choy mash pregnant, weight 55 kilo, IFA 30, porer visit 29 November. Theek ache?"
            }]
        },
        "tests": "Benglish with English numbers, porshu resolved by future tense"
    },
    {
        "id": 5,
        "utterance": "Pooja, nau mahina pregnant, weight 58, calcium ki goli di, kal aana hai.",
        "extraction": {
            "language_mix": "hinglish",
            "records": [{
                "beneficiary_name": "Pooja",
                "category": "pregnant_woman",
                "pregnancy_month": 9,
                "age_months": None,
                "weight_kg": 58.0,
                "height_cm": None,
                "bp_status": None,
                "symptoms": [],
                "supplements": [{"type": "calcium", "quantity": None}],
                "referral": {"referred": False, "to": None},
                "next_visit_date": None,
                "next_visit_offset_days": 1,
                "uncertain_fields": [],
                "readback_text": "Pooja, nau mahina pregnant, weight 58 kilo, calcium goli, agli visit kal. Theek hai?"
            }]
        },
        "tests": "kal resolved by aana hai (future)"
    },
    {
        "id": 6,
        "utterance": "Ritu, ek saal, weight nau kilo. Aur Aman, teen saal, weight 12 kilo. Dono ko take home ration diya.",
        "extraction": {
            "language_mix": "hinglish",
            "records": [
                {
                    "beneficiary_name": "Ritu",
                    "category": "child_under_6",
                    "pregnancy_month": None,
                    "age_months": 12,
                    "weight_kg": 9.0,
                    "height_cm": None,
                    "bp_status": None,
                    "symptoms": [],
                    "supplements": [{"type": "take_home_ration", "quantity": None}],
                    "referral": {"referred": False, "to": None},
                    "next_visit_date": None,
                    "uncertain_fields": [],
                    "readback_text": "Ritu, 12 months, weight 9 kilo, THR diya. Theek hai?"
                },
                {
                    "beneficiary_name": "Aman",
                    "category": "child_under_6",
                    "pregnancy_month": None,
                    "age_months": 36,
                    "weight_kg": 12.0,
                    "height_cm": None,
                    "bp_status": None,
                    "symptoms": [],
                    "supplements": [{"type": "take_home_ration", "quantity": None}],
                    "referral": {"referred": False, "to": None},
                    "next_visit_date": None,
                    "uncertain_fields": [],
                    "readback_text": "Aman, 36 months, weight 12 kilo, THR diya. Theek hai?"
                }
            ]
        },
        "tests": "Multiple beneficiaries, shared supplement"
    },
    {
        "id": 7,
        "utterance": "Kavita, aath mahina pregnant, weight 60... nahi nahi, 56 kilo.",
        "extraction": {
            "language_mix": "hinglish",
            "records": [{
                "beneficiary_name": "Kavita",
                "category": "pregnant_woman",
                "pregnancy_month": 8,
                "age_months": None,
                "weight_kg": 56.0,
                "height_cm": None,
                "bp_status": None,
                "symptoms": [],
                "supplements": [],
                "referral": {"referred": False, "to": None},
                "next_visit_date": None,
                "uncertain_fields": [],
                "readback_text": "Kavita, aath mahina pregnant, weight 56 kilo. Theek hai?"
            }]
        },
        "followup_answers": {
            "next_visit_date": {"offset_days": 14, "label": "14 din baad"}
        },
        "tests": "Self-correction"
    },
    {
        "id": 8,
        "utterance": "Anita, saat mahina pregnant, weight pachaas ya shayad ikyavan kilo.",
        "extraction": {
            "language_mix": "hinglish",
            "records": [{
                "beneficiary_name": "Anita",
                "category": "pregnant_woman",
                "pregnancy_month": 7,
                "age_months": None,
                "weight_kg": None,
                "height_cm": None,
                "bp_status": None,
                "symptoms": [],
                "supplements": [],
                "referral": {"referred": False, "to": None},
                "next_visit_date": None,
                "uncertain_fields": ["weight_kg"],
                "readback_text": "Anita, saat mahina pregnant, weight clear nahi hua. Weight kitna tha?"
            }]
        },
        "followup_answers": {
            "weight_kg": {"value": 51.0, "label": "51 kilo"},
            "next_visit_date": {"offset_days": 7, "label": "7 din baad"}
        },
        "tests": "Worker uncertainty; app must ask"
    },
    {
        "id": 9,
        "utterance": "Aaj bahut garmi hai, chai pi lo.",
        "extraction": {
            "language_mix": "hinglish",
            "records": []
        },
        "tests": "Non-register chatter"
    },
    {
        "id": 10,
        "utterance": "Sabina Khatun, teen mahina pregnant, BP high bola, PHC refer kiya.",
        "extraction": {
            "language_mix": "hinglish",
            "records": [{
                "beneficiary_name": "Sabina Khatun",
                "category": "pregnant_woman",
                "pregnancy_month": 3,
                "age_months": None,
                "weight_kg": None,
                "height_cm": None,
                "bp_status": "high",
                "symptoms": [],
                "supplements": [],
                "referral": {"referred": True, "to": "PHC"},
                "next_visit_date": None,
                "uncertain_fields": [],
                "readback_text": "Sabina Khatun, teen mahina pregnant, BP high, PHC refer. Theek hai?"
            }]
        },
        "followup_answers": {
            "weight_kg": {"value": 48.0, "label": "48 kilo"},
            "next_visit_date": {"offset_days": 7, "label": "7 din baad"}
        },
        "tests": "Records stated BP only; no diagnosis"
    },
    {
        "id": 11,
        "utterance": "Arjun, 18 months, height 78 cm, weight 9.5, IFA syrup diya.",
        "extraction": {
            "language_mix": "hinglish",
            "records": [{
                "beneficiary_name": "Arjun",
                "category": "child_under_6",
                "pregnancy_month": None,
                "age_months": 18,
                "weight_kg": 9.5,
                "height_cm": 78.0,
                "bp_status": None,
                "symptoms": [],
                "supplements": [{"type": "ifa", "quantity": None}],
                "referral": {"referred": False, "to": None},
                "next_visit_date": None,
                "uncertain_fields": [],
                "readback_text": "Arjun, 18 months, height 78 cm, weight 9.5 kilo, IFA syrup. Theek hai?"
            }]
        },
        "tests": "English-number code-switching"
    },
    {
        "id": 12,
        "utterance": "Mou, dui bochhor, ojon, ei, ekdom bhuley gechhi kotota.",
        "extraction": {
            "language_mix": "benglish",
            "records": [{
                "beneficiary_name": "Mou",
                "category": "child_under_6",
                "pregnancy_month": None,
                "age_months": 24,
                "weight_kg": None,
                "height_cm": None,
                "bp_status": None,
                "symptoms": [],
                "supplements": [],
                "referral": {"referred": False, "to": None},
                "next_visit_date": None,
                "uncertain_fields": ["weight_kg"],
                "readback_text": "Mou, 24 months, ojon janina. Ojon koto chhilo?"
            }]
        },
        "followup_answers": {
            "weight_kg": {"value": 10.5, "label": "10.5 kilo"}
        },
        "tests": "Benglish disfluency and I forgot"
    }
]


def get_samples() -> list[dict]:
    """Return the 12 sample utterances with expected extractions."""
    return SAMPLES


def get_sample_by_id(sample_id: int) -> dict | None:
    """Return a specific sample by ID."""
    for s in SAMPLES:
        if s["id"] == sample_id:
            return s
    return None

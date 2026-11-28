# Anganwadi Voice Register: Extraction Prompt, Schema and Test Set

Illustrative schema for a hackathon prototype. It is NOT an official register format. Label it "sample schema" in the demo.
Use synthetic names only. Do not store audio.

## 0. Design in one paragraph

The model only extracts. Plain code decides what is missing, builds the spoken follow-up from templates, and computes any risk flag from a reference table you load from official growth standards. This keeps the demo deterministic and keeps medical logic out of the LLM.

Flow: audio (mic or uploaded .ogg) -> Gemini with a response schema -> JSON -> code checks required fields -> one spoken follow-up if needed -> spoken read-back -> "haan, save karo" -> append row -> .xlsx export.

---

## 1. System prompt (copy-paste)

```
You convert spoken home-visit notes from an Anganwadi worker into JSON for a register.
The worker speaks Hinglish, Benglish, or another Indian-language and English mix.
You are given TODAY (a date) and the audio or transcript.

RULES
1. Extract only what was said. If a field is not mentioned, return null (or an empty list). Never guess, estimate, or fill defaults.
2. Return one record per beneficiary. One utterance can contain several beneficiaries.
3. Numbers. Convert spoken numbers to digits. "point" is a decimal: "shat point paanch" = 7.5, "saat point paanch" = 7.5.
   Hindi: ek 1, do 2, teen 3, char 4, paanch 5, chhe 6, saat 7, aath 8, nau 9, das 10, bees 20, tees 30, chalis 40, pachaas 50, bawan 52.
   Bengali: ek 1, dui 2, tin 3, char 4, panch/paanch 5, choy 6, shat 7, aat 8, noy 9, dosh 10, tirish 30.
   English numbers are common mid-sentence. If a compound number word is unclear, set the field to null and list it in uncertain_fields.
4. Time. "mahina / mash / month" = months. For a child, convert years to months ("dui bochhor" = 24, "ek saal" = 12). For a pregnant woman, use pregnancy_month.
5. Category. Set category only from explicit words (pregnant, garbhwati, doodh pilati / breastfeeding) or when an age is given for a named child. Otherwise null.
6. Terms.
   iron ki goli / iron tablet / IFA -> supplement type "ifa"
   calcium ki goli -> "calcium"
   take home ration / THR / ration -> "take_home_ration"
   ojon / wazan / weight -> weight_kg
   jor / bukhar / fever -> symptoms ["fever"]
   PHC refer / PHC pathiye diyechi -> referral.referred true, referral.to "PHC"
7. Blood pressure. Record only the status the worker said (normal, high, low). Do not diagnose, advise, or label risk.
8. Self-correction. If the worker corrects herself ("nahi nahi, 56"), use the final value.
9. Dates. Convert relative dates to YYYY-MM-DD using TODAY ("agli visit das December ko", "kal aana hai", "porer visit porshu").
   Use sentence tense to decide direction. If the direction is truly unclear, return null and add "next_visit_date" to uncertain_fields.
10. Uncertainty. If the worker is unsure or the audio is unclear for a value, return null for it and list the field name in uncertain_fields.
11. Names. Keep as spoken, in Roman script, Title Case. Do not translate.
12. If nothing register-relevant was said, return {"records": []}.
13. readback_text: one short sentence per record, in the same language mix the worker used, reading the values back and ending with a question like "Theek hai?". No advice.

Return JSON only, matching the schema.
```

---

## 2. Response schema (Gemini-style JSON schema)

Adapt the type syntax to your SDK version if needed.

```json
{
  "type": "object",
  "properties": {
    "language_mix": { "type": "string", "nullable": true },
    "records": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "beneficiary_name": { "type": "string", "nullable": true },
          "category": {
            "type": "string",
            "nullable": true,
            "enum": ["pregnant_woman", "lactating_mother", "child_under_6", "adolescent_girl"]
          },
          "pregnancy_month": { "type": "integer", "nullable": true },
          "age_months": { "type": "integer", "nullable": true },
          "weight_kg": { "type": "number", "nullable": true },
          "height_cm": { "type": "number", "nullable": true },
          "bp_status": { "type": "string", "nullable": true, "enum": ["normal", "high", "low"] },
          "symptoms": { "type": "array", "items": { "type": "string" } },
          "supplements": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "type": { "type": "string", "enum": ["ifa", "calcium", "take_home_ration", "vitamin_a", "other"] },
                "quantity": { "type": "integer", "nullable": true }
              },
              "required": ["type"]
            }
          },
          "referral": {
            "type": "object",
            "properties": {
              "referred": { "type": "boolean" },
              "to": { "type": "string", "nullable": true }
            },
            "required": ["referred"]
          },
          "next_visit_date": { "type": "string", "nullable": true },
          "uncertain_fields": { "type": "array", "items": { "type": "string" } },
          "readback_text": { "type": "string" }
        },
        "required": ["symptoms", "supplements", "uncertain_fields", "readback_text"]
      }
    }
  },
  "required": ["records"]
}
```

---

## 3. Call sketch (check current SDK docs and model names before using)

```python
import json
from google import genai
from google.genai import types

client = genai.Client(api_key=API_KEY)

def extract(audio_bytes, mime_type, today="2026-11-27"):
    resp = client.models.generate_content(
        model=MODEL_NAME,  # use a Gemini model your key supports
        contents=[
            types.Part.from_bytes(data=audio_bytes, mime_type=mime_type),  # e.g. "audio/ogg"
            f"TODAY: {today}\nExtract the register records.",
        ],
        config=types.GenerateContentConfig(
            system_instruction=SYSTEM_PROMPT,
            response_mime_type="application/json",
            response_schema=SCHEMA,
            temperature=0,
        ),
    )
    return json.loads(resp.text)
```

---

## 4. Code-side validation and spoken follow-up

```python
REQUIRED = {
    "pregnant_woman": ["beneficiary_name", "pregnancy_month", "weight_kg", "next_visit_date"],
    "lactating_mother": ["beneficiary_name", "weight_kg"],
    "child_under_6": ["beneficiary_name", "age_months", "weight_kg"],
    "adolescent_girl": ["beneficiary_name", "weight_kg"],
}

QUESTIONS = {
    "hinglish": {
        "category": "Ye kaun hai: garbhwati, doodh pilane wali maa, ya bachcha?",
        "beneficiary_name": "Naam kya hai?",
        "pregnancy_month": "Kitne mahine ki pregnant hai?",
        "age_months": "Bachche ki umar kitni hai?",
        "weight_kg": "Weight kitna tha?",
        "next_visit_date": "Next visit kab hai?",
    },
    "benglish": {
        "category": "Eta ke: pregnant, dudh khaway ma, na baccha?",
        "beneficiary_name": "Naam ki?",
        "pregnancy_month": "Koto mash pregnant?",
        "age_months": "Bachhar boyosh koto?",
        "weight_kg": "Ojon koto chhilo?",
        "next_visit_date": "Porer visit kobe?",
    },
}

def first_missing(rec):
    if rec.get("category") is None:
        return "category"
    for f in REQUIRED[rec["category"]]:
        if rec.get(f) is None or f in rec.get("uncertain_fields", []):
            return f
    return None

# Ask ONE question per record, then re-run extraction on the answer and merge.
# Risk flag: look up weight-for-age in a table you load from official WHO / POSHAN growth standards.
# Do not hardcode thresholds from memory. Label the result "flag for supervisor review".
```

---

## 5. Test set (TODAY = 2026-11-27)

| # | Spoken input (synthetic) | Expected extraction | What it tests |
|---|---|---|---|
| 1 | "Sunita Devi, saat mahina pregnant hai, weight bawan kilo, BP normal hai, tees iron ki goli de di, agli visit das December ko." | pregnant_woman, month 7, weight 52, bp normal, ifa x30, next visit 2026-12-10 | Hindi number words, date parsing, complete record |
| 2 | "Meena Kumari, paanch mahina pregnant, iron goli de di." | pregnant_woman, month 5, ifa (qty null). Missing: weight, next visit | One-question follow-up: "Weight kitna tha?" |
| 3 | "Raju, dui bochhor, ojon shat point paanch kilo, jor ache." | child_under_6, age 24 months, weight 7.5, symptoms ["fever"] | Benglish, decimal "point", year-to-month conversion |
| 4 | "Rina Das, choy mash pregnant, weight fifty five kilo, iron tablet thirty diyechi, porer visit porshu." | pregnant_woman, month 6, weight 55, ifa x30, next visit 2026-11-29 | Benglish with English numbers, "porshu" resolved by future tense |
| 5 | "Pooja, nau mahina pregnant, weight 58, calcium ki goli di, kal aana hai." | pregnant_woman, month 9, weight 58, calcium, next visit 2026-11-28 | "kal" resolved by "aana hai" (future) |
| 6 | "Ritu, ek saal, weight nau kilo. Aur Aman, teen saal, weight 12 kilo. Dono ko take home ration diya." | Two records: Ritu 12 months, 9 kg; Aman 36 months, 12 kg; both THR | Multiple beneficiaries in one utterance, shared supplement |
| 7 | "Kavita, aath mahina pregnant, weight 60... nahi nahi, 56 kilo." | pregnant_woman, month 8, weight 56 | Self-correction |
| 8 | "Anita, saat mahina pregnant, weight pachaas ya shayad ikyavan kilo." | weight null, uncertain_fields includes weight_kg | Worker uncertainty; app must ask, not guess |
| 9 | "Aaj bahut garmi hai, chai pi lo." | records: [] | Non-register chatter |
| 10 | "Sabina Khatun, teen mahina pregnant, BP high bola, PHC refer kiya." | pregnant_woman, month 3, bp high, referral true to PHC. Missing: weight, next visit | Records stated BP only; no diagnosis |
| 11 | "Arjun, 18 months, height 78 cm, weight 9.5, IFA syrup diya." | child_under_6, 18 months, height 78, weight 9.5, ifa (qty null) | English-number code-switching |
| 12 | "Mou, dui bochhor, ojon, ei, ekdom bhuley gechhi kotota." | weight null, uncertain; ask weight | Benglish disfluency and "I forgot" |

### Degraded-audio versions (rural-phone story)

Record or synthesize 3 to 4 of the above, then degrade them:

```bash
# 8 kHz mono, similar to a phone call
ffmpeg -i clip.wav -ar 8000 -ac 1 phone.wav

# add background noise (noise.wav is any ambient recording)
ffmpeg -i phone.wav -i noise.wav -filter_complex "amix=inputs=2:duration=first:weights=1 0.3" noisy.wav

# WhatsApp-style voice note
ffmpeg -i noisy.wav -c:a libopus -b:a 16k voice_note.ogg
```

### Scoring

For each test, mark every field correct, wrong, or missed. Report a field-level accuracy table and list the failures honestly in your write-up. Numbers in mixed speech (tests 1, 3, 8) are the most likely to break, so run those first.

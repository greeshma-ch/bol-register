/** Types matching the backend schemas */

export interface Supplement {
  type: 'ifa' | 'calcium' | 'take_home_ration' | 'vitamin_a' | 'other';
  quantity: number | null;
}

export interface Referral {
  referred: boolean;
  to: string | null;
}

export interface ExtractionRecord {
  beneficiary_name: string | null;
  category: 'pregnant_woman' | 'lactating_mother' | 'child_under_6' | 'adolescent_girl' | null;
  pregnancy_month: number | null;
  age_months: number | null;
  weight_kg: number | null;
  height_cm: number | null;
  bp_status: 'normal' | 'high' | 'low' | null;
  symptoms: string[];
  supplements: Supplement[];
  referral: Referral;
  next_visit_date: string | null;
  next_visit_offset_days?: number | null;
  uncertain_fields: string[];
  readback_text: string;
  is_update?: boolean;
  target_hint?: string | null;
  corrected_name?: string | null;
}

export interface MissingFieldInfo {
  record_index: number;
  field_name: string;
  question: string;
}

export interface ExtractAPIResponse {
  records: ExtractionRecord[];
  missing: MissingFieldInfo[];
  followup: string | null;
  plausibility_flags?: Record<string, string[]>;
  detected_language?: 'hinglish' | 'benglish' | null;
  field?: string;
  value?: string | number | null;
}

export interface CommandResponse {
  intent: 'yes' | 'no' | 'save' | 'change' | 'cancel' | 'other';
}

export interface HealthStatus {
  status: string;
  llm_configured: boolean;
  tts_configured?: boolean;
  mode: 'live' | 'sample';
  access_code_required?: boolean;
}

export interface SampleFollowupAnswer {
  value?: number | string | null;
  offset_days?: number;
  label: string;
}

export interface Sample {
  id: number;
  utterance: string;
  extraction: {
    language_mix: string | null;
    records: ExtractionRecord[];
  };
  followup_answers?: Record<string, SampleFollowupAnswer>;
  tests: string;
}

export type MicState = 'idle' | 'consent' | 'listening' | 'thinking' | 'speaking' | 'followup' | 'confirm' | 'error';

export type Language = 'hinglish' | 'benglish';

export interface RegisterRow {
  id: string;
  visitDate: string;
  name: string;
  category: string;
  monthAge: string;
  weightKg: number | null;
  heightCm: number | null;
  bpStatus: string;
  symptoms: string;
  supplement: string;
  referral: string;
  nextVisit: string;
  status: string;
  uncertainFields?: string[];
  isNew?: boolean;
}

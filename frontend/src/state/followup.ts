import { ExtractionRecord, Language, RegisterRow, Sample, SampleFollowupAnswer } from '../types';
import ttsPhrases from '../tts_phrases.json';

export const REQUIRED_FIELDS: Record<string, Array<keyof ExtractionRecord>> = {
  pregnant_woman: ['beneficiary_name', 'pregnancy_month', 'weight_kg', 'next_visit_date'],
  lactating_mother: ['beneficiary_name', 'weight_kg'],
  child_under_6: ['beneficiary_name', 'age_months', 'weight_kg'],
  adolescent_girl: ['beneficiary_name', 'weight_kg'],
};

const FOLLOWUP_PHRASE_KEYS = {
  category: 'followup_category',
  beneficiary_name: 'followup_beneficiary_name',
  pregnancy_month: 'followup_pregnancy_month',
  age_months: 'followup_age_months',
  weight_kg: 'followup_weight_kg',
  next_visit_date: 'followup_next_visit_date',
} as const;

export function firstMissingField(rec: ExtractionRecord): string | null {
  if (!rec.category) return 'category';
  const req = REQUIRED_FIELDS[rec.category] || [];
  for (const field of req) {
    const val = rec[field];
    if (val === null || val === undefined || val === '' || rec.uncertain_fields?.includes(field)) {
      return field;
    }
  }
  return null;
}

export function getFollowupQuestion(field: string, language: Language): string {
  const key = FOLLOWUP_PHRASE_KEYS[field as keyof typeof FOLLOWUP_PHRASE_KEYS];
  return key ? ttsPhrases[language][key].display : '';
}

export function getFollowupSpeak(field: string, language: Language): string {
  const key = FOLLOWUP_PHRASE_KEYS[field as keyof typeof FOLLOWUP_PHRASE_KEYS];
  return key ? ttsPhrases[language][key].speak : '';
}

export function addDaysISO(baseDate: Date, offsetDays: number): string {
  const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate() + offsetDays);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Compute sample dates relative to `today` at replay time,
 * rather than using fixed hardcoded dates.
 */
export function resolveSampleDates(sample: Sample, today: Date = new Date()): Sample {
  const records = sample.extraction.records.map((rec) => {
    const nextDate =
      rec.next_visit_offset_days !== null && rec.next_visit_offset_days !== undefined
        ? addDaysISO(today, rec.next_visit_offset_days)
        : rec.next_visit_date;
    return {
      ...rec,
      next_visit_date: nextDate,
      symptoms: rec.symptoms || [],
      supplements: rec.supplements || [],
      uncertain_fields: rec.uncertain_fields || [],
      readback_text: rec.readback_text || '',
    };
  });

  return {
    ...sample,
    extraction: {
      ...sample.extraction,
      records,
    },
  };
}

export function applySampleFollowupAnswer(
  rec: ExtractionRecord,
  field: string,
  answer: SampleFollowupAnswer,
  today: Date = new Date()
): ExtractionRecord {
  const updated: ExtractionRecord = {
    ...rec,
    uncertain_fields: (rec.uncertain_fields || []).filter((f) => f !== field),
  };

  if (field === 'next_visit_date' && answer.offset_days !== undefined) {
    updated.next_visit_date = addDaysISO(today, answer.offset_days);
  } else if (field === 'weight_kg' && typeof answer.value === 'number') {
    updated.weight_kg = answer.value;
  } else if (field === 'pregnancy_month' && typeof answer.value === 'number') {
    updated.pregnancy_month = answer.value;
  } else if (field === 'age_months' && typeof answer.value === 'number') {
    updated.age_months = answer.value;
  } else if (field === 'beneficiary_name' && typeof answer.value === 'string') {
    updated.beneficiary_name = answer.value;
  } else if (field === 'category' && typeof answer.value === 'string') {
    updated.category = answer.value as ExtractionRecord['category'];
  }

  return updated;
}

export function mergeLiveFollowupRecord(
  base: ExtractionRecord,
  answer: ExtractionRecord | undefined,
  askedField: string
): ExtractionRecord {
  if (!answer) return base;
  const updated: ExtractionRecord = {
    ...base,
    uncertain_fields: (base.uncertain_fields || []).filter((f) => f !== askedField),
  };

  if (answer.beneficiary_name) updated.beneficiary_name = answer.beneficiary_name;
  if (answer.category) updated.category = answer.category;
  if (answer.pregnancy_month !== null && answer.pregnancy_month !== undefined) {
    updated.pregnancy_month = answer.pregnancy_month;
  }
  if (answer.age_months !== null && answer.age_months !== undefined) {
    updated.age_months = answer.age_months;
  }
  if (answer.weight_kg !== null && answer.weight_kg !== undefined) {
    updated.weight_kg = answer.weight_kg;
  }
  if (answer.height_cm !== null && answer.height_cm !== undefined) {
    updated.height_cm = answer.height_cm;
  }
  if (answer.next_visit_date) {
    updated.next_visit_date = answer.next_visit_date;
  }

  return updated;
}

/**
 * Merge a single follow-up field value into the pending record,
 * preserving category and all other existing fields.
 */
export function mergeSingleFieldValue(
  base: ExtractionRecord,
  field: string,
  value: string | number | null | undefined
): ExtractionRecord {
  if (value === null || value === undefined || value === '') {
    return base;
  }
  const updated: ExtractionRecord = {
    ...base,
    uncertain_fields: (base.uncertain_fields || []).filter((f) => f !== field),
  };

  if (field === 'weight_kg' && typeof value === 'number') {
    updated.weight_kg = value;
  } else if (field === 'height_cm' && typeof value === 'number') {
    updated.height_cm = value;
  } else if (field === 'pregnancy_month' && typeof value === 'number') {
    updated.pregnancy_month = value;
  } else if (field === 'age_months' && typeof value === 'number') {
    updated.age_months = value;
  } else if (field === 'next_visit_date' && typeof value === 'string') {
    updated.next_visit_date = value;
  } else if (field === 'beneficiary_name' && typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return base;
    updated.beneficiary_name = trimmed;
  } else if (field === 'bp_status' && typeof value === 'string') {
    updated.bp_status = value as ExtractionRecord['bp_status'];
  } else if (field === 'category' && typeof value === 'string') {
    updated.category = value as ExtractionRecord['category'];
  }

  return updated;
}

const CATEGORY_DISPLAY_MAP: Record<string, string> = {
  pregnant_woman: 'Pregnant',
  lactating_mother: 'Lactating',
  child_under_6: 'Child <6',
  adolescent_girl: 'Adolescent',
};

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, (_, i) =>
    Array.from({ length: n + 1 }, (__, j) => (i === 0 ? j : j === 0 ? i : 0))
  );
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

/**
 * Find a row by beneficiary name using case-insensitive exact, substring, then fuzzy match.
 * Returns -1 if no row matches.
 */
export function findRowIndexByName(rows: RegisterRow[], name: string): number {
  const q = name.trim().toLowerCase();
  if (!q || rows.length === 0) return -1;

  // 1. Exact match
  const exactIdx = rows.findIndex((r) => r.name.trim().toLowerCase() === q);
  if (exactIdx !== -1) return exactIdx;

  // 2. Substring match (e.g. "Meena" matches "Meena Kumari")
  const subIdx = rows.findIndex((r) => {
    const rn = r.name.trim().toLowerCase();
    return rn && rn !== '-' && (rn.includes(q) || q.includes(rn));
  });
  if (subIdx !== -1) return subIdx;

  // 3. Fuzzy match (first token or edit distance <= 2 for >= 4-char names)
  const qTokens = q.split(/\s+/).filter(Boolean);
  let bestIdx = -1;
  let bestDist = 3;
  for (let i = 0; i < rows.length; i++) {
    const rn = rows[i].name.trim().toLowerCase();
    if (!rn || rn === '-') continue;
    const rTokens = rn.split(/\s+/).filter(Boolean);
    if (qTokens.some((qt) => qt.length >= 3 && rTokens.includes(qt))) {
      return i;
    }
    if (q.length >= 4 && rn.length >= 4) {
      const dist = levenshtein(q, rn);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
  }
  return bestIdx;
}

/**
 * Merge a previously captured partial update patch with a follow-up clarification response.
 */
export function mergeUpdateRecords(
  base: ExtractionRecord | null,
  incoming: ExtractionRecord
): ExtractionRecord {
  if (!base) return incoming;
  return {
    ...base,
    beneficiary_name: incoming.beneficiary_name?.trim() || base.beneficiary_name,
    corrected_name: incoming.corrected_name?.trim() || base.corrected_name || null,
    category: incoming.category ?? base.category,
    pregnancy_month: incoming.pregnancy_month ?? base.pregnancy_month,
    age_months: incoming.age_months ?? base.age_months,
    weight_kg: incoming.weight_kg ?? base.weight_kg,
    height_cm: incoming.height_cm ?? base.height_cm,
    bp_status: incoming.bp_status ?? base.bp_status,
    symptoms: incoming.symptoms?.length ? incoming.symptoms : base.symptoms,
    supplements: incoming.supplements?.length ? incoming.supplements : base.supplements,
    referral: incoming.referral?.referred ? incoming.referral : base.referral,
    next_visit_date: incoming.next_visit_date ?? base.next_visit_date,
    target_hint: incoming.target_hint ?? base.target_hint,
    is_update: true,
  };
}

/**
 * Find the target row index in `rows` for a spoken update command.
 */
export function findTargetRowIndex(rows: RegisterRow[], rec: ExtractionRecord): number {
  if (rows.length === 0) return -1;

  const nameHint = (rec.beneficiary_name || '').trim();
  const targetHint = (rec.target_hint || '').trim().toLowerCase();

  if (nameHint) {
    return findRowIndexByName(rows, nameHint);
  }

  if (targetHint.includes('review')) {
    const reviewIdx = rows.findIndex((r) => r.status.toLowerCase() === 'review');
    if (reviewIdx !== -1) return reviewIdx;
  }

  if (targetHint.includes('incomplete')) {
    const incIdx = rows.findIndex((r) => r.status.toLowerCase() === 'incomplete');
    if (incIdx !== -1) return incIdx;
  }

  if (targetHint && targetHint !== 'same' && targetHint !== 'same row') {
    const byHintName = findRowIndexByName(rows, targetHint);
    if (byHintName !== -1) return byHintName;
  }

  return 0;
}

/**
 * Apply spoken partial updates (e.g. "update the review row with symptom fever"
 * or "Meenu ka naam Meena kar do") to an existing RegisterRow in-place
 * and recalculate Complete / Incomplete / Review status.
 */
export function applyRecordUpdateToRow(row: RegisterRow, rec: ExtractionRecord): RegisterRow {
  const next: RegisterRow = { ...row, isNew: true };
  const resolved = new Set<string>();

  if (rec.corrected_name && rec.corrected_name.trim()) {
    next.name = rec.corrected_name.trim();
    resolved.add('beneficiary_name');
  }
  if (rec.category && CATEGORY_DISPLAY_MAP[rec.category]) {
    next.category = CATEGORY_DISPLAY_MAP[rec.category];
    resolved.add('category');
  }
  if (rec.weight_kg !== null && rec.weight_kg !== undefined) {
    next.weightKg = rec.weight_kg;
    resolved.add('weight_kg');
  }
  if (rec.height_cm !== null && rec.height_cm !== undefined) {
    next.heightCm = rec.height_cm;
    resolved.add('height_cm');
  }
  if (rec.bp_status) {
    next.bpStatus = rec.bp_status;
    resolved.add('bp_status');
  }
  if (rec.next_visit_date) {
    next.nextVisit = rec.next_visit_date;
    resolved.add('next_visit_date');
  }
  if (rec.pregnancy_month !== null && rec.pregnancy_month !== undefined) {
    next.monthAge = `${rec.pregnancy_month}m (pregnant)`;
    resolved.add('pregnancy_month');
  } else if (rec.age_months !== null && rec.age_months !== undefined) {
    next.monthAge = `${rec.age_months}m`;
    resolved.add('age_months');
  }
  if (rec.symptoms && rec.symptoms.length > 0) {
    const existing = next.symptoms
      ? next.symptoms.split(',').map((s) => s.trim()).filter(Boolean)
      : [];
    const merged = Array.from(new Set([...existing, ...rec.symptoms]));
    next.symptoms = merged.join(', ');
    resolved.add('symptoms');
  }
  if (rec.supplements && rec.supplements.length > 0) {
    const suppStr = rec.supplements
      .map((s) => `${s.type}${s.quantity ? ` x${s.quantity}` : ''}`)
      .join(', ');
    const existing = next.supplement
      ? next.supplement.split(',').map((s) => s.trim()).filter(Boolean)
      : [];
    next.supplement = Array.from(new Set([...existing, suppStr])).join(', ');
    resolved.add('supplements');
  }
  if (rec.referral?.referred) {
    next.referral = rec.referral.to || 'Yes';
    resolved.add('referral');
  }

  // Remove resolved fields from uncertainFields
  const remainingUncertain = (next.uncertainFields || []).filter((f) => !resolved.has(f));
  next.uncertainFields = remainingUncertain;

  // Recalculate status
  const missingRequired =
    !next.name ||
    !next.category ||
    next.weightKg === null ||
    next.weightKg === undefined ||
    (next.category === 'Pregnant' && (!next.monthAge || !next.nextVisit)) ||
    (next.category === 'Child <6' && !next.monthAge);

  const nonGrowthUncertain = remainingUncertain.filter((f) => f !== 'growth_review');
  const implausibleWeight =
    next.weightKg !== null && next.weightKg !== undefined && (next.weightKg < 2 || next.weightKg > 150);

  if (missingRequired || nonGrowthUncertain.length > 0) {
    next.status = 'Incomplete';
  } else if (implausibleWeight || remainingUncertain.includes('growth_review')) {
    next.status = 'Review';
  } else {
    next.status = 'Complete';
  }

  return next;
}

import { ExtractionRecord, Language, Sample, SampleFollowupAnswer } from '../types';

export const REQUIRED_FIELDS: Record<string, Array<keyof ExtractionRecord>> = {
  pregnant_woman: ['beneficiary_name', 'pregnancy_month', 'weight_kg', 'next_visit_date'],
  lactating_mother: ['beneficiary_name', 'weight_kg'],
  child_under_6: ['beneficiary_name', 'age_months', 'weight_kg'],
  adolescent_girl: ['beneficiary_name', 'weight_kg'],
};

export const FOLLOWUP_QUESTIONS: Record<Language, Record<string, string>> = {
  hinglish: {
    category: 'Ye kaun hai: garbhwati, doodh pilane wali maa, ya bachcha?',
    beneficiary_name: 'Naam kya hai?',
    pregnancy_month: 'Kitne mahine ki pregnant hai?',
    age_months: 'Bachche ki umar kitni hai?',
    weight_kg: 'Weight kitna tha?',
    next_visit_date: 'Next visit kab hai?',
  },
  benglish: {
    category: 'Eta ke: pregnant, dudh khaway ma, na baccha?',
    beneficiary_name: 'Naam ki?',
    pregnancy_month: 'Koto mash pregnant?',
    age_months: 'Bachhar boyosh koto?',
    weight_kg: 'Ojon koto chhilo?',
    next_visit_date: 'Porer visit kobe?',
  },
};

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
  return FOLLOWUP_QUESTIONS[language]?.[field] || '';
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

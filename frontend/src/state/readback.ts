import { ExtractionRecord, Language } from '../types';
import ttsPhrases from '../tts_phrases.json';

export type TTSPhraseKey = keyof (typeof ttsPhrases)['hinglish'];

export function getPhraseDisplay(key: TTSPhraseKey, language: Language): string {
  return ttsPhrases[language][key].display;
}

export function getPhraseSpeak(key: TTSPhraseKey, language: Language): string {
  return ttsPhrases[language][key].speak;
}

const CLOSING_REGEX = /[\s,.]*(theek\s+hai|thik\s+ache|theek\s+ache)\??\s*$/i;

/**
 * Ensure Roman display read-back text ends with the language's closing question exactly once:
 * - hinglish -> "Theek hai?"
 * - benglish -> "Thik ache?"
 */
export function formatReadbackText(rawText: string, language: Language): string {
  const closing = getPhraseDisplay('closing_question', language);
  const cleaned = rawText.replace(CLOSING_REGEX, '').trim();
  if (!cleaned) {
    return closing;
  }
  const normalized = cleaned.replace(/[.,;:\s]+$/, '');
  return `${normalized}. ${closing}`;
}

const SUPPLEMENT_DISPLAY: Record<string, string> = {
  ifa: 'IFA',
  calcium: 'calcium',
  take_home_ration: 'take home ration',
  vitamin_a: 'vitamin A',
  other: 'supplement',
};

const SUPPLEMENT_SPEAK: Record<Language, Record<string, string>> = {
  hinglish: {
    ifa: 'आईएफए',
    calcium: 'कैल्शियम',
    take_home_ration: 'टेक होम राशन',
    vitamin_a: 'विटामिन ए',
    other: 'सप्लीमेंट',
  },
  benglish: {
    ifa: 'আইএফএ',
    calcium: 'ক্যালসিয়াম',
    take_home_ration: 'টেক হোম রেশন',
    vitamin_a: 'ভিটামিন এ',
    other: 'সাপ্লিমেন্ট',
  },
};

const BP_SPEAK: Record<Language, Record<string, string>> = {
  hinglish: { normal: 'नॉर्मल', high: 'हाई', low: 'लो' },
  benglish: { normal: 'নর্মাল', high: 'হাই', low: 'লো' },
};

/**
 * Build Roman-script display read-back deterministically from extracted fields.
 */
export function buildReadbackFromRecord(rec: ExtractionRecord, language: Language): string {
  const parts: string[] = [];

  if (rec.beneficiary_name) {
    parts.push(rec.beneficiary_name);
  }

  if (rec.pregnancy_month !== null && rec.pregnancy_month !== undefined) {
    parts.push(
      language === 'benglish'
        ? `${rec.pregnancy_month} mash pregnant`
        : `${rec.pregnancy_month} mahina pregnant`
    );
  } else if (rec.age_months !== null && rec.age_months !== undefined) {
    parts.push(
      language === 'benglish'
        ? `${rec.age_months} mash`
        : `${rec.age_months} mahine`
    );
  } else if (rec.category) {
    const catLabels: Record<Language, Record<string, string>> = {
      hinglish: {
        pregnant_woman: 'garbhwati',
        lactating_mother: 'doodh pilane wali maa',
        child_under_6: 'bachcha',
        adolescent_girl: 'kishori',
      },
      benglish: {
        pregnant_woman: 'pregnant',
        lactating_mother: 'dudh khaway ma',
        child_under_6: 'baccha',
        adolescent_girl: 'kishori',
      },
    };
    parts.push(catLabels[language][rec.category] || rec.category);
  }

  if (rec.weight_kg !== null && rec.weight_kg !== undefined) {
    parts.push(
      language === 'benglish'
        ? `ojon ${rec.weight_kg} kilo`
        : `weight ${rec.weight_kg} kilo`
    );
  }

  if (rec.height_cm !== null && rec.height_cm !== undefined) {
    parts.push(`height ${rec.height_cm} cm`);
  }

  if (rec.bp_status) {
    parts.push(`BP ${rec.bp_status}`);
  }

  if (rec.symptoms && rec.symptoms.length > 0) {
    parts.push(`symptoms: ${rec.symptoms.join(', ')}`);
  }

  if (rec.supplements && rec.supplements.length > 0) {
    const suppStr = rec.supplements
      .map((s) => {
        const label = SUPPLEMENT_DISPLAY[s.type] || s.type;
        return s.quantity !== null && s.quantity !== undefined ? `${label} ${s.quantity}` : label;
      })
      .join(', ');
    parts.push(suppStr);
  }

  if (rec.referral?.referred) {
    parts.push(rec.referral.to ? `${rec.referral.to} refer` : 'refer');
  }

  if (rec.next_visit_date) {
    parts.push(
      language === 'benglish'
        ? `porer visit ${rec.next_visit_date}`
        : `agli visit ${rec.next_visit_date}`
    );
  }

  return formatReadbackText(parts.join(', '), language);
}

/**
 * Build native-script TTS read-back sentence using per-language templates
 * (Devanagari for Hinglish, Bengali script for Benglish).
 * Keeps names and digits as given.
 */
export function buildReadbackSpeakText(rec: ExtractionRecord, language: Language): string {
  const parts: string[] = [];

  if (rec.beneficiary_name) {
    parts.push(rec.beneficiary_name);
  }

  if (rec.pregnancy_month !== null && rec.pregnancy_month !== undefined) {
    parts.push(
      language === 'benglish'
        ? `${rec.pregnancy_month} মাস প্রেগন্যান্ট`
        : `${rec.pregnancy_month} महीना प्रेग्नेंट`
    );
  } else if (rec.age_months !== null && rec.age_months !== undefined) {
    parts.push(
      language === 'benglish'
        ? `${rec.age_months} মাস`
        : `${rec.age_months} महीने`
    );
  } else if (rec.category) {
    const catSpeak: Record<Language, Record<string, string>> = {
      hinglish: {
        pregnant_woman: 'गर्भवती',
        lactating_mother: 'दूध पिलाने वाली माँ',
        child_under_6: 'बच्चा',
        adolescent_girl: 'किशोरी',
      },
      benglish: {
        pregnant_woman: 'গর্ভবতী',
        lactating_mother: 'দুধ খাওয়ানো মা',
        child_under_6: 'বাচ্চা',
        adolescent_girl: 'কিশোরী',
      },
    };
    parts.push(catSpeak[language][rec.category] || rec.category);
  }

  if (rec.weight_kg !== null && rec.weight_kg !== undefined) {
    parts.push(
      language === 'benglish'
        ? `ওজন ${rec.weight_kg} কিলো`
        : `वज़न ${rec.weight_kg} किलो`
    );
  }

  if (rec.height_cm !== null && rec.height_cm !== undefined) {
    parts.push(
      language === 'benglish'
        ? `উচ্চতা ${rec.height_cm} সেন্টিমিটার`
        : `लंबाई ${rec.height_cm} सेंटीमीटर`
    );
  }

  if (rec.bp_status) {
    const bpVal = BP_SPEAK[language][rec.bp_status] || rec.bp_status;
    parts.push(language === 'benglish' ? `বিপি ${bpVal}` : `बीपी ${bpVal}`);
  }

  if (rec.symptoms && rec.symptoms.length > 0) {
    const symStr = rec.symptoms.join(', ');
    parts.push(language === 'benglish' ? `লক্ষণ: ${symStr}` : `लक्षण: ${symStr}`);
  }

  if (rec.supplements && rec.supplements.length > 0) {
    const suppStr = rec.supplements
      .map((s) => {
        const label = SUPPLEMENT_SPEAK[language][s.type] || s.type;
        return s.quantity !== null && s.quantity !== undefined ? `${label} ${s.quantity}` : label;
      })
      .join(', ');
    parts.push(suppStr);
  }

  if (rec.referral?.referred) {
    if (language === 'benglish') {
      parts.push(rec.referral.to ? `${rec.referral.to} রেফার` : 'রেফার');
    } else {
      parts.push(rec.referral.to ? `${rec.referral.to} रेफर` : 'रेफर');
    }
  }

  if (rec.next_visit_date) {
    parts.push(
      language === 'benglish'
        ? `পরের ভিজিট ${rec.next_visit_date}`
        : `अगली विज़िट ${rec.next_visit_date}`
    );
  }

  const closing = getPhraseSpeak('closing_question', language);
  const body = parts.join(', ').trim();
  return body ? `${body}। ${closing}` : closing;
}

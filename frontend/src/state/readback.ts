import { ExtractionRecord, Language } from '../types';
import { LABELS } from './i18n';

const CLOSING_REGEX = /[\s,.]*(theek\s+hai|thik\s+ache|theek\s+ache)\??\s*$/i;

/**
 * Ensure read-back text ends with the language's closing question exactly once:
 * - hinglish -> "Theek hai?"
 * - benglish -> "Thik ache?"
 */
export function formatReadbackText(rawText: string, language: Language): string {
  const closing = LABELS[language].closingQuestion;
  const cleaned = rawText.replace(CLOSING_REGEX, '').trim();
  if (!cleaned) {
    return closing;
  }
  const normalized = cleaned.replace(/[.,;:\s]+$/, '');
  return `${normalized}. ${closing}`;
}

const SUPPLEMENT_LABELS: Record<string, string> = {
  ifa: 'IFA',
  calcium: 'calcium',
  take_home_ration: 'take home ration',
  vitamin_a: 'vitamin A',
  other: 'supplement',
};

/**
 * Build read-back text deterministically in code from extracted fields,
 * ignoring any `readback_text` from sample data or from the model.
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
        const label = SUPPLEMENT_LABELS[s.type] || s.type;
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

const HINGLISH_TO_DEVANAGARI: Array<[RegExp, string]> = [
  [/\btheek hai\??/gi, 'ठीक है?'],
  [/\bmahina\b/gi, 'महीना'],
  [/\bpregnant\b/gi, 'प्रेग्नेंट'],
  [/\bweight\b/gi, 'वज़न'],
  [/\bojon\b/gi, 'वज़न'],
  [/\bkilo\b/gi, 'किलो'],
  [/\bgoli\b/gi, 'गोली'],
  [/\bagli visit\b/gi, 'अगली विज़िट'],
  [/\bporer visit\b/gi, 'अगली विज़िट'],
  [/\bsaat\b/gi, 'सात'],
  [/\bpaanch\b/gi, 'पाँच'],
  [/\baath\b/gi, 'आठ'],
  [/\bnau\b/gi, 'नौ'],
  [/\bteen\b/gi, 'तीन'],
  [/\bkal\b/gi, 'कल'],
  [/\bnormal\b/gi, 'नॉर्मल'],
  [/\bhigh\b/gi, 'हाई'],
  [/\blow\b/gi, 'लो'],
  [/\bsyrup\b/gi, 'सिरप'],
  [/\bdiya\b/gi, 'दिया'],
  [/\bdi\b/gi, 'दी'],
  [/\bmonths\b/gi, 'महीने'],
  [/\bheight\b/gi, 'हाइट'],
  [/\brefer\b/gi, 'रेफर'],
  [/\bhaan\b/gi, 'हाँ'],
  [/\bnahi\b/gi, 'नहीं'],
  [/\bky[aā] badlana hai\??/gi, 'क्या बदलना है?'],
];

const BENGLISH_TO_BENGALI: Array<[RegExp, string]> = [
  [/\bthik ache\??/gi, 'ঠিক আছে?'],
  [/\btheek ache\??/gi, 'ঠিক আছে?'],
  [/\btheek hai\??/gi, 'ঠিক আছে?'],
  [/\bmash\b/gi, 'মাস'],
  [/\bpregnant\b/gi, 'গর্ভবতী'],
  [/\bojon\b/gi, 'ওজন'],
  [/\bweight\b/gi, 'ওজন'],
  [/\bkilo\b/gi, 'কিলো'],
  [/\bjor ache\b/gi, 'জ্বর আছে'],
  [/\bporer visit\b/gi, 'পরের ভিজিট'],
  [/\bchoy\b/gi, 'ছয়'],
  [/\bshat\b/gi, 'সাত'],
  [/\bporshu\b/gi, 'পরশু'],
  [/\bmonths\b/gi, 'মাস'],
  [/\bjanina\b/gi, 'জানিনা'],
  [/\bdi\b/gi, 'দি'],
  [/\bhaan\b/gi, 'হ্যাঁ'],
  [/\bna\b/gi, 'না'],
  [/\bki bodlate hobe\??/gi, 'কী বদলাতে হবে?'],
];

/**
 * Convert Roman-script Hinglish/Benglish text into native script
 * (Devanagari for hi-IN, Bengali script for bn-IN) for clearer TTS pronunciation.
 */
export function toNativeScriptForTTS(romanText: string, language: Language): string {
  const rules = language === 'benglish' ? BENGLISH_TO_BENGALI : HINGLISH_TO_DEVANAGARI;
  let result = romanText;
  for (const [pattern, replacement] of rules) {
    result = result.replace(pattern, replacement);
  }
  return result;
}

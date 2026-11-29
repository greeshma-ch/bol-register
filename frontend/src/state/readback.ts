import { Language } from '../types';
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

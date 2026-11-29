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

// ==================== Pure letter-by-letter phonetic transliteration ====================
// Never translates or substitutes words (e.g. "ojon" is transliterated letter-by-letter
// as ओजोन / ওজোন, NEVER translated to "wajan" / "weight").
// English loanwords and words with unreliable Roman letters (w, q, x, z, v) stay in Roman.

const ENGLISH_WORDS = new Set([
  'weight', 'pregnant', 'normal', 'high', 'low', 'visit', 'symptoms', 'fever',
  'calcium', 'syrup', 'height', 'refer', 'take', 'home', 'ration', 'months',
  'cancel', 'save', 'ifa', 'phc', 'bp', 'cm', 'sample', 'answer', 'record',
  'register', 'offline', 'online', 'mode', 'error', 'network', 'queued',
]);

interface ScriptTable {
  vowels: Record<string, string>;
  matras: Record<string, string>;
  consonants: Record<string, string>;
  virama: string;
}

const DEVANAGARI: ScriptTable = {
  vowels: {
    aa: 'आ', a: 'अ', ee: 'ई', ii: 'ई', i: 'इ', oo: 'ऊ', uu: 'ऊ', u: 'उ',
    e: 'ए', ai: 'ऐ', o: 'ओ', au: 'औ',
  },
  matras: {
    aa: 'ा', a: '', ee: 'ी', ii: 'ी', i: 'ि', oo: 'ू', uu: 'ू', u: 'ु',
    e: 'े', ai: 'ै', o: 'ो', au: 'ौ',
  },
  consonants: {
    chh: 'छ', ch: 'च', kh: 'ख', gh: 'घ', jh: 'झ', th: 'थ', dh: 'ध',
    ph: 'फ', bh: 'भ', sh: 'श',
    k: 'क', g: 'ग', j: 'ज', t: 'त', d: 'द', n: 'न', p: 'प', b: 'ब',
    m: 'म', y: 'य', r: 'र', l: 'ल', s: 'स', h: 'ह',
  },
  virama: '्',
};

const BENGALI: ScriptTable = {
  vowels: {
    aa: 'আ', a: 'অ', ee: 'ঈ', ii: 'ঈ', i: 'ই', oo: 'ঊ', uu: 'ঊ', u: 'উ',
    e: 'এ', ai: 'ঐ', o: 'ও', au: 'ঔ',
  },
  matras: {
    aa: 'া', a: '', ee: 'ী', ii: 'ী', i: 'ি', oo: 'ূ', uu: 'ূ', u: 'ু',
    e: 'ে', ai: 'ৈ', o: 'ো', au: 'ৌ',
  },
  consonants: {
    chh: 'ছ', ch: 'চ', kh: 'খ', gh: 'ঘ', jh: 'ঝ', th: 'থ', dh: 'ধ',
    ph: 'ফ', bh: 'ভ', sh: 'শ',
    k: 'ক', g: 'গ', j: 'জ', t: 'ত', d: 'দ', n: 'ন', p: 'প', b: 'ব',
    m: 'ম', y: 'য', r: 'র', l: 'ল', s: 'স', h: 'হ',
  },
  virama: '্',
};

const DIGRAPH_VOWELS = ['aa', 'ee', 'ii', 'oo', 'uu', 'ai', 'au'];
const SINGLE_VOWELS = ['a', 'e', 'i', 'o', 'u'];
const DIGRAPH_CONSONANTS = ['chh', 'ch', 'kh', 'gh', 'jh', 'th', 'dh', 'ph', 'bh', 'sh'];

function transliterateWord(word: string, table: ScriptTable): string {
  const lower = word.toLowerCase();
  if (!/^[a-z]+$/.test(lower)) return word;
  if (ENGLISH_WORDS.has(lower)) return word;
  // Letters without unambiguous 1-to-1 transliteration stay in Roman
  if (/[cqvwxz]/.test(lower.replace(/chh|ch/g, ''))) return word;

  let out = '';
  let i = 0;
  let prevWasConsonant = false;

  while (i < lower.length) {
    // Check 2-char vowel, then 1-char vowel
    const v2 = DIGRAPH_VOWELS.find((v) => lower.startsWith(v, i));
    const v1 = !v2 ? SINGLE_VOWELS.find((v) => lower[i] === v) : undefined;
    const vMatch = v2 || v1;
    if (vMatch) {
      if (prevWasConsonant) {
        out += table.matras[vMatch];
      } else {
        out += table.vowels[vMatch];
      }
      prevWasConsonant = false;
      i += vMatch.length;
      continue;
    }

    // Check 3/2-char consonant, then 1-char consonant
    const cMulti = DIGRAPH_CONSONANTS.find((c) => lower.startsWith(c, i));
    const cSingle = !cMulti && table.consonants[lower[i]] ? lower[i] : undefined;
    const cMatch = cMulti || cSingle;
    if (cMatch) {
      if (prevWasConsonant) {
        out += table.virama;
      }
      out += table.consonants[cMatch];
      prevWasConsonant = true;
      i += cMatch.length;
      continue;
    }

    // Fallback: return original Roman word untouched if unmappable
    return word;
  }

  return out;
}

/**
 * Transliterate Roman-script words letter-by-letter into Devanagari (hinglish)
 * or Bengali script (benglish) for TTS pronunciation.
 * Never translates or substitutes words; unmappable/English words stay Roman.
 */
export function toNativeScriptForTTS(romanText: string, language: Language): string {
  const table = language === 'benglish' ? BENGALI : DEVANAGARI;
  return romanText
    .split(/(\s+|[.,;:!?()[\]-]+)/)
    .map((token) => (/^[A-Za-z]+$/.test(token) ? transliterateWord(token, table) : token))
    .join('');
}

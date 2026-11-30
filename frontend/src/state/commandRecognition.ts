import { CommandResponse, Language } from '../types';

export type CommandContext = 'consent' | 'confirm';
export type CommandIntent = CommandResponse['intent'];

const CONSENT_YES = [
  'haan ji', 'haan', 'han', 'ha', 'hyaan', 'hya', 'hyan', 'ji', 'yes',
  'theek hai', 'theek', 'thik ache', 'thik', 'haan bole',
  'हाँ', 'हां', 'जी', 'ठीक है', 'ठीक',
  'হ্যাঁ', 'হ্যা', 'হাঁ', 'হান', 'হা', 'ঠিক আছে', 'ঠিক',
];

const CONSENT_NO = [
  'nahin', 'nahi', 'na', 'no', 'mat',
  'नहीं', 'नही', 'ना', 'न',
  'না', 'নাই',
];

const CONFIRM_CHANGE = [
  'nahi badlo', 'badlo', 'badal', 'badlana', 'change', 'bodlan', 'bodlao',
  'बदलो', 'बदलना',
  'বদলান', 'বদলাও', 'পরিবর্তন',
];

const CONFIRM_CANCEL = [
  'cancel', 'batil', 'raddh', 'radd', 'chhodo',
  'कैंसिल', 'रद्द',
  'বাতিল', 'বাদ দাও',
];

const CONFIRM_SAVE = [
  'save karo', 'save korun', 'save', 'haan', 'han', 'ha', 'hyaan', 'hya', 'hyan', 'ji',
  'theek hai', 'theek', 'thik ache', 'thik', 'yes',
  'सेव करो', 'सेव', 'हाँ', 'हां', 'ठीक है', 'ठीक',
  'সেভ করুন', 'সেভ করো', 'সেভ', 'হ্যাঁ', 'হ্যা', 'হাঁ', 'হান', 'হা', 'ঠিক আছে', 'ঠিক',
];

function containsKeyword(normalized: string, keywords: string[]): boolean {
  return keywords.some((kw) => {
    if (normalized === kw) return true;
    // Word-boundary check for ASCII keywords; substring check for Devanagari/Bengali
    if (/^[a-z\s]+$/.test(kw)) {
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`(?:^|\\s)${escaped}(?:$|\\s)`).test(normalized);
    }
    return normalized.includes(kw);
  });
}

function normalizeTranscript(text: string): string {
  return text
    .toLowerCase()
    .replace(/[.,!?।]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Detect whether a SpeechRecognition transcript is an echo of the prompt TTS just spoke.
 * Avoids false-positives on short single/two-word user answers like "हाँ" or "save karo".
 */
export function isEchoTranscript(transcript: string, lastSpokenPrompt: string): boolean {
  const normT = normalizeTranscript(transcript);
  const normP = normalizeTranscript(lastSpokenPrompt);
  if (!normT || !normP) return false;
  if (normT === normP) return true;

  const tWords = normT.split(' ').filter(Boolean);
  const pWords = normP.split(' ').filter(Boolean);
  if (tWords.length >= 3 && (normP.includes(normT) || normT.includes(normP))) {
    return true;
  }
  if (tWords.length >= 4 && pWords.length >= 4) {
    const pSet = new Set(pWords);
    const overlap = tWords.filter((w) => pSet.has(w)).length;
    if (overlap / tWords.length >= 0.75) return true;
  }
  return false;
}

/**
 * Match a spoken transcript locally to a command intent.
 * Covers Roman and native-script (Devanagari / Bengali) variants.
 */
export function matchCommandIntent(transcript: string, context: CommandContext): CommandIntent {
  const normalized = normalizeTranscript(transcript);

  if (!normalized) return 'other';

  if (context === 'consent') {
    if (containsKeyword(normalized, CONSENT_NO)) return 'no';
    if (containsKeyword(normalized, CONSENT_YES)) return 'yes';
    return 'other';
  }

  // confirm context: check change/cancel before save (e.g. "nahi badlo" contains "nahi")
  if (containsKeyword(normalized, CONFIRM_CHANGE)) return 'change';
  if (containsKeyword(normalized, CONFIRM_CANCEL)) return 'cancel';
  if (containsKeyword(normalized, CONFIRM_SAVE)) return 'save';
  return 'other';
}

interface SpeechRecognitionResultItem {
  isFinal?: boolean;
  length: number;
  [index: number]: { transcript: string };
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((event: { results: ArrayLike<SpeechRecognitionResultItem> }) => void) | null;
  onnomatch: (() => void) | null;
  onerror: ((event?: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function isSpeechRecognitionAvailable(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

let activeRecognition: SpeechRecognitionInstance | null = null;
let activeCancelFn: (() => void) | null = null;

/** Immediately abort any active SpeechRecognition session. */
export function abortActiveSpeechRecognition(): void {
  if (activeCancelFn) {
    activeCancelFn();
    activeCancelFn = null;
  }
  if (activeRecognition) {
    try {
      activeRecognition.abort();
    } catch {
      // ignore
    }
    activeRecognition = null;
  }
}

export interface ListenCommandOptions {
  lastSpokenPrompt?: string;
  isBlocked?: () => boolean;
}

/**
 * Listen for a short local command using browser SpeechRecognition (hi-IN / bn-IN).
 * Returns the matched intent, or 'other' if unavailable / unrecognised / timed out.
 */
export function listenForLocalCommand(
  language: Language,
  context: CommandContext,
  timeoutMs: number = 3500,
  options?: ListenCommandOptions
): { promise: Promise<CommandIntent>; cancel: () => void } {
  if (options?.isBlocked?.()) {
    return {
      promise: Promise.resolve('other'),
      cancel: () => {},
    };
  }

  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    return {
      promise: Promise.resolve('other'),
      cancel: () => {},
    };
  }

  abortActiveSpeechRecognition();

  let recognition: SpeechRecognitionInstance | null = null;
  let settled = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let resolveFn: (intent: CommandIntent) => void = () => {};

  const finish = (intent: CommandIntent) => {
    if (settled) return;
    settled = true;
    if (timer) clearTimeout(timer);
    if (activeRecognition === recognition) activeRecognition = null;
    if (activeCancelFn === cancel) activeCancelFn = null;
    try {
      recognition?.stop();
    } catch {
      // ignore
    }
    resolveFn(intent);
  };

  const cancel = () => {
    if (settled) return;
    settled = true;
    if (timer) clearTimeout(timer);
    if (activeRecognition === recognition) activeRecognition = null;
    if (activeCancelFn === cancel) activeCancelFn = null;
    try {
      recognition?.abort();
    } catch {
      // ignore
    }
    resolveFn('other');
  };

  activeCancelFn = cancel;

  const promise = new Promise<CommandIntent>((resolve) => {
    resolveFn = resolve;
    try {
      recognition = new Ctor();
      activeRecognition = recognition;
      recognition.lang = language === 'benglish' ? 'bn-IN' : 'hi-IN';
      recognition.interimResults = true;
      recognition.maxAlternatives = 3;
      recognition.continuous = false;

      recognition.onresult = (event) => {
        if (options?.isBlocked?.()) {
          cancel();
          return;
        }
        const results = event.results;
        if (!results || results.length === 0) return;
        const last = results[results.length - 1];

        for (let i = 0; i < last.length; i++) {
          const transcript = last[i]?.transcript || '';
          if (options?.lastSpokenPrompt && isEchoTranscript(transcript, options.lastSpokenPrompt)) {
            if (import.meta.env.DEV) {
              console.debug('[SpeechRecognition] Discarding TTS echo:', transcript);
            }
            continue;
          }
          const intent = matchCommandIntent(transcript, context);
          if (import.meta.env.DEV) {
            console.debug('[SpeechRecognition]', transcript, '->', intent);
          }
          if (intent !== 'other') {
            finish(intent);
            return;
          }
        }

        // Wait for final result before giving up on interim misses
        if (last.isFinal !== false) {
          finish('other');
        }
      };

      recognition.onnomatch = () => finish('other');
      recognition.onerror = () => finish('other');
      recognition.onend = () => finish('other');

      timer = setTimeout(() => finish('other'), timeoutMs);
      recognition.start();
    } catch {
      finish('other');
    }
  });

  return { promise, cancel };
}

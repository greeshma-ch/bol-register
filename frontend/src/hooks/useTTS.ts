import { Language } from '../types';
import { LABELS } from '../state/i18n';
import { toNativeScriptForTTS } from '../state/readback';

export interface TTSResult {
  usedFallback: boolean;
  spokenText: string;
}

/**
 * Speak text using browser TTS.
 * - Sets utterance.lang to hi-IN or bn-IN.
 * - Uses native script (Devanagari / Bengali) when a matching voice exists.
 * - Falls back to Roman text with a visible note when no matching voice exists.
 * - Logs the exact spoken string in development mode.
 */
export function speak(
  romanText: string,
  language: Language,
  onFallbackNote?: (note: string) => void
): Promise<TTSResult> {
  return new Promise((resolve) => {
    const targetLang = language === 'benglish' ? 'bn-IN' : 'hi-IN';
    const langPrefix = targetLang.split('-')[0];

    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      onFallbackNote?.(LABELS[language].noVoiceNote);
      resolve({ usedFallback: true, spokenText: romanText });
      return;
    }

    const voices = window.speechSynthesis.getVoices();
    const match = voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix));

    const usedFallback = !match;
    const spokenText = match ? toNativeScriptForTTS(romanText, language) : romanText;

    if (usedFallback) {
      onFallbackNote?.(LABELS[language].noVoiceNote);
    } else {
      onFallbackNote?.('');
    }

    const utterance = new SpeechSynthesisUtterance(spokenText);
    utterance.lang = targetLang;
    utterance.rate = 0.9;
    if (match) {
      utterance.voice = match;
    }

    const timeout = setTimeout(() => {
      window.speechSynthesis.cancel();
      resolve({ usedFallback, spokenText });
    }, 10000);

    utterance.onend = () => {
      clearTimeout(timeout);
      resolve({ usedFallback, spokenText });
    };
    utterance.onerror = () => {
      clearTimeout(timeout);
      resolve({ usedFallback, spokenText });
    };

    if (import.meta.env.DEV) {
      console.debug('[TTS]', utterance.lang, spokenText);
    }

    window.speechSynthesis.speak(utterance);
  });
}

/** Cancel any ongoing speech */
export function cancelSpeech(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

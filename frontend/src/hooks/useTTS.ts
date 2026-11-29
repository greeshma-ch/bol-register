import { Language } from '../types';

/** Speak text using browser TTS. Falls back to a resolved promise if no voice available. */
export function speak(text: string, language: Language): Promise<void> {
  return new Promise((resolve) => {
    if (!('speechSynthesis' in window)) {
      resolve();
      return;
    }

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = language === 'benglish' ? 'bn-IN' : 'hi-IN';
    utterance.rate = 0.9;

    // Try to find a matching voice
    const voices = window.speechSynthesis.getVoices();
    const targetLang = utterance.lang;
    const match = voices.find((v) => v.lang.startsWith(targetLang.split('-')[0]));
    if (match) utterance.voice = match;

    utterance.onend = () => resolve();
    utterance.onerror = () => resolve();

    // Timeout fallback (10s max)
    const timeout = setTimeout(() => {
      window.speechSynthesis.cancel();
      resolve();
    }, 10000);

    utterance.onend = () => {
      clearTimeout(timeout);
      resolve();
    };

    window.speechSynthesis.speak(utterance);
  });
}

/** Cancel any ongoing speech */
export function cancelSpeech(): void {
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

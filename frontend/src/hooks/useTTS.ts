import { Language } from '../types';
import { postTTS } from '../api';
import { LABELS } from '../state/i18n';
import { toNativeScriptForTTS } from '../state/readback';

export interface TTSResult {
  usedFallback: boolean;
  spokenText: string;
  source?: 'server' | 'clip' | 'browser';
}

export interface SpeakOptions {
  ttsConfigured?: boolean;
  sampleMode?: boolean;
  clipManifest?: Record<string, string>;
}

let activeAudio: HTMLAudioElement | null = null;

function playAudioUrl(url: string, revokeAfter = false): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof Audio === 'undefined') {
      if (revokeAfter) URL.revokeObjectURL(url);
      resolve(false);
      return;
    }

    const audio = new Audio(url);
    activeAudio = audio;

    const cleanup = (ok: boolean) => {
      if (activeAudio === audio) activeAudio = null;
      if (revokeAfter) URL.revokeObjectURL(url);
      resolve(ok);
    };

    const timeout = setTimeout(() => {
      audio.pause();
      cleanup(true);
    }, 15000);

    audio.onended = () => {
      clearTimeout(timeout);
      cleanup(true);
    };
    audio.onerror = () => {
      clearTimeout(timeout);
      cleanup(false);
    };

    Promise.resolve(audio.play()).catch(() => {
      clearTimeout(timeout);
      cleanup(false);
    });
  });
}

/**
 * Speak text with priority:
 * 1. Server TTS (POST /api/tts) if ttsConfigured
 * 2. Pre-generated clips (/audio/...) in sample mode if present in clipManifest
 * 3. Browser speechSynthesis (native script if voice exists, else Roman with note)
 */
export async function speak(
  romanText: string,
  language: Language,
  onFallbackNote?: (note: string) => void,
  options?: SpeakOptions
): Promise<TTSResult> {
  // 1. Server TTS if configured
  if (options?.ttsConfigured) {
    try {
      const blob = await postTTS(romanText, language);
      const url = URL.createObjectURL(blob);
      const played = await playAudioUrl(url, true);
      if (played) {
        onFallbackNote?.('');
        return { usedFallback: false, spokenText: romanText, source: 'server' };
      }
    } catch {
      // Fall through to clip / browser TTS
    }
  }

  // 2. Pre-generated clips for sample mode
  if (options?.sampleMode && options?.clipManifest) {
    const clipUrl = options.clipManifest[`${language}:${romanText}`];
    if (clipUrl) {
      const played = await playAudioUrl(clipUrl, false);
      if (played) {
        onFallbackNote?.('');
        return { usedFallback: false, spokenText: romanText, source: 'clip' };
      }
    }
  }

  // 3. Browser speechSynthesis
  return new Promise((resolve) => {
    const targetLang = language === 'benglish' ? 'bn-IN' : 'hi-IN';
    const langPrefix = targetLang.split('-')[0];

    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      onFallbackNote?.(LABELS[language].noVoiceNote);
      resolve({ usedFallback: true, spokenText: romanText, source: 'browser' });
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
      resolve({ usedFallback, spokenText, source: 'browser' });
    }, 10000);

    utterance.onend = () => {
      clearTimeout(timeout);
      resolve({ usedFallback, spokenText, source: 'browser' });
    };
    utterance.onerror = () => {
      clearTimeout(timeout);
      resolve({ usedFallback, spokenText, source: 'browser' });
    };

    if (import.meta.env.DEV) {
      console.debug('[TTS]', utterance.lang, spokenText);
    }

    window.speechSynthesis.speak(utterance);
  });
}

/** Cancel any ongoing speech or audio playback */
export function cancelSpeech(): void {
  if (activeAudio) {
    activeAudio.pause();
    activeAudio = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

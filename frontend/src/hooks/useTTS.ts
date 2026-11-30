import { Language } from '../types';
import { postTTS } from '../api';
import { LABELS } from '../state/i18n';

export interface TTSResult {
  usedFallback: boolean;
  spokenText: string;
  source?: 'clip' | 'server' | 'cache' | 'browser';
}

export interface SpeakOptions {
  ttsConfigured?: boolean;
  sampleMode?: boolean;
  clipManifest?: Record<string, string>;
  /** Fixed phrases play clip -> server/browser; kept for backwards compatibility. */
  isFixedPhrase?: boolean;
  onEnded?: () => void;
}

let activeAudio: HTMLAudioElement | null = null;
let speakingActive = false;
let lastSpokenPromptText = '';
const MAX_READBACK_CACHE = 32;
const readbackAudioCache = new Map<string, Blob>();

export function isTTSSpeaking(): boolean {
  return speakingActive;
}

export function getLastSpokenPrompt(): string {
  return lastSpokenPromptText;
}

export function clearFrontendTTSCache(): void {
  readbackAudioCache.clear();
}

function cacheReadbackBlob(key: string, blob: Blob): void {
  if (readbackAudioCache.has(key)) {
    readbackAudioCache.delete(key);
  }
  readbackAudioCache.set(key, blob);
  if (readbackAudioCache.size > MAX_READBACK_CACHE) {
    const oldest = readbackAudioCache.keys().next().value;
    if (oldest !== undefined) readbackAudioCache.delete(oldest);
  }
}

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
 * Speak native-script text with priority:
 * 1. Pre-generated clip (/audio/...) if present in clipManifest
 * 2. Server TTS (POST /api/tts) whenever not in Sample Mode, cached in memory
 * 3. Browser speechSynthesis (hi-IN / bn-IN)
 */
export async function speak(
  speakText: string,
  language: Language,
  onFallbackNote?: (note: string) => void,
  options?: SpeakOptions
): Promise<TTSResult> {
  const cacheKey = `${language}:${speakText}`;
  speakingActive = true;
  lastSpokenPromptText = speakText;

  const finishResult = (res: TTSResult): TTSResult => {
    speakingActive = false;
    options?.onEnded?.();
    return res;
  };

  // 1. Pre-generated clip first
  if (options?.clipManifest) {
    const clipUrl = options.clipManifest[cacheKey];
    if (clipUrl) {
      const played = await playAudioUrl(clipUrl, false);
      if (played) {
        onFallbackNote?.('');
        return finishResult({ usedFallback: false, spokenText: speakText, source: 'clip' });
      }
    }
  }

  // 2. Always attempt Server TTS when not in Sample Mode, cached in memory
  if (!options?.sampleMode) {
    const cachedBlob = readbackAudioCache.get(cacheKey);
    if (cachedBlob) {
      const url = URL.createObjectURL(cachedBlob);
      const played = await playAudioUrl(url, true);
      if (played) {
        onFallbackNote?.('');
        return finishResult({ usedFallback: false, spokenText: speakText, source: 'cache' });
      }
    }

    try {
      const blob = await postTTS(speakText, language);
      cacheReadbackBlob(cacheKey, blob);
      const url = URL.createObjectURL(blob);
      const played = await playAudioUrl(url, true);
      if (played) {
        onFallbackNote?.('');
        return finishResult({ usedFallback: false, spokenText: speakText, source: 'server' });
      }
    } catch (err) {
      console.error('[TTS] /api/tts failed, falling back to browser speech:', err);
    }
  }

  // 3. Browser speechSynthesis
  return new Promise((resolve) => {
    const targetLang = language === 'benglish' ? 'bn-IN' : 'hi-IN';
    const langPrefix = targetLang.split('-')[0];

    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      onFallbackNote?.(LABELS[language].noVoiceNote);
      resolve(finishResult({ usedFallback: true, spokenText: speakText, source: 'browser' }));
      return;
    }

    const voices = window.speechSynthesis.getVoices();
    const match = voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix));
    const usedFallback = !match;

    if (usedFallback) {
      onFallbackNote?.(LABELS[language].noVoiceNote);
    } else {
      onFallbackNote?.('');
    }

    const utterance = new SpeechSynthesisUtterance(speakText);
    utterance.lang = targetLang;
    utterance.rate = 0.9;
    if (match) {
      utterance.voice = match;
    }

    const timeout = setTimeout(() => {
      window.speechSynthesis.cancel();
      resolve(finishResult({ usedFallback, spokenText: speakText, source: 'browser' }));
    }, 10000);

    utterance.onend = () => {
      clearTimeout(timeout);
      resolve(finishResult({ usedFallback, spokenText: speakText, source: 'browser' }));
    };
    utterance.onerror = () => {
      clearTimeout(timeout);
      resolve(finishResult({ usedFallback, spokenText: speakText, source: 'browser' }));
    };

    if (import.meta.env.DEV) {
      console.debug('[TTS]', utterance.lang, speakText);
    }

    window.speechSynthesis.speak(utterance);
  });
}

/** Cancel any ongoing speech or audio playback */
export function cancelSpeech(): void {
  speakingActive = false;
  if (activeAudio) {
    activeAudio.pause();
    activeAudio = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

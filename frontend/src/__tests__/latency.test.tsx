import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, waitFor } from '@testing-library/react';
import { isEchoTranscript, matchCommandIntent } from '../state/commandRecognition';
import App from '../App';

describe('Local command keyword matching', () => {
  it('matches Hinglish and Benglish Roman and native-script consent intents', () => {
    expect(matchCommandIntent('haan', 'consent')).toBe('yes');
    expect(matchCommandIntent('HA', 'consent')).toBe('yes');
    expect(matchCommandIntent('hya', 'consent')).toBe('yes');
    expect(matchCommandIntent('hyaan', 'consent')).toBe('yes');
    expect(matchCommandIntent('ji!', 'consent')).toBe('yes');
    expect(matchCommandIntent('theek', 'consent')).toBe('yes');
    expect(matchCommandIntent('hyan', 'consent')).toBe('yes');
    expect(matchCommandIntent('हाँ', 'consent')).toBe('yes');
    expect(matchCommandIntent('हां', 'consent')).toBe('yes');
    expect(matchCommandIntent('जी', 'consent')).toBe('yes');
    expect(matchCommandIntent('ठीक', 'consent')).toBe('yes');
    expect(matchCommandIntent('হ্যাঁ', 'consent')).toBe('yes');
    expect(matchCommandIntent('হ্যা', 'consent')).toBe('yes');
    expect(matchCommandIntent('হান', 'consent')).toBe('yes');
    expect(matchCommandIntent('হাঁ', 'consent')).toBe('yes');
    expect(matchCommandIntent('হা', 'consent')).toBe('yes');

    expect(matchCommandIntent('Na.', 'consent')).toBe('no');
    expect(matchCommandIntent('NAHI', 'consent')).toBe('no');
    expect(matchCommandIntent('ना', 'consent')).toBe('no');
    expect(matchCommandIntent('नहीं', 'consent')).toBe('no');
    expect(matchCommandIntent('না', 'consent')).toBe('no');
  });

  it('matches Hinglish and Benglish Roman and native-script confirm intents', () => {
    expect(matchCommandIntent('Save karo!', 'confirm')).toBe('save');
    expect(matchCommandIntent('Save korun', 'confirm')).toBe('save');
    expect(matchCommandIntent('theek hai', 'confirm')).toBe('save');
    expect(matchCommandIntent('thik ache', 'confirm')).toBe('save');
    expect(matchCommandIntent('সেভ করুন', 'confirm')).toBe('save');
    expect(matchCommandIntent('সেভ করো', 'confirm')).toBe('save');

    expect(matchCommandIntent('badlo', 'confirm')).toBe('change');
    expect(matchCommandIntent('nahi badlo', 'confirm')).toBe('change');
    expect(matchCommandIntent('bodlan', 'confirm')).toBe('change');
    expect(matchCommandIntent('बदलो', 'confirm')).toBe('change');
    expect(matchCommandIntent('বদলান', 'confirm')).toBe('change');
    expect(matchCommandIntent('পরিবর্তন', 'confirm')).toBe('change');

    expect(matchCommandIntent('Cancel', 'confirm')).toBe('cancel');
    expect(matchCommandIntent('batil', 'confirm')).toBe('cancel');
    expect(matchCommandIntent('বাতিল', 'confirm')).toBe('cancel');
    expect(matchCommandIntent('বাদ দাও', 'confirm')).toBe('cancel');
  });
});

describe('Voice-first 200ms delay, 3.5s fallback buttons, & SpeechRecognition', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    delete (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition;
  });

  it('starts SpeechRecognition 200ms after TTS onended, hides buttons for 3.5s, and accepts interim/final match', async () => {
    type MockSR = { lang: string; interimResults: boolean; onresult: ((e: unknown) => void) | null };
    let srInstance = null as MockSR | null;

    (window as unknown as { SpeechRecognition: unknown }).SpeechRecognition = class {
      lang = '';
      interimResults = false;
      maxAlternatives = 3;
      continuous = false;
      onresult: ((e: unknown) => void) | null = null;
      onnomatch: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        srInstance = this;
      }
      stop() {}
      abort() {}
    };

    let finishSpeech: (() => void) | null = null;
    (globalThis as unknown as { SpeechSynthesisUtterance: unknown }).SpeechSynthesisUtterance = class {
      text: string;
      lang = '';
      rate = 1;
      voice: unknown = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(t: string) {
        this.text = t;
      }
    };
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: {
        getVoices: () => [{ lang: 'hi-IN', name: 'Hindi' }],
        speak: (u: { onend: (() => void) | null }) => {
          finishSpeech = u.onend;
        },
        cancel: vi.fn(),
      },
    });

    const fetchMock = vi.fn((url: RequestInfo | URL) => {
      const u = url.toString();
      if (u.endsWith('/api/health')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({
              status: 'ok',
              llm_configured: true,
              tts_configured: false,
              mode: 'live',
              access_code_required: false,
            }),
        } as Response);
      }
      if (u.endsWith('/api/samples')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve([]),
        } as Response);
      }
      return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) } as Response);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Boliye' })).toBeInTheDocument();
    });

    // Tap mic -> consent prompt starts speaking -> buttons are hidden (voice-first)
    await act(async () => {
      screen.getByRole('button', { name: 'Boliye' }).click();
    });
    expect(screen.queryByRole('button', { name: 'Haan' })).not.toBeInTheDocument();
    expect(srInstance).toBeNull();

    // Prompt finishes speaking -> still 200ms before SpeechRecognition starts
    await act(async () => {
      finishSpeech?.();
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(srInstance).toBeNull();

    // After 200ms delay -> SpeechRecognition starts with hi-IN and interimResults=true
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(srInstance?.lang).toBe('hi-IN');
    expect(srInstance?.interimResults).toBe(true);

    // Interim/final SpeechRecognition result arrives -> accepted locally without calling /api/command
    await act(async () => {
      srInstance?.onresult?.({
        results: [{ isFinal: true, length: 1, 0: { transcript: 'हाँ' } }],
      });
      await vi.advanceTimersByTimeAsync(10);
    });

    expect(screen.getByText(/Dhanyavaad/i)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith('/api/command', expect.anything());
  });

  it('discards SpeechRecognition echo transcripts matching last spoken prompt while keeping short answers', () => {
    const prompt = 'परिवार की सहमति मिली? हाँ या ना बोलिये।';
    expect(isEchoTranscript('परिवार की सहमति मिली हाँ या ना बोलिये', prompt)).toBe(true);
    expect(isEchoTranscript('परिवार की सहमति मिली', prompt)).toBe(true);
    expect(isEchoTranscript('हाँ', prompt)).toBe(false);
    expect(isEchoTranscript('save karo', 'Meena Kumari, 5 महीना प्रेग्नेंट। ठीक है?')).toBe(false);
  });
});

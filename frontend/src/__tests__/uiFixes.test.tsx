import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ttsPhrases from '../tts_phrases.json';
import { LABELS } from '../state/i18n';
import {
  formatReadbackText,
  buildReadbackFromRecord,
  buildReadbackSpeakText,
  getPhraseSpeak,
} from '../state/readback';
import { addDaysISO, resolveSampleDates } from '../state/followup';
import { speak, clearFrontendTTSCache } from '../hooks/useTTS';
import OnScreenButtons from '../components/OnScreenButtons';
import App from '../App';

describe('Label map (Roman script)', () => {
  it('has exact Hinglish and Benglish confirm labels in Roman script', () => {
    expect(LABELS.hinglish.save).toBe('Save karo');
    expect(LABELS.hinglish.change).toBe('Badlo');
    expect(LABELS.hinglish.cancel).toBe('Cancel');

    expect(LABELS.benglish.save).toBe('Save korun');
    expect(LABELS.benglish.change).toBe('Bodlan');
    expect(LABELS.benglish.cancel).toBe('Batil');
  });

  it('renders equal-width wrapping buttons with icons for both languages', () => {
    const onAction = vi.fn();
    const { rerender } = render(
      <OnScreenButtons onAction={onAction} mode="confirm" language="hinglish" />
    );

    const container = screen.getByTestId('action-buttons');
    expect(container.className).toContain('flex');
    expect(container.className).toContain('flex-wrap');

    const saveBtn = screen.getByRole('button', { name: 'Save karo' });
    const changeBtn = screen.getByRole('button', { name: 'Badlo' });
    const cancelBtn = screen.getByRole('button', { name: 'Cancel' });
    expect(saveBtn.className).toContain('flex-1');
    expect(changeBtn.className).toContain('flex-1');
    expect(cancelBtn.className).toContain('flex-1');
    expect(saveBtn.querySelector('svg')).toBeInTheDocument();
    expect(changeBtn.querySelector('svg')).toBeInTheDocument();
    expect(cancelBtn.querySelector('svg')).toBeInTheDocument();

    rerender(<OnScreenButtons onAction={onAction} mode="confirm" language="benglish" />);
    expect(screen.getByRole('button', { name: 'Save korun' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Bodlan' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Batil' })).toBeInTheDocument();
  });
});

describe('tts_phrases.json & native-script templates', () => {
  it('stores display (Roman) and speak (Devanagari / Bengali) for every fixed phrase', () => {
    expect(ttsPhrases.hinglish.closing_question).toEqual({
      display: 'Theek hai?',
      speak: 'ठीक है?',
    });
    expect(ttsPhrases.benglish.closing_question).toEqual({
      display: 'Thik ache?',
      speak: 'ঠিক আছে?',
    });

    for (const [key, entry] of Object.entries(ttsPhrases.hinglish)) {
      expect(entry.display.length, `hinglish.${key}.display`).toBeGreaterThan(0);
      expect(entry.speak.length, `hinglish.${key}.speak`).toBeGreaterThan(0);
      // Devanagari block: \u0900-\u097F
      expect(entry.speak, `hinglish.${key}.speak must be Devanagari`).toMatch(/[\u0900-\u097F]/);
    }

    for (const [key, entry] of Object.entries(ttsPhrases.benglish)) {
      expect(entry.display.length, `benglish.${key}.display`).toBeGreaterThan(0);
      expect(entry.speak.length, `benglish.${key}.speak`).toBeGreaterThan(0);
      // Bengali block: \u0980-\u09FF
      expect(entry.speak, `benglish.${key}.speak must be Bengali`).toMatch(/[\u0980-\u09FF]/);
    }
  });

  it('appends closing question once in Roman display and native speak templates', () => {
    expect(formatReadbackText('Sunita Devi, weight 52 kilo', 'hinglish')).toBe(
      'Sunita Devi, weight 52 kilo. Theek hai?'
    );
    expect(formatReadbackText('Raju, 24 mash, ojon 7.5 kilo. Theek ache?', 'benglish')).toBe(
      'Raju, 24 mash, ojon 7.5 kilo. Thik ache?'
    );
  });

  it('builds native-script read-back keeping names and digits as given', () => {
    const raju = {
      beneficiary_name: 'Raju',
      category: 'child_under_6' as const,
      pregnancy_month: null,
      age_months: 24,
      weight_kg: 7.5,
      height_cm: null,
      bp_status: null,
      symptoms: ['fever'],
      supplements: [],
      referral: { referred: false, to: null },
      next_visit_date: null,
      uncertain_fields: [],
      readback_text: '',
    };

    const bnSpeak = buildReadbackSpeakText(raju, 'benglish');
    expect(bnSpeak).toContain('Raju');
    expect(bnSpeak).toContain('24 মাস');
    expect(bnSpeak).toContain('ওজন 7.5 কিলো');
    expect(bnSpeak.endsWith('ঠিক আছে?')).toBe(true);

    const hiSpeak = buildReadbackSpeakText(raju, 'hinglish');
    expect(hiSpeak).toContain('Raju');
    expect(hiSpeak).toContain('24 महीने');
    expect(hiSpeak).toContain('वज़न 7.5 किलो');
    expect(hiSpeak.endsWith('ठीक है?')).toBe(true);
  });

  it('never sends any fixed phrase to TTS in Roman script', async () => {
    const spokenTexts: string[] = [];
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
        getVoices: () => [
          { lang: 'hi-IN', name: 'Hindi' },
          { lang: 'bn-IN', name: 'Bengali' },
        ],
        speak: (u: { text: string; onend: (() => void) | null }) => {
          spokenTexts.push(u.text);
          u.onend?.();
        },
        cancel: vi.fn(),
      },
    });

    const allRomanDisplays = new Set<string>();
    for (const lang of ['hinglish', 'benglish'] as const) {
      for (const [key, entry] of Object.entries(ttsPhrases[lang])) {
        allRomanDisplays.add(entry.display);
        const phraseSpeak = getPhraseSpeak(key as keyof typeof ttsPhrases.hinglish, lang);
        await speak(phraseSpeak, lang);
      }
    }

    expect(spokenTexts.length).toBe(
      Object.keys(ttsPhrases.hinglish).length + Object.keys(ttsPhrases.benglish).length
    );
    for (const spoken of spokenTexts) {
      expect(allRomanDisplays.has(spoken)).toBe(false);
    }
  });
});

describe('Layout classes & replay flows', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    globalThis.fetch = vi.fn((url: RequestInfo | URL) => {
      const u = url.toString();
      if (u.endsWith('/api/health')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({
              status: 'ok',
              llm_configured: false,
              tts_configured: false,
              mode: 'sample',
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
    }) as unknown as typeof fetch;
  });

  it('reserves bottom padding on main and places bottom-action-dock above the mic', async () => {
    const { container } = render(<App />);
    await waitFor(() => {
      expect(screen.getByText(/Gemini key not set/i)).toBeInTheDocument();
    });

    const mainEl = container.querySelector('main');
    expect(mainEl?.className).toContain('pb-52');

    const dock = screen.getByTestId('bottom-action-dock');
    expect(dock.className).toContain('fixed');
    expect(dock.className).toContain('bottom-28');
    expect(dock.className).toContain('flex-col');

    const langBtn = screen.getByRole('button', { name: /Switch to Benglish/i });
    expect(langBtn).toHaveTextContent('Hinglish');
    fireEvent.click(langBtn);
    expect(screen.getByRole('button', { name: /Switch to Hinglish/i })).toHaveTextContent('Benglish');
  });

  it('replays Benglish sample #3, shows Roman display, and speaks native Bengali script ending with ঠিক আছে?', async () => {
    const sample3 = {
      id: 3,
      utterance: 'Raju, dui bochhor, ojon shat point paanch kilo, jor ache.',
      tests: 'Benglish, decimal point, year-to-month conversion',
      extraction: {
        language_mix: 'benglish',
        records: [
          {
            beneficiary_name: 'Raju',
            category: 'child_under_6',
            pregnancy_month: null,
            age_months: 24,
            weight_kg: 7.5,
            height_cm: null,
            bp_status: null,
            symptoms: ['fever'],
            supplements: [],
            referral: { referred: false, to: null },
            next_visit_date: null,
            uncertain_fields: [],
            readback_text: 'Stale sample text. Theek hai?',
          },
        ],
      },
    };

    const spokenUtterances: Array<{ text: string; lang: string }> = [];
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
        getVoices: () => [{ lang: 'bn-IN', name: 'Bengali' }],
        speak: (u: { text: string; lang: string; onend: (() => void) | null }) => {
          spokenUtterances.push({ text: u.text, lang: u.lang });
          u.onend?.();
        },
        cancel: vi.fn(),
      },
    });

    globalThis.fetch = vi.fn((url: RequestInfo | URL) => {
      const u = url.toString();
      if (u.endsWith('/api/health')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({
              status: 'ok',
              llm_configured: false,
              tts_configured: false,
              mode: 'sample',
              access_code_required: false,
            }),
        } as Response);
      }
      if (u.endsWith('/api/samples')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve([sample3]),
        } as Response);
      }
      return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) } as Response);
    }) as unknown as typeof fetch;

    render(<App />);
    await waitFor(() => {
      expect(screen.getByText(/Gemini key not set/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Sample chunen' }));
    fireEvent.click(await screen.findByText(/Raju, dui bochhor/i));

    await waitFor(() => {
      expect(spokenUtterances.length).toBeGreaterThan(0);
    });

    const finalSpoken = spokenUtterances[spokenUtterances.length - 1];
    expect(finalSpoken.lang).toBe('bn-IN');
    expect(finalSpoken.text).toContain('Raju');
    expect(finalSpoken.text).toContain('24 মাস');
    expect(finalSpoken.text).toContain('ওজন 7.5 কিলো');
    expect(finalSpoken.text.endsWith('ঠিক আছে?')).toBe(true);
    expect(finalSpoken.text).not.toContain('Theek hai?');

    expect(screen.getByTestId('readback-card')).toHaveTextContent(
      'Raju, 24 mash, ojon 7.5 kilo, symptoms: fever. Thik ache?'
    );
    expect(screen.getByRole('button', { name: 'Save korun' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm korun' })).toBeInTheDocument();
  });

  it('replays Meena Kumari sample #2: asks weight then next visit in Devanagari, then reads back', async () => {
    const sample2 = {
      id: 2,
      utterance: 'Meena Kumari, paanch mahina pregnant, iron goli de di.',
      tests: 'Two-question follow-up: weight then next visit',
      extraction: {
        language_mix: 'hinglish',
        records: [
          {
            beneficiary_name: 'Meena Kumari',
            category: 'pregnant_woman' as const,
            pregnancy_month: 5,
            age_months: null,
            weight_kg: null,
            height_cm: null,
            bp_status: null,
            symptoms: [],
            supplements: [{ type: 'ifa' as const, quantity: null }],
            referral: { referred: false, to: null },
            next_visit_date: null,
            uncertain_fields: [],
            readback_text: '',
          },
        ],
      },
      followup_answers: {
        weight_kg: { value: 64.0, label: '64 kilo' },
        next_visit_date: { offset_days: 7, label: '7 din baad' },
      },
    };

    const spokenUtterances: Array<{ text: string; lang: string }> = [];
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
        speak: (u: { text: string; lang: string; onend: (() => void) | null }) => {
          spokenUtterances.push({ text: u.text, lang: u.lang });
          u.onend?.();
        },
        cancel: vi.fn(),
      },
    });

    globalThis.fetch = vi.fn((url: RequestInfo | URL) => {
      const u = url.toString();
      if (u.endsWith('/api/health')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({
              status: 'ok',
              llm_configured: false,
              tts_configured: false,
              mode: 'sample',
              access_code_required: false,
            }),
        } as Response);
      }
      if (u.endsWith('/api/samples')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve([sample2]),
        } as Response);
      }
      return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) } as Response);
    }) as unknown as typeof fetch;

    const expectedNextVisit = addDaysISO(new Date(), 7);

    render(<App />);
    await waitFor(() => {
      expect(screen.getByText(/Gemini key not set/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Sample chunen' }));
    fireEvent.click(await screen.findByText(/Meena Kumari/i));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Save karo' })).toBeInTheDocument();
    });

    expect(spokenUtterances.map((s) => s.text)).toEqual([
      ttsPhrases.hinglish.followup_weight_kg.speak,
      ttsPhrases.hinglish.followup_next_visit_date.speak,
      `Meena Kumari, 5 महीना प्रेग्नेंट, वज़न 64 किलो, आईएफए, अगली विज़िट ${expectedNextVisit}। ठीक है?`,
    ]);
    expect(screen.getByTestId('readback-card')).toHaveTextContent(
      `Meena Kumari, 5 mahina pregnant, weight 64 kilo, IFA, agli visit ${expectedNextVisit}. Theek hai?`
    );
  });

  it('computes sample dates relative to today and uses Roman-script i18n labels in ManualEntryModal', async () => {
    const base = new Date(2026, 10, 29);
    const resolved = resolveSampleDates(
      {
        id: 4,
        utterance: 'test',
        tests: 'relative',
        extraction: {
          language_mix: 'benglish',
          records: [
            {
              beneficiary_name: 'Rina Das',
              category: 'pregnant_woman',
              pregnancy_month: 6,
              age_months: null,
              weight_kg: 55,
              height_cm: null,
              bp_status: null,
              symptoms: [],
              supplements: [],
              referral: { referred: false, to: null },
              next_visit_date: null,
              next_visit_offset_days: 2,
              uncertain_fields: [],
              readback_text: '',
            },
          ],
        },
      },
      base
    );
    expect(resolved.extraction.records[0].next_visit_date).toBe('2026-12-01');

    render(<App />);
    await waitFor(() => {
      expect(screen.getByText(/Gemini key not set/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Type' }));
    expect(screen.getByText(LABELS.hinglish.manualModalTitle)).toBeInTheDocument();
  });
});

describe('TTS priority (clip -> server -> browser)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    clearFrontendTTSCache();
  });

  it('plays pre-generated clip FIRST even when ttsConfigured is true', async () => {
    const playedUrls: string[] = [];
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    (globalThis as unknown as { Audio: unknown }).Audio = class {
      src: string;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(url: string) {
        this.src = url;
        playedUrls.push(url);
      }
      play() {
        setTimeout(() => this.onended?.(), 0);
        return Promise.resolve();
      }
      pause() {}
    };

    const speakStr = ttsPhrases.hinglish.followup_weight_kg.speak;
    const res = await speak(speakStr, 'hinglish', undefined, {
      ttsConfigured: true,
      sampleMode: false,
      clipManifest: { [`hinglish:${speakStr}`]: '/audio/hinglish_weight.mp3' },
    });
    expect(res.source).toBe('clip');
    expect(playedUrls).toEqual(['/audio/hinglish_weight.mp3']);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uses server POST /api/tts second when no clip matches and ttsConfigured is true', async () => {
    const fetchMock = vi.fn(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        blob: () => Promise.resolve(new Blob(['mp3'], { type: 'audio/mpeg' })),
      } as Response)
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    URL.createObjectURL = vi.fn(() => 'blob:mock-tts');
    URL.revokeObjectURL = vi.fn();

    (globalThis as unknown as { Audio: unknown }).Audio = class {
      src: string;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(url: string) {
        this.src = url;
      }
      play() {
        setTimeout(() => this.onended?.(), 0);
        return Promise.resolve();
      }
      pause() {}
    };

    const speakStr = ttsPhrases.hinglish.followup_weight_kg.speak;
    const res1 = await speak(speakStr, 'hinglish', undefined, {
      ttsConfigured: true,
      isFixedPhrase: false,
      clipManifest: {},
    });
    expect(res1.source).toBe('server');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/tts',
      expect.objectContaining({ method: 'POST' })
    );

    // Second identical dynamic read-back uses frontend cache
    const res2 = await speak(speakStr, 'hinglish', undefined, {
      ttsConfigured: true,
      isFixedPhrase: false,
      clipManifest: {},
    });
    expect(res2.source).toBe('cache');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('always attempts POST /api/tts when not in Sample Mode, and skips it in Sample Mode', async () => {
    const fetchMock = vi.fn(() => Promise.reject(new Error('TTS unavailable')));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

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
        speak: (u: { onend: (() => void) | null }) => u.onend?.(),
        cancel: vi.fn(),
      },
    });

    const speakStr = ttsPhrases.hinglish.consent.speak;
    const sampleRes = await speak(speakStr, 'hinglish', undefined, {
      ttsConfigured: false,
      sampleMode: true,
      isFixedPhrase: true,
      clipManifest: {},
    });
    expect(sampleRes.source).toBe('browser');
    expect(fetchMock).not.toHaveBeenCalled();

    const liveRes = await speak(speakStr, 'hinglish', undefined, {
      ttsConfigured: false,
      sampleMode: false,
      isFixedPhrase: true,
      clipManifest: {},
    });
    expect(liveRes.source).toBe('browser');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/tts',
      expect.objectContaining({ method: 'POST' })
    );
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { LABELS } from '../state/i18n';
import { formatReadbackText, buildReadbackFromRecord, toNativeScriptForTTS } from '../state/readback';
import { addDaysISO, resolveSampleDates } from '../state/followup';
import { speak } from '../hooks/useTTS';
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

describe('Single closing question & TTS script', () => {
  it('appends Theek hai? for Hinglish exactly once', () => {
    const out1 = formatReadbackText('Sunita Devi, weight 52 kilo', 'hinglish');
    expect(out1).toBe('Sunita Devi, weight 52 kilo. Theek hai?');

    const out2 = formatReadbackText('Sunita Devi, weight 52 kilo. Theek hai?', 'hinglish');
    expect(out2).toBe('Sunita Devi, weight 52 kilo. Theek hai?');
    expect(out2.match(/Theek hai\?/gi)?.length).toBe(1);
  });

  it('appends Thik ache? for Benglish exactly once', () => {
    const out1 = formatReadbackText('Raju, 24 months, ojon 7.5 kilo.', 'benglish');
    expect(out1).toBe('Raju, 24 months, ojon 7.5 kilo. Thik ache?');

    const out2 = formatReadbackText('Rina Das, weight 55 kilo. Theek ache?', 'benglish');
    expect(out2).toBe('Rina Das, weight 55 kilo. Thik ache?');
    expect(out2.match(/Thik ache\?/gi)?.length).toBe(1);
  });

  it('transliterates letter-by-letter and preserves "ojon" (never "wajan") in both modes', () => {
    const hi = toNativeScriptForTTS('Raju, ojon shat kilo. Theek hai?', 'hinglish');
    expect(hi).toContain('ओजोन');
    expect(hi).not.toContain('वज़न');
    expect(hi).not.toContain('वजन');
    expect(hi).toContain('थीक है?');

    const bn = toNativeScriptForTTS('Raju, ojon shat kilo. Thik ache?', 'benglish');
    expect(bn).toContain('ওজোন');
    expect(bn).not.toContain('वज़न');
    expect(bn).toContain('থিক অচে?');
  });

  it('preserves "ojon" when speaking in both hi-IN and bn-IN with matching voices', async () => {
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
        getVoices: () => [
          { lang: 'hi-IN', name: 'Hindi' },
          { lang: 'bn-IN', name: 'Bengali' },
        ],
        speak: (u: { text: string; lang: string; onend: (() => void) | null }) => {
          spokenUtterances.push({ text: u.text, lang: u.lang });
          u.onend?.();
        },
        cancel: vi.fn(),
      },
    });

    await speak('ojon 7.5 kilo. Theek hai?', 'hinglish');
    await speak('ojon 7.5 kilo. Thik ache?', 'benglish');

    expect(spokenUtterances[0].lang).toBe('hi-IN');
    expect(spokenUtterances[0].text).toContain('ओजोन');
    expect(spokenUtterances[0].text).not.toContain('वज़न');

    expect(spokenUtterances[1].lang).toBe('bn-IN');
    expect(spokenUtterances[1].text).toContain('ওজোন');
  });

  it('falls back to Roman text with a visible note when no matching voice exists', async () => {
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
        getVoices: () => [],
        speak: (u: { text: string; lang: string; onend: (() => void) | null }) => {
          spokenUtterances.push({ text: u.text, lang: u.lang });
          u.onend?.();
        },
        cancel: vi.fn(),
      },
    });

    const onFallback = vi.fn();
    const res = await speak('Sunita Devi, weight 52 kilo. Theek hai?', 'hinglish', onFallback);
    expect(res.usedFallback).toBe(true);
    expect(res.spokenText).toBe('Sunita Devi, weight 52 kilo. Theek hai?');
    expect(spokenUtterances[0].lang).toBe('hi-IN');
    expect(onFallback).toHaveBeenCalledWith(LABELS.hinglish.noVoiceNote);
  });
});

describe('Layout classes & non-overlapping bottom dock', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    globalThis.fetch = vi.fn((url: RequestInfo | URL) => {
      const u = url.toString();
      if (u.endsWith('/api/health')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve({ status: 'ok', llm_configured: false, mode: 'sample', access_code_required: false }),
        } as Response);
      }
      if (u.endsWith('/api/samples')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve([]),
        } as Response);
      }
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) } as Response);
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

    // Switch language button uses Roman script labels
    const langBtn = screen.getByRole('button', { name: /Switch to Benglish/i });
    expect(langBtn).toHaveTextContent('Hinglish');
    fireEvent.click(langBtn);
    expect(screen.getByRole('button', { name: /Switch to Hinglish/i })).toHaveTextContent('Benglish');
  });

  it('builds read-back from fields ignoring readback_text and ends with Thik ache? for Benglish', () => {
    const rec = {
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
      readback_text: 'IGNORED MODEL TEXT Theek hai?',
    };
    const bn = buildReadbackFromRecord(rec, 'benglish');
    expect(bn).toBe('Raju, 24 mash, ojon 7.5 kilo, symptoms: fever. Thik ache?');
    expect(bn).not.toContain('Theek hai?');
    expect(bn).not.toContain('IGNORED');

    const hi = buildReadbackFromRecord(rec, 'hinglish');
    expect(hi).toBe('Raju, 24 mahine, weight 7.5 kilo, symptoms: fever. Theek hai?');
  });

  it('replays Benglish sample #3, switches to Benglish, and speaks final string ending with Thik ache?', async () => {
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
        getVoices: () => [],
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
          json: () => Promise.resolve({ status: 'ok', llm_configured: false, mode: 'sample', access_code_required: false }),
        } as Response);
      }
      if (u.endsWith('/api/samples')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve([sample3]),
        } as Response);
      }
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) } as Response);
    }) as unknown as typeof fetch;

    render(<App />);
    await waitFor(() => {
      expect(screen.getByText(/Gemini key not set/i)).toBeInTheDocument();
    });

    // Open sample menu and pick sample #3
    fireEvent.click(screen.getByRole('button', { name: 'Sample chunen' }));
    const sampleBtn = await screen.findByText(/Raju, dui bochhor/i);
    fireEvent.click(sampleBtn);

    await waitFor(() => {
      expect(spokenUtterances.length).toBeGreaterThan(0);
    });

    const finalSpoken = spokenUtterances[spokenUtterances.length - 1];
    expect(finalSpoken.lang).toBe('bn-IN');
    expect(finalSpoken.text).toBe('Raju, 24 mash, ojon 7.5 kilo, symptoms: fever. Thik ache?');
    expect(finalSpoken.text).not.toContain('Theek hai?');

    // Confirm card and Benglish button labels rendered
    expect(screen.getByTestId('readback-card')).toHaveTextContent(
      'Raju, 24 mash, ojon 7.5 kilo, symptoms: fever. Thik ache?'
    );
    expect(screen.getByRole('button', { name: 'Save korun' })).toBeInTheDocument();
    // Mic caption must not repeat read-back text
    expect(screen.getByRole('button', { name: 'Confirm korun' })).toBeInTheDocument();
  });

  it('replays Meena Kumari sample #2: asks weight then next visit date, merges scripted answers, then reads back', async () => {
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
        getVoices: () => [],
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
          json: () => Promise.resolve({ status: 'ok', llm_configured: false, mode: 'sample', access_code_required: false }),
        } as Response);
      }
      if (u.endsWith('/api/samples')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve([sample2]),
        } as Response);
      }
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) } as Response);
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

    // Spoken sequence: 1) Weight question, 2) Next visit question, 3) Final read-back
    expect(spokenUtterances.map((s) => s.text)).toEqual([
      'Weight kitna tha?',
      'Next visit kab hai?',
      `Meena Kumari, 5 mahina pregnant, weight 64 kilo, IFA, agli visit ${expectedNextVisit}. Theek hai?`,
    ]);
    expect(screen.getByTestId('readback-card')).toHaveTextContent(
      `Meena Kumari, 5 mahina pregnant, weight 64 kilo, IFA, agli visit ${expectedNextVisit}. Theek hai?`
    );
  });

  it('computes sample dates relative to today and uses Roman-script i18n labels in ManualEntryModal', async () => {
    const base = new Date(2026, 10, 29); // 2026-11-29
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

describe('TTS priority (server -> clip -> browser)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('prefers server POST /api/tts when ttsConfigured is true', async () => {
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

    const res = await speak('Weight kitna tha?', 'hinglish', undefined, {
      ttsConfigured: true,
      sampleMode: false,
    });
    expect(res.source).toBe('server');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/tts',
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('uses pre-generated clip in sample mode when ttsConfigured is false', async () => {
    const playedUrls: string[] = [];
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

    const res = await speak('Weight kitna tha?', 'hinglish', undefined, {
      ttsConfigured: false,
      sampleMode: true,
      clipManifest: { 'hinglish:Weight kitna tha?': '/audio/hinglish_abc.mp3' },
    });
    expect(res.source).toBe('clip');
    expect(playedUrls).toEqual(['/audio/hinglish_abc.mp3']);
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import {
  firstMissingField,
  mergeSingleFieldValue,
  applyRecordUpdateToRow,
  findTargetRowIndex,
} from '../state/followup';
import { ExtractionRecord, RegisterRow } from '../types';
import App from '../App';

describe('Follow-up single-field merge helpers', () => {
  it('merges weight_kg and next_visit_date without altering category or creating a second record', () => {
    const pending: ExtractionRecord = {
      beneficiary_name: 'Meena Kumari',
      category: 'pregnant_woman',
      pregnancy_month: 5,
      age_months: null,
      weight_kg: null,
      height_cm: null,
      bp_status: null,
      symptoms: [],
      supplements: [{ type: 'ifa', quantity: null }],
      referral: { referred: false, to: null },
      next_visit_date: null,
      uncertain_fields: [],
      readback_text: '',
    };

    expect(firstMissingField(pending)).toBe('weight_kg');
    const afterWeight = mergeSingleFieldValue(pending, 'weight_kg', 64);
    expect(afterWeight.category).toBe('pregnant_woman');
    expect(afterWeight.weight_kg).toBe(64);
    // Must ask for next_visit_date, NEVER category
    expect(firstMissingField(afterWeight)).toBe('next_visit_date');

    const afterDate = mergeSingleFieldValue(afterWeight, 'next_visit_date', '2026-12-07');
    expect(afterDate.next_visit_date).toBe('2026-12-07');
    expect(firstMissingField(afterDate)).toBeNull();
  });

  it('updates an existing RegisterRow in-place for spoken edits without a name/category', () => {
    const existing: RegisterRow = {
      id: 'row-1',
      visitDate: '2026-11-30',
      name: 'Meena Kumari',
      category: 'Pregnant',
      monthAge: '5m (pregnant)',
      weightKg: null,
      heightCm: null,
      bpStatus: '',
      symptoms: '',
      supplement: 'ifa',
      referral: '',
      nextVisit: '2026-12-07',
      status: 'complete',
    };

    const patch: ExtractionRecord = {
      beneficiary_name: null,
      category: null,
      pregnancy_month: null,
      age_months: null,
      weight_kg: 55,
      height_cm: null,
      bp_status: null,
      symptoms: [],
      supplements: [],
      referral: { referred: false, to: null },
      next_visit_date: null,
      uncertain_fields: [],
      readback_text: '',
    };

    const updated = applyRecordUpdateToRow(existing, patch);
    expect(updated.id).toBe('row-1');
    expect(updated.name).toBe('Meena Kumari');
    expect(updated.weightKg).toBe(55);
    expect(updated.status).toBe('Complete');
  });

  it('targets Review row by hint, adds symptom fever, and recalculates Complete status', () => {
    const rows: RegisterRow[] = [
      {
        id: 'row-2',
        visitDate: '2026-11-30',
        name: 'Sunita Devi',
        category: 'Pregnant',
        monthAge: '7m (pregnant)',
        weightKg: 52,
        heightCm: null,
        bpStatus: 'normal',
        symptoms: '',
        supplement: 'ifa',
        referral: '',
        nextVisit: '2026-12-10',
        status: 'Complete',
      },
      {
        id: 'row-1',
        visitDate: '2026-11-30',
        name: 'Raju',
        category: 'Child <6',
        monthAge: '24m',
        weightKg: 10.5,
        heightCm: null,
        bpStatus: '',
        symptoms: '',
        supplement: '',
        referral: '',
        nextVisit: '',
        status: 'Review',
        uncertainFields: ['weight_kg'],
      },
    ];

    const patch: ExtractionRecord = {
      beneficiary_name: null,
      category: null,
      pregnancy_month: null,
      age_months: null,
      weight_kg: 11,
      height_cm: null,
      bp_status: null,
      symptoms: ['fever'],
      supplements: [],
      referral: { referred: false, to: null },
      next_visit_date: null,
      uncertain_fields: [],
      readback_text: '',
      is_update: true,
      target_hint: 'review',
    };

    const idx = findTargetRowIndex(rows, patch);
    expect(idx).toBe(1);
    const updated = applyRecordUpdateToRow(rows[idx], patch);
    expect(updated.symptoms).toBe('fever');
    expect(updated.weightKg).toBe(11);
    expect(updated.uncertainFields).toEqual([]);
    expect(updated.status).toBe('Complete');
  });

  it('fills missing beneficiary_name in mergeSingleFieldValue and clears uncertain_fields', () => {
    const pending: ExtractionRecord = {
      beneficiary_name: null,
      category: 'pregnant_woman',
      pregnancy_month: 6,
      age_months: null,
      weight_kg: 58,
      height_cm: null,
      bp_status: null,
      symptoms: [],
      supplements: [],
      referral: { referred: false, to: null },
      next_visit_date: '2026-12-15',
      uncertain_fields: ['beneficiary_name'],
      readback_text: '',
    };

    expect(firstMissingField(pending)).toBe('beneficiary_name');
    const filled = mergeSingleFieldValue(pending, 'beneficiary_name', '  Sunita Devi  ');
    expect(filled.beneficiary_name).toBe('Sunita Devi');
    expect(filled.uncertain_fields).toEqual([]);
    expect(firstMissingField(filled)).toBeNull();
  });

  it('updates row name only when corrected_name is provided, never from beneficiary_name', () => {
    const existing: RegisterRow = {
      id: 'row-1',
      visitDate: '2026-11-30',
      name: 'Meenu',
      category: 'Pregnant',
      monthAge: '5m (pregnant)',
      weightKg: 54,
      heightCm: null,
      bpStatus: 'normal',
      symptoms: '',
      supplement: 'ifa',
      referral: '',
      nextVisit: '2026-12-07',
      status: 'Complete',
    };

    const fieldPatch: ExtractionRecord = {
      beneficiary_name: 'Meena',
      category: null,
      pregnancy_month: null,
      age_months: null,
      weight_kg: 55,
      height_cm: null,
      bp_status: null,
      symptoms: [],
      supplements: [],
      referral: { referred: false, to: null },
      next_visit_date: null,
      uncertain_fields: [],
      readback_text: '',
      is_update: true,
    };
    const afterField = applyRecordUpdateToRow(existing, fieldPatch);
    expect(afterField.name).toBe('Meenu');
    expect(afterField.weightKg).toBe(55);

    const renamePatch: ExtractionRecord = {
      ...fieldPatch,
      weight_kg: null,
      corrected_name: 'Meena Kumari',
    };
    const afterRename = applyRecordUpdateToRow(afterField, renamePatch);
    expect(afterRename.name).toBe('Meena Kumari');
    expect(afterRename.status).toBe('Complete');
  });
});

describe('Follow-up answer never creates a second row in App', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.restoreAllMocks();
  });

  it('updates the single pending record with expected_field and saves exactly 1 row', async () => {
    // Mock speechSynthesis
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
          setTimeout(() => u.onend?.(), 0);
        },
        cancel: vi.fn(),
      },
    });

    // Mock MediaRecorder + getUserMedia so upload/recording works cleanly
    let recorderOnStop: (() => void) | null = null;
    let recorderOnData: ((e: { data: Blob }) => void) | null = null;
    (globalThis as unknown as { MediaRecorder: unknown }).MediaRecorder = class {
      state = 'inactive';
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      static isTypeSupported() {
        return true;
      }
      start() {
        this.state = 'recording';
        recorderOnData = this.ondataavailable;
        recorderOnStop = this.onstop;
      }
      stop() {
        this.state = 'inactive';
        recorderOnData?.({ data: new Blob(['RIFF'], { type: 'audio/wav' }) });
        recorderOnStop?.();
      }
    };
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue({
          getTracks: () => [{ stop: vi.fn() }],
        }),
      },
    });
    (globalThis as unknown as { AudioContext: unknown }).AudioContext = class {
      createMediaStreamSource() {
        return { connect: vi.fn() };
      }
      createAnalyser() {
        return { fftSize: 2048, getFloatTimeDomainData: vi.fn() };
      }
      close() {
        return Promise.resolve();
      }
    };

    const extractCalls: Array<{ expected_field: string | null; beneficiary_name: string | null }> = [];
    let extractStep = 0;

    globalThis.fetch = vi.fn((url: RequestInfo | URL, init?: RequestInit) => {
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
      if (u.endsWith('/api/extract')) {
        const fd = init?.body as FormData;
        extractCalls.push({
          expected_field: (fd?.get('expected_field') as string) || null,
          beneficiary_name: (fd?.get('beneficiary_name') as string) || null,
        });
        extractStep += 1;
        if (extractStep === 1) {
          // Initial note: Meena Kumari missing weight_kg and next_visit_date
          return Promise.resolve({
            ok: true,
            status: 200,
            json: () =>
              Promise.resolve({
                records: [
                  {
                    beneficiary_name: 'Meena Kumari',
                    category: 'pregnant_woman',
                    pregnancy_month: 5,
                    age_months: null,
                    weight_kg: null,
                    height_cm: null,
                    bp_status: null,
                    symptoms: [],
                    supplements: [{ type: 'ifa', quantity: null }],
                    referral: { referred: false, to: null },
                    next_visit_date: null,
                    uncertain_fields: [],
                    readback_text: '',
                  },
                ],
                missing: [{ record_index: 0, field_name: 'weight_kg', question: 'Weight kitna tha?' }],
                followup: 'Weight kitna tha?',
              }),
          } as Response);
        }
        if (extractStep === 2) {
          // Follow-up 1: weight_kg
          return Promise.resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve({ field: 'weight_kg', value: 64 }),
          } as Response);
        }
        // Follow-up 2: next_visit_date
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve({ field: 'next_visit_date', value: '2026-12-07' }),
        } as Response);
      }
      return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) } as Response);
    }) as unknown as typeof fetch;

    const { container } = render(<App />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Boliye' })).toBeInTheDocument();
    });

    // Give consent via on-screen Haan button (appears after 3.5s delay)
    fireEvent.click(screen.getByRole('button', { name: 'Boliye' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3600);
    });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Haan' })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Haan' }));

    // Upload initial visit note
    const uploadBtn = screen.getByRole('button', { name: 'Upload' });
    fireEvent.click(uploadBtn);
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const wavFile = new File(['RIFF'], 'visit.wav', { type: 'audio/wav' });
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [wavFile] } });
    });

    // Should ask for weight_kg and open mic
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Sun raha...' })).toBeInTheDocument();
    });

    // Stop mic to send follow-up 1 (weight_kg)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sun raha...' }));
    });

    // Should now ask for next_visit_date and open mic
    await waitFor(() => {
      expect(extractStep).toBe(2);
      expect(screen.getByRole('button', { name: 'Sun raha...' })).toBeInTheDocument();
    });

    // Stop mic to send follow-up 2 (next_visit_date)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sun raha...' }));
    });

    // Now read-back finishes and Save karo appears after 3.5s delay
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3600);
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Save karo' })).toBeInTheDocument();
    });

    vi.useRealTimers();
    fireEvent.click(screen.getByRole('button', { name: 'Save karo' }));

    // Verify expected_field was sent for both follow-ups
    expect(extractCalls[1]).toEqual({ expected_field: 'weight_kg', beneficiary_name: 'Meena Kumari' });
    expect(extractCalls[2]).toEqual({ expected_field: 'next_visit_date', beneficiary_name: 'Meena Kumari' });

    // Verify ONLY ONE row was added to the table (never a second row!)
    const bodyRows = container.querySelectorAll('tbody tr');
    expect(bodyRows.length).toBe(1);
    expect(bodyRows[0]).toHaveTextContent('Meena Kumari');
    expect(bodyRows[0]).toHaveTextContent('64');
    expect(bodyRows[0]).toHaveTextContent('2026-12-07');
  });

  it('auto-switches language to benglish when /api/extract returns detected_language: benglish', async () => {
    const spokenLangs: string[] = [];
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
        speak: (u: { lang: string; onend: (() => void) | null }) => {
          spokenLangs.push(u.lang);
          setTimeout(() => u.onend?.(), 0);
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
              llm_configured: true,
              tts_configured: false,
              mode: 'live',
              access_code_required: false,
            }),
        } as Response);
      }
      if (u.endsWith('/api/samples')) {
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve([]) } as Response);
      }
      if (u.endsWith('/api/extract')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({
              detected_language: 'benglish',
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
                  readback_text: '',
                },
              ],
              missing: [],
              followup: null,
            }),
        } as Response);
      }
      return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) } as Response);
    }) as unknown as typeof fetch;

    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Boliye' })).toBeInTheDocument();
    });

    // Starts in Hinglish; upload Benglish audio
    const uploadBtn = screen.getByRole('button', { name: 'Upload' });
    fireEvent.click(uploadBtn);
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const wavFile = new File(['RIFF'], 'raju.wav', { type: 'audio/wav' });
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [wavFile] } });
    });

    await waitFor(() => {
      expect(screen.getByTestId('readback-card')).toHaveTextContent('Thik ache?');
    });
    expect(spokenLangs[spokenLangs.length - 1]).toBe('bn-IN');
    expect(screen.getByRole('button', { name: /Switch to Hinglish/i })).toHaveTextContent('Benglish');
  });

  it('asks for beneficiary name when is_update omits it, then updates the named row in-place', async () => {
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
        getVoices: () => [{ lang: 'hi-IN', name: 'Hindi' }],
        speak: (u: { text: string; onend: (() => void) | null }) => {
          spokenTexts.push(u.text);
          setTimeout(() => u.onend?.(), 0);
        },
        cancel: vi.fn(),
      },
    });

    (globalThis as unknown as { MediaRecorder: unknown }).MediaRecorder = class {
      state = 'inactive';
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      static isTypeSupported() {
        return true;
      }
      start() {
        this.state = 'recording';
      }
      stop() {
        this.state = 'inactive';
        this.ondataavailable?.({ data: new Blob(['RIFF'], { type: 'audio/wav' }) });
        this.onstop?.();
      }
    };
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue({
          getTracks: () => [{ stop: vi.fn() }],
        }),
      },
    });
    (globalThis as unknown as { AudioContext: unknown }).AudioContext = class {
      createMediaStreamSource() {
        return { connect: vi.fn() };
      }
      createAnalyser() {
        return { fftSize: 2048, getFloatTimeDomainData: vi.fn() };
      }
      close() {
        return Promise.resolve();
      }
    };

    let extractStep = 0;
    globalThis.fetch = vi.fn((url: RequestInfo | URL) => {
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
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve([]) } as Response);
      }
      if (u.endsWith('/api/extract')) {
        extractStep += 1;
        if (extractStep === 1) {
          // Initial complete record: Meenu
          return Promise.resolve({
            ok: true,
            status: 200,
            json: () =>
              Promise.resolve({
                detected_language: 'hinglish',
                records: [
                  {
                    beneficiary_name: 'Meenu',
                    category: 'pregnant_woman',
                    pregnancy_month: 5,
                    age_months: null,
                    weight_kg: 52,
                    height_cm: null,
                    bp_status: null,
                    symptoms: [],
                    supplements: [],
                    referral: { referred: false, to: null },
                    next_visit_date: '2026-12-10',
                    uncertain_fields: [],
                    readback_text: '',
                  },
                ],
                missing: [],
                followup: null,
              }),
          } as Response);
        }
        if (extractStep === 2) {
          // Update without beneficiary_name
          return Promise.resolve({
            ok: true,
            status: 200,
            json: () =>
              Promise.resolve({
                detected_language: 'hinglish',
                records: [
                  {
                    beneficiary_name: null,
                    category: null,
                    pregnancy_month: null,
                    age_months: null,
                    weight_kg: 55,
                    height_cm: null,
                    bp_status: null,
                    symptoms: [],
                    supplements: [],
                    referral: { referred: false, to: null },
                    next_visit_date: null,
                    uncertain_fields: [],
                    readback_text: '',
                    is_update: true,
                  },
                ],
                missing: [],
                followup: null,
              }),
          } as Response);
        }
        // Clarification response with target name + corrected_name
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({
              detected_language: 'hinglish',
              records: [
                {
                  beneficiary_name: 'Meenu',
                  corrected_name: 'Meena',
                  category: null,
                  pregnancy_month: null,
                  age_months: null,
                  weight_kg: null,
                  height_cm: null,
                  bp_status: null,
                  symptoms: [],
                  supplements: [],
                  referral: { referred: false, to: null },
                  next_visit_date: null,
                  uncertain_fields: [],
                  readback_text: '',
                  is_update: true,
                },
              ],
              missing: [],
              followup: null,
            }),
        } as Response);
      }
      return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) } as Response);
    }) as unknown as typeof fetch;

    const { container } = render(<App />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Boliye' })).toBeInTheDocument();
    });

    // Save initial row via Upload + Save karo
    const uploadBtn = screen.getByRole('button', { name: 'Upload' });
    fireEvent.click(uploadBtn);
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [new File(['RIFF'], 'm1.wav', { type: 'audio/wav' })] } });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3600);
    });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save karo' })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Save karo' }));

    // Upload unnamed update -> triggers clarification prompt
    fireEvent.click(uploadBtn);
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [new File(['RIFF'], 'm2.wav', { type: 'audio/wav' })] } });
    });

    await waitFor(() => {
      expect(spokenTexts).toContain('Kis beneficiary ki row update karni hai aur kya badalna hai?');
    });

    // Advance 250ms buffer so mic opens for clarification
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Sun raha...' })).toBeInTheDocument();
    });

    // Stop mic to send clarification response ("Meenu ka naam Meena")
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sun raha...' }));
    });

    await waitFor(() => {
      const bodyRows = container.querySelectorAll('tbody tr');
      expect(bodyRows.length).toBe(1);
      expect(bodyRows[0]).toHaveTextContent('Meena');
      expect(bodyRows[0]).toHaveTextContent('55');
    });
  });

  it('transitions to confirm state with read-back and Save/Badlo/Cancel after follow-up without auto-saving', async () => {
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
        getVoices: () => [{ lang: 'hi-IN', name: 'Hindi' }],
        speak: (u: { text: string; onend: (() => void) | null }) => {
          spokenTexts.push(u.text);
          setTimeout(() => u.onend?.(), 0);
        },
        cancel: vi.fn(),
      },
    });

    (globalThis as unknown as { MediaRecorder: unknown }).MediaRecorder = class {
      state = 'inactive';
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      static isTypeSupported() {
        return true;
      }
      start() {
        this.state = 'recording';
      }
      stop() {
        this.state = 'inactive';
        this.ondataavailable?.({ data: new Blob(['RIFF'], { type: 'audio/wav' }) });
        this.onstop?.();
      }
    };
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue({
          getTracks: () => [{ stop: vi.fn() }],
        }),
      },
    });
    (globalThis as unknown as { AudioContext: unknown }).AudioContext = class {
      createMediaStreamSource() {
        return { connect: vi.fn() };
      }
      createAnalyser() {
        return { fftSize: 2048, getFloatTimeDomainData: vi.fn() };
      }
      close() {
        return Promise.resolve();
      }
    };

    let extractStep = 0;
    globalThis.fetch = vi.fn((url: RequestInfo | URL) => {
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
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve([]) } as Response);
      }
      if (u.endsWith('/api/extract')) {
        extractStep += 1;
        if (extractStep === 1) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: () =>
              Promise.resolve({
                detected_language: 'hinglish',
                records: [
                  {
                    beneficiary_name: 'Sita',
                    category: 'pregnant_woman',
                    pregnancy_month: 4,
                    age_months: null,
                    weight_kg: null,
                    height_cm: null,
                    bp_status: null,
                    symptoms: [],
                    supplements: [],
                    referral: { referred: false, to: null },
                    next_visit_date: '2026-12-20',
                    uncertain_fields: [],
                    readback_text: '',
                  },
                ],
                missing: [{ record_index: 0, field_name: 'weight_kg', question: 'Weight kitna tha?' }],
                followup: 'Weight kitna tha?',
              }),
          } as Response);
        }
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve({ field: 'weight_kg', value: 58 }),
        } as Response);
      }
      return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) } as Response);
    }) as unknown as typeof fetch;

    const { container } = render(<App />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Boliye' })).toBeInTheDocument();
    });

    // Upload new visit missing weight_kg
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [new File(['RIFF'], 'sita.wav', { type: 'audio/wav' })] } });
    });

    // Wait for 250ms buffer so mic opens for follow-up
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Sun raha...' })).toBeInTheDocument();
    });

    // Answer follow-up -> must NOT auto-save; must enter confirm state with readback + buttons
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sun raha...' }));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3600);
    });

    // Before Save karo, Sita must NOT be in the register table (only empty-state placeholder row)
    expect(container.querySelector('tbody')).not.toHaveTextContent('Sita');
    expect(screen.getByTestId('readback-card')).toHaveTextContent('Sita');
    expect(screen.getByTestId('readback-card')).toHaveTextContent('58 kilo');
    expect(screen.getByRole('button', { name: 'Save karo' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Badlo' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();

    // Only finalize + speak saved phrase after clicking Save karo
    vi.useRealTimers();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save karo' }));
    });
    expect(container.querySelectorAll('tbody tr').length).toBe(1);
    expect(container.querySelectorAll('tbody tr')[0]).toHaveTextContent('Sita');
    expect(spokenTexts[spokenTexts.length - 1]).toBe('एंट्री सेव हो गई!');
  });
});

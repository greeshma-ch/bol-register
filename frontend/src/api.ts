const API_BASE = '/api';

let accessCode = '';

export class APIError extends Error {
  status: number;
  isNetworkError: boolean;

  constructor(status: number, detail: string, isNetworkError = false) {
    super(detail);
    this.name = 'APIError';
    this.status = status;
    this.isNetworkError = isNetworkError;
  }
}

export function setAccessCode(code: string) {
  accessCode = code;
}

export function getAccessCode(): string {
  return accessCode;
}

function authHeaders(extra: Record<string, string> = {}): Record<string, string> {
  if (accessCode) {
    return { ...extra, 'X-Access-Code': accessCode };
  }
  return extra;
}

async function safeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch {
    throw new APIError(0, 'Network error', true);
  }
}

export async function fetchHealth() {
  const res = await safeFetch(`${API_BASE}/health`);
  if (!res.ok) throw new APIError(res.status, 'Health check failed');
  return res.json();
}

export async function fetchSamples() {
  const res = await safeFetch(`${API_BASE}/samples`, { headers: authHeaders() });
  if (res.status === 403) throw new Error('ACCESS_CODE_REQUIRED');
  if (!res.ok) throw new APIError(res.status, 'Failed to fetch samples');
  return res.json();
}

export async function postExtract(
  audio: Blob,
  language: string,
  today: string,
  options?: { expectedField?: string; beneficiaryName?: string }
) {
  const form = new FormData();
  form.append('audio', audio, 'audio.wav');
  form.append('language', language);
  form.append('today', today);
  if (options?.expectedField) {
    form.append('expected_field', options.expectedField);
  }
  if (options?.beneficiaryName) {
    form.append('beneficiary_name', options.beneficiaryName);
  }

  const res = await safeFetch(`${API_BASE}/extract`, {
    method: 'POST',
    headers: authHeaders(),
    body: form,
  });
  if (res.status === 403) throw new Error('ACCESS_CODE_REQUIRED');
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: 'Unknown error' }));
    throw new APIError(res.status, err.detail || `HTTP ${res.status}`);
  }
  return res.json();
}

export async function postCommand(audio: Blob, language: string, context: string) {
  const form = new FormData();
  form.append('audio', audio, 'audio.wav');
  form.append('language', language);
  form.append('context', context);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await safeFetch(`${API_BASE}/command`, {
      method: 'POST',
      headers: authHeaders(),
      body: form,
      signal: controller.signal,
    });
    if (res.status === 403) throw new Error('ACCESS_CODE_REQUIRED');
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'Unknown error' }));
      throw new APIError(res.status, err.detail || `HTTP ${res.status}`);
    }
    return res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function postExport(rows: Record<string, unknown>[]) {
  const res = await safeFetch(`${API_BASE}/export`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ rows }),
  });
  if (res.status === 403) throw new Error('ACCESS_CODE_REQUIRED');
  if (!res.ok) throw new APIError(res.status, 'Export failed');
  return res.blob();
}

export async function postTTS(text: string, language: string): Promise<Blob> {
  const res = await safeFetch(`${API_BASE}/tts`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ text: text.slice(0, 300), language }),
  });
  if (res.status === 403) throw new Error('ACCESS_CODE_REQUIRED');
  if (!res.ok) throw new APIError(res.status, `TTS failed: HTTP ${res.status}`);
  return res.blob();
}

const API_BASE = '/api';

let accessCode = '';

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

export async function fetchHealth() {
  const res = await fetch(`${API_BASE}/health`);
  if (!res.ok) throw new Error('Health check failed');
  return res.json();
}

export async function fetchSamples() {
  const res = await fetch(`${API_BASE}/samples`, { headers: authHeaders() });
  if (res.status === 403) throw new Error('ACCESS_CODE_REQUIRED');
  if (!res.ok) throw new Error('Failed to fetch samples');
  return res.json();
}

export async function postExtract(audio: Blob, language: string, today: string) {
  const form = new FormData();
  form.append('audio', audio, 'audio.wav');
  form.append('language', language);
  form.append('today', today);

  const res = await fetch(`${API_BASE}/extract`, {
    method: 'POST',
    headers: authHeaders(),
    body: form,
  });
  if (res.status === 403) throw new Error('ACCESS_CODE_REQUIRED');
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: 'Unknown error' }));
    throw new Error(err.detail || `HTTP ${res.status}`);
  }
  return res.json();
}

export async function postCommand(audio: Blob, language: string, context: string) {
  const form = new FormData();
  form.append('audio', audio, 'audio.wav');
  form.append('language', language);
  form.append('context', context);

  const res = await fetch(`${API_BASE}/command`, {
    method: 'POST',
    headers: authHeaders(),
    body: form,
  });
  if (res.status === 403) throw new Error('ACCESS_CODE_REQUIRED');
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: 'Unknown error' }));
    throw new Error(err.detail || `HTTP ${res.status}`);
  }
  return res.json();
}

export async function postExport(rows: Record<string, unknown>[]) {
  const res = await fetch(`${API_BASE}/export`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ rows }),
  });
  if (res.status === 403) throw new Error('ACCESS_CODE_REQUIRED');
  if (!res.ok) throw new Error('Export failed');
  return res.blob();
}

export async function postTTS(text: string, language: string): Promise<Blob> {
  const res = await fetch(`${API_BASE}/tts`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ text: text.slice(0, 300), language }),
  });
  if (res.status === 403) throw new Error('ACCESS_CODE_REQUIRED');
  if (!res.ok) throw new Error(`TTS failed: HTTP ${res.status}`);
  return res.blob();
}

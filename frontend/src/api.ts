const API_BASE = '/api';

export async function fetchHealth() {
  const res = await fetch(`${API_BASE}/health`);
  if (!res.ok) throw new Error('Health check failed');
  return res.json();
}

export async function fetchSamples() {
  const res = await fetch(`${API_BASE}/samples`);
  if (!res.ok) throw new Error('Failed to fetch samples');
  return res.json();
}

export async function postExtract(audio: Blob, language: string, today: string) {
  const form = new FormData();
  form.append('audio', audio, 'audio.wav');
  form.append('language', language);
  form.append('today', today);

  const res = await fetch(`${API_BASE}/extract`, { method: 'POST', body: form });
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

  const res = await fetch(`${API_BASE}/command`, { method: 'POST', body: form });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: 'Unknown error' }));
    throw new Error(err.detail || `HTTP ${res.status}`);
  }
  return res.json();
}

export async function postExport(rows: Record<string, unknown>[]) {
  const res = await fetch(`${API_BASE}/export`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rows }),
  });
  if (!res.ok) throw new Error('Export failed');
  return res.blob();
}

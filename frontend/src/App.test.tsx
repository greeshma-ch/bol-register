import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import App from './App';

describe('App', () => {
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

  it('renders main screen, no-key banner, language toggle, and offline toggle', async () => {
    render(<App />);
    await waitFor(() => {
      expect(screen.getByText(/Gemini key not set/i)).toBeInTheDocument();
    });

    // Offline toggle switches state
    const offlineBtn = screen.getByRole('button', { name: /Online/i });
    fireEvent.click(offlineBtn);
    expect(screen.getByRole('button', { name: /Offline/i })).toBeInTheDocument();

    // Language toggle switches Hinglish -> Benglish
    const langBtn = screen.getByRole('button', { name: /Switch to Benglish/i });
    fireEvent.click(langBtn);
    expect(screen.getByRole('button', { name: /Switch to Hinglish/i })).toBeInTheDocument();
  });
});

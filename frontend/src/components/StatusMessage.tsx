import { Language } from '../types';

interface Props {
  message: string;
  language: Language;
  fallbackNote?: string;
}

export default function StatusMessage({ message, fallbackNote }: Props) {
  if (!message && !fallbackNote) return null;

  return (
    <div
      data-testid="readback-card"
      className="w-full bg-white border border-indigo-200 rounded-lg shadow-lg px-4 py-3 text-center pointer-events-auto"
    >
      {message && <p className="text-sm text-gray-800">{message}</p>}
      {fallbackNote && (
        <p className="text-xs text-amber-700 mt-1">{fallbackNote}</p>
      )}
    </div>
  );
}

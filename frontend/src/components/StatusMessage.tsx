import { Language } from '../types';
import { LABELS } from '../state/i18n';

interface Props {
  message: string;
  language: Language;
  fallbackNote?: string;
  sampleAnswer?: string;
}

export default function StatusMessage({ message, language, fallbackNote, sampleAnswer }: Props) {
  if (!message && !fallbackNote && !sampleAnswer) return null;
  const t = LABELS[language];

  return (
    <div
      data-testid="readback-card"
      className="w-full bg-white border border-indigo-200 rounded-lg shadow-lg px-4 py-3 text-center pointer-events-auto space-y-1.5"
    >
      {message && <p className="text-sm text-gray-800">{message}</p>}
      {sampleAnswer && (
        <div
          data-testid="sample-answer-bubble"
          className="inline-block bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs font-medium px-3 py-1 rounded-full"
        >
          {t.sampleAnswerPrefix}: {sampleAnswer}
        </div>
      )}
      {fallbackNote && (
        <p className="text-xs text-amber-700">{fallbackNote}</p>
      )}
    </div>
  );
}

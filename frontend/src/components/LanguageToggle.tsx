import { LABELS } from '../state/i18n';

interface Props {
  language: 'hinglish' | 'benglish';
  onToggle: () => void;
}

export default function LanguageToggle({ language, onToggle }: Props) {
  return (
    <button
      onClick={onToggle}
      className="text-sm px-3 py-1 rounded-full border border-indigo-300 text-indigo-600 hover:bg-indigo-50 transition-colors"
      aria-label={`Switch to ${language === 'hinglish' ? 'Benglish' : 'Hinglish'}`}
    >
      {LABELS[language].languageName}
    </button>
  );
}

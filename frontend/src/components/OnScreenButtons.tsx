import { Language } from '../types';
import { LABELS } from '../state/i18n';

interface Props {
  onAction: (action: 'yes' | 'no' | 'save' | 'change' | 'cancel') => void;
  mode: 'consent' | 'confirm' | 'hidden';
  language: Language;
}

function CheckIcon() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path
        fillRule="evenodd"
        d="M16.704 5.29a1 1 0 010 1.42l-7.5 7.5a1 1 0 01-1.414 0l-3.5-3.5a1 1 0 111.414-1.42L8.5 12.086l6.79-6.796a1 1 0 011.414 0z"
        clipRule="evenodd"
      />
    </svg>
  );
}

function PencilIcon() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path d="M13.586 3.586a2 2 0 112.828 2.828l-.793.793-2.828-2.828.793-.793zM11.379 5.793L3 14.172V17h2.828l8.38-8.379-2.83-2.828z" />
    </svg>
  );
}

function CrossIcon() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path
        fillRule="evenodd"
        d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z"
        clipRule="evenodd"
      />
    </svg>
  );
}

export default function OnScreenButtons({ onAction, mode, language }: Props) {
  if (mode === 'hidden') return null;

  const t = LABELS[language];

  if (mode === 'consent') {
    return (
      <div
        data-testid="action-buttons"
        className="w-full flex flex-wrap gap-2 pointer-events-auto"
      >
        <button
          type="button"
          onClick={() => onAction('yes')}
          className="flex-1 min-w-[110px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full bg-green-600 text-white text-sm font-medium shadow hover:bg-green-700"
        >
          <CheckIcon />
          <span>{t.yes}</span>
        </button>
        <button
          type="button"
          onClick={() => onAction('no')}
          className="flex-1 min-w-[110px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full bg-red-500 text-white text-sm font-medium shadow hover:bg-red-600"
        >
          <CrossIcon />
          <span>{t.no}</span>
        </button>
      </div>
    );
  }

  return (
    <div
      data-testid="action-buttons"
      className="w-full flex flex-wrap gap-2 pointer-events-auto"
    >
      <button
        type="button"
        onClick={() => onAction('save')}
        className="flex-1 min-w-[96px] inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-full bg-green-600 text-white text-sm font-medium shadow hover:bg-green-700"
      >
        <CheckIcon />
        <span>{t.save}</span>
      </button>
      <button
        type="button"
        onClick={() => onAction('change')}
        className="flex-1 min-w-[96px] inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-full bg-amber-500 text-white text-sm font-medium shadow hover:bg-amber-600"
      >
        <PencilIcon />
        <span>{t.change}</span>
      </button>
      <button
        type="button"
        onClick={() => onAction('cancel')}
        className="flex-1 min-w-[96px] inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-full bg-gray-500 text-white text-sm font-medium shadow hover:bg-gray-600"
      >
        <CrossIcon />
        <span>{t.cancel}</span>
      </button>
    </div>
  );
}

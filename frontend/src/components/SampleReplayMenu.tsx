import { Language, Sample } from '../types';
import { LABELS } from '../state/i18n';

interface Props {
  samples: Sample[];
  language: Language;
  onSelect: (sample: Sample) => void;
  onClose: () => void;
}

export default function SampleReplayMenu({ samples, language, onSelect, onClose }: Props) {
  const t = LABELS[language];

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-end sm:items-center justify-center p-4">
      <div className="bg-white rounded-xl shadow-2xl max-w-md w-full max-h-[70vh] overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b">
          <h2 className="font-bold text-gray-800">{t.sampleReplayTitle}</h2>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 text-xl"
            aria-label={t.cancel}
          >
            ✕
          </button>
        </div>
        <p className="px-4 py-2 text-xs text-amber-600">{t.sampleReplaySubtitle}</p>
        <div className="overflow-y-auto max-h-[50vh]">
          {samples.map((s) => (
            <button
              key={s.id}
              onClick={() => onSelect(s)}
              className="w-full text-left px-4 py-3 border-b hover:bg-indigo-50 transition-colors"
            >
              <div className="flex items-start gap-2">
                <span className="text-xs bg-indigo-100 text-indigo-700 rounded-full px-2 py-0.5 font-medium mt-0.5">
                  #{s.id}
                </span>
                <div>
                  <p className="text-sm text-gray-800 italic">"{s.utterance}"</p>
                  <p className="text-xs text-gray-500 mt-1">Tests: {s.tests}</p>
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

import { MicState } from '../types';

interface Props {
  state: MicState;
  onClick: () => void;
  label: string;
  sampleMode?: boolean;
}

export default function MicButton({ state, onClick, label, sampleMode }: Props) {
  const stateStyles: Record<MicState, string> = {
    idle: 'bg-indigo-600 hover:bg-indigo-700',
    consent: 'bg-indigo-600 hover:bg-indigo-700',
    listening: 'bg-red-500 hover:bg-red-600 animate-pulse ring-4 ring-red-300',
    thinking: 'bg-yellow-500 cursor-wait',
    speaking: 'bg-purple-500 animate-bounce',
    followup: 'bg-indigo-600 hover:bg-indigo-700',
    confirm: 'bg-indigo-600 hover:bg-indigo-700',
    error: 'bg-amber-500 hover:bg-amber-600',
  };

  const icons: Record<MicState, string> = {
    idle: '🎙️',
    consent: '🎙️',
    listening: '🔴',
    thinking: '⏳',
    speaking: '🔊',
    followup: '🎙️',
    confirm: '🎙️',
    error: '⚠️',
  };

  const disabled = state === 'thinking' || state === 'speaking';

  return (
    <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50">
      <button
        onClick={onClick}
        disabled={disabled}
        className={`w-16 h-16 rounded-full text-white shadow-lg flex items-center justify-center transition-all text-2xl ${stateStyles[state]} ${disabled ? 'opacity-75 cursor-not-allowed' : ''}`}
        aria-label={label}
      >
        {icons[state]}
      </button>
      <p className="text-center text-xs text-gray-500 mt-1 max-w-[120px]">
        {label}
      </p>
    </div>
  );
}

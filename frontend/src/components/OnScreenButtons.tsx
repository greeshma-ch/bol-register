interface Props {
  onAction: (action: 'yes' | 'no' | 'save' | 'change' | 'cancel') => void;
  mode: 'consent' | 'confirm' | 'hidden';
  language: 'hinglish' | 'benglish';
}

export default function OnScreenButtons({ onAction, mode, language }: Props) {
  if (mode === 'hidden') return null;

  const consentLabels = {
    hinglish: { yes: 'हाँ / Yes', no: 'ना / No' },
    benglish: { yes: 'হ্যাঁ / Yes', no: 'না / No' },
  };

  const confirmLabels = {
    hinglish: { save: 'Save करो', change: 'बदलो', cancel: 'Cancel' },
    benglish: { save: 'Save করুন', change: 'বদলান', cancel: 'Cancel' },
  };

  if (mode === 'consent') {
    return (
      <div className="fixed bottom-24 left-1/2 -translate-x-1/2 flex gap-3 z-40">
        <button
          onClick={() => onAction('yes')}
          className="px-5 py-2 rounded-full bg-green-600 text-white font-medium shadow hover:bg-green-700"
        >
          {consentLabels[language].yes}
        </button>
        <button
          onClick={() => onAction('no')}
          className="px-5 py-2 rounded-full bg-red-500 text-white font-medium shadow hover:bg-red-600"
        >
          {consentLabels[language].no}
        </button>
      </div>
    );
  }

  return (
    <div className="fixed bottom-24 left-1/2 -translate-x-1/2 flex gap-3 z-40">
      <button
        onClick={() => onAction('save')}
        className="px-4 py-2 rounded-full bg-green-600 text-white font-medium shadow hover:bg-green-700"
      >
        {confirmLabels[language].save}
      </button>
      <button
        onClick={() => onAction('change')}
        className="px-4 py-2 rounded-full bg-amber-500 text-white font-medium shadow hover:bg-amber-600"
      >
        {confirmLabels[language].change}
      </button>
      <button
        onClick={() => onAction('cancel')}
        className="px-4 py-2 rounded-full bg-gray-500 text-white font-medium shadow hover:bg-gray-600"
      >
        {confirmLabels[language].cancel}
      </button>
    </div>
  );
}

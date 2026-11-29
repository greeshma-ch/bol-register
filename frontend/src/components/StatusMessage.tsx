interface Props {
  message: string;
  language: 'hinglish' | 'benglish';
}

export default function StatusMessage({ message, language }: Props) {
  if (!message) return null;

  return (
    <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-30 max-w-sm w-full px-4">
      <div className="bg-white border border-indigo-200 rounded-lg shadow-lg px-4 py-3 text-center">
        <p className="text-sm text-gray-700">{message}</p>
      </div>
    </div>
  );
}

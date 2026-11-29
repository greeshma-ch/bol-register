import { useState } from 'react';

interface Props {
  onSubmit: (code: string) => void;
  error?: string;
}

export default function AccessCodeModal({ onSubmit, error }: Props) {
  const [code, setCode] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (code.trim()) {
      onSubmit(code.trim());
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-xl shadow-2xl max-w-sm w-full p-5 space-y-3"
      >
        <h2 className="font-bold text-gray-800">🔐 Access Code Required</h2>
        <p className="text-xs text-gray-500">
          Enter the app access code configured on the server.
        </p>
        {error && <p className="text-xs text-red-600">{error}</p>}
        <input
          type="password"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="Access code"
          required
          autoFocus
          className="w-full border rounded-lg px-3 py-2 text-sm"
        />
        <button
          type="submit"
          className="w-full py-2 text-sm rounded-lg bg-indigo-600 text-white hover:bg-indigo-700"
        >
          Continue
        </button>
      </form>
    </div>
  );
}

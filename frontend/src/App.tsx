import { useState, useEffect } from 'react';

interface HealthStatus {
  status: string;
  llm_configured: boolean;
  mode: 'live' | 'sample';
}

function App() {
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [language, setLanguage] = useState<'hinglish' | 'benglish'>('hinglish');

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then(setHealth)
      .catch(() => setHealth(null));
  }, []);

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      {/* Top bar */}
      <header className="bg-white shadow-sm px-4 py-3 flex items-center justify-between">
        <h1 className="text-lg font-bold text-indigo-700">बोल Register</h1>
        <div className="flex items-center gap-3">
          <button
            onClick={() => setLanguage(language === 'hinglish' ? 'benglish' : 'hinglish')}
            className="text-sm px-3 py-1 rounded-full border border-indigo-300 text-indigo-600 hover:bg-indigo-50"
          >
            {language === 'hinglish' ? 'हिंग्लिश' : 'বেংলিশ'}
          </button>
        </div>
      </header>

      {/* No-key banner */}
      {health && !health.llm_configured && (
        <div className="bg-amber-100 border-b border-amber-300 text-amber-800 text-center py-2 text-sm">
          ⚠️ Gemini key not set. Running recorded samples (not live).
        </div>
      )}

      {/* Main content — register table placeholder */}
      <main className="flex-1 overflow-auto p-4">
        <div className="bg-white rounded-lg shadow overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-gray-100">
              <tr>
                {['Visit Date', 'Name', 'Category', 'Month/Age', 'Weight', 'Height',
                  'BP', 'Symptoms', 'Supplement', 'Referral', 'Next Visit', 'Status'].map((h) => (
                  <th key={h} className="px-3 py-2 text-left font-medium text-gray-600 whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td colSpan={12} className="text-center py-8 text-gray-400">
                  {language === 'hinglish'
                    ? 'कोई entry नहीं — mic दबाकर बोलिये'
                    : 'কোনো entry নেই — mic টিপে বলুন'}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </main>

      {/* Floating mic button */}
      <div className="fixed bottom-6 left-1/2 -translate-x-1/2">
        <button className="w-16 h-16 rounded-full bg-indigo-600 text-white shadow-lg flex items-center justify-center hover:bg-indigo-700 transition-colors">
          <svg xmlns="http://www.w3.org/2000/svg" className="h-7 w-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M12 1a4 4 0 0 0-4 4v7a4 4 0 0 0 8 0V5a4 4 0 0 0-4-4z" />
            <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
            <line x1="12" y1="19" x2="12" y2="23" />
            <line x1="8" y1="23" x2="16" y2="23" />
          </svg>
        </button>
        <p className="text-center text-xs text-gray-500 mt-1">
          {language === 'hinglish' ? 'बोलिये' : 'বলুন'}
        </p>
      </div>
    </div>
  );
}

export default App;

import { useState, useEffect, useCallback } from 'react';
import {
  HealthStatus, Language, MicState, RegisterRow, Sample,
  ExtractionRecord, ExtractAPIResponse
} from './types';
import { fetchHealth, fetchSamples, postExport } from './api';
import { transition } from './state/micStateMachine';
import { recordToRow } from './state/helpers';
import { speak, cancelSpeech } from './hooks/useTTS';

import RegisterTable from './components/RegisterTable';
import MicButton from './components/MicButton';
import OnScreenButtons from './components/OnScreenButtons';
import SampleReplayMenu from './components/SampleReplayMenu';
import LanguageToggle from './components/LanguageToggle';
import StatusMessage from './components/StatusMessage';

function App() {
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [language, setLanguage] = useState<Language>('hinglish');
  const [micState, setMicState] = useState<MicState>('idle');
  const [rows, setRows] = useState<RegisterRow[]>([]);
  const [samples, setSamples] = useState<Sample[]>([]);
  const [showSampleMenu, setShowSampleMenu] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [currentRecords, setCurrentRecords] = useState<ExtractionRecord[]>([]);
  const [currentRecordIndex, setCurrentRecordIndex] = useState(0);
  const [consentGiven, setConsentGiven] = useState(false);
  const [secureContext, setSecureContext] = useState(true);

  // Load health and samples on mount
  useEffect(() => {
    fetchHealth().then(setHealth).catch(() => setHealth(null));
    fetchSamples().then(setSamples).catch(() => setSamples([]));
    // Check secure context
    if (typeof window !== 'undefined' && window.isSecureContext === false) {
      setSecureContext(false);
    }
  }, []);

  // Clear "isNew" animation after 2 seconds
  useEffect(() => {
    const timer = setTimeout(() => {
      setRows((prev) => prev.map((r) => ({ ...r, isNew: false })));
    }, 2000);
    return () => clearTimeout(timer);
  }, [rows]);

  const sampleMode = !health?.llm_configured;

  const consentText = language === 'hinglish'
    ? 'Parivar ki sahmati mili? Haan ya na boliye.'
    : 'Poribaar er shommoti peye chhen? Haan ba na bolun.';

  const micLabel = (): string => {
    if (sampleMode && micState === 'idle') return language === 'hinglish' ? 'Sample चुनें' : 'Sample বাছুন';
    const labels: Record<MicState, Record<Language, string>> = {
      idle: { hinglish: 'बोलिये', benglish: 'বলুন' },
      consent: { hinglish: 'सहमति...', benglish: 'সম্মতি...' },
      listening: { hinglish: 'सुन रहा...', benglish: 'শুনছি...' },
      thinking: { hinglish: 'सोच रहा...', benglish: 'ভাবছি...' },
      speaking: { hinglish: 'बोल रहा...', benglish: 'বলছি...' },
      followup: { hinglish: 'जवाब दीजिए', benglish: 'উত্তর দিন' },
      confirm: { hinglish: 'पुष्टि करें', benglish: 'নিশ্চিত করুন' },
      error: { hinglish: 'त्रुटि', benglish: 'ত্রুটি' },
    };
    return labels[micState]?.[language] ?? 'बोलिये';
  };

  const buttonMode = (): 'consent' | 'confirm' | 'hidden' => {
    if (micState === 'consent') return 'consent';
    if (micState === 'confirm') return 'confirm';
    // Always show buttons in sample mode when needed
    if (sampleMode && currentRecords.length > 0 && micState === 'speaking') return 'confirm';
    return 'hidden';
  };

  // Handle mic button tap
  const handleMicTap = useCallback(() => {
    if (sampleMode) {
      setShowSampleMenu(true);
      return;
    }

    if (micState === 'idle') {
      if (!consentGiven) {
        setMicState(transition(micState, 'consent'));
        setStatusMessage(consentText);
        speak(consentText, language);
      } else {
        // Start listening (Phase 3 will add actual recording)
        setMicState(transition(micState, 'listening'));
        setStatusMessage(language === 'hinglish' ? 'बोलिये...' : 'বলুন...');
      }
    } else if (micState === 'error') {
      setMicState(transition(micState, 'idle'));
      setStatusMessage('');
    }
  }, [micState, sampleMode, consentGiven, consentText, language]);

  // Handle on-screen button actions
  const handleButtonAction = useCallback((action: 'yes' | 'no' | 'save' | 'change' | 'cancel') => {
    cancelSpeech();

    if (action === 'yes') {
      setConsentGiven(true);
      setMicState('idle');
      setStatusMessage('');
    } else if (action === 'no') {
      setConsentGiven(false);
      setMicState('idle');
      setStatusMessage(language === 'hinglish' ? 'ठीक है, कुछ record नहीं किया.' : 'ঠিক আছে, কিছু record করা হয়নি.');
    } else if (action === 'save') {
      // Save current records
      if (currentRecords.length > 0) {
        const newRows = currentRecords.map((rec) => recordToRow(rec, sampleMode ? 'sample' : 'complete'));
        setRows((prev) => [...newRows, ...prev]);
        // Play chime-like feedback
        setStatusMessage(language === 'hinglish' ? '✅ Entry save हो गई!' : '✅ Entry save হয়ে গেছে!');
        setCurrentRecords([]);
        setCurrentRecordIndex(0);
      }
      setMicState('idle');
    } else if (action === 'change') {
      setMicState('idle');
      setStatusMessage(language === 'hinglish' ? 'Kya badlana hai? Dobara boliye.' : 'Ki bodlate hobe? Abar bolun.');
    } else if (action === 'cancel') {
      setCurrentRecords([]);
      setCurrentRecordIndex(0);
      setMicState('idle');
      setStatusMessage(language === 'hinglish' ? 'Entry cancel की गई.' : 'Entry cancel করা হয়েছে.');
    }
  }, [currentRecords, sampleMode, language]);

  // Handle sample selection
  const handleSampleSelect = useCallback(async (sample: Sample) => {
    setShowSampleMenu(false);

    // Animate through the states
    setMicState('thinking');
    setStatusMessage(language === 'hinglish' ? 'Sample process हो रहा...' : 'Sample process হচ্ছে...');

    await new Promise((r) => setTimeout(r, 800));

    const records = sample.extraction.records.map((r) =>
      ({ ...r, symptoms: r.symptoms || [], supplements: r.supplements || [],
         uncertain_fields: r.uncertain_fields || [], readback_text: r.readback_text || '' } as ExtractionRecord)
    );

    if (records.length === 0) {
      setMicState('speaking');
      const noDataMsg = language === 'hinglish'
        ? 'Register ke liye kuch nahi mila.'
        : 'Register er jonyo kichhu paowa jay ni.';
      setStatusMessage(noDataMsg);
      await speak(noDataMsg, language);
      setMicState('idle');
      setStatusMessage('');
      return;
    }

    setCurrentRecords(records);
    setCurrentRecordIndex(0);

    // Show readback
    setMicState('speaking');
    for (const rec of records) {
      if (rec.readback_text) {
        setStatusMessage(rec.readback_text);
        await speak(rec.readback_text, language);
      }
    }

    // Move to confirm
    setMicState('confirm');
    setStatusMessage(language === 'hinglish' ? 'Save करें? बटन दबाएं.' : 'Save করবেন? Button টিপুন.');
  }, [language]);

  // Export handler
  const handleExport = useCallback(async () => {
    if (rows.length === 0) return;
    try {
      const exportRows = rows.map((r) => ({
        visit_date: r.visitDate,
        name: r.name,
        category: r.category,
        month_age: r.monthAge,
        weight_kg: r.weightKg,
        height_cm: r.heightCm,
        bp_status: r.bpStatus,
        symptoms: r.symptoms,
        supplement: r.supplement,
        referral: r.referral,
        next_visit: r.nextVisit,
        status: r.status,
      }));
      const blob = await postExport(exportRows);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'bol_register.xlsx';
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setStatusMessage('Export failed.');
    }
  }, [rows]);

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      {/* Not secure context warning */}
      {!secureContext && (
        <div className="bg-red-100 border-b border-red-300 text-red-800 text-center py-2 text-sm">
          ⛔ Mic ki permission dijiye — secure context (HTTPS or localhost) chahiye.
        </div>
      )}

      {/* Top bar */}
      <header className="bg-white shadow-sm px-4 py-3 flex items-center justify-between">
        <h1 className="text-lg font-bold text-indigo-700">बोल Register</h1>
        <div className="flex items-center gap-3">
          {rows.length > 0 && (
            <button
              onClick={handleExport}
              className="text-xs px-3 py-1 rounded-full border border-green-400 text-green-600 hover:bg-green-50"
            >
              📥 Download Excel
            </button>
          )}
          <LanguageToggle
            language={language}
            onToggle={() => setLanguage(language === 'hinglish' ? 'benglish' : 'hinglish')}
          />
        </div>
      </header>

      {/* No-key banner */}
      {sampleMode && (
        <div className="bg-amber-100 border-b border-amber-300 text-amber-800 text-center py-2 text-sm">
          ⚠️ Gemini key not set. Running recorded samples (not live).
        </div>
      )}

      {/* Main content — register table */}
      <main className="flex-1 overflow-auto p-4 pb-32">
        <RegisterTable rows={rows} language={language} />
      </main>

      {/* Status message */}
      {statusMessage && <StatusMessage message={statusMessage} language={language} />}

      {/* On-screen buttons */}
      <OnScreenButtons onAction={handleButtonAction} mode={buttonMode()} language={language} />

      {/* Floating mic button */}
      <MicButton
        state={micState}
        onClick={handleMicTap}
        label={micLabel()}
        sampleMode={sampleMode}
      />

      {/* Sample replay menu */}
      {showSampleMenu && (
        <SampleReplayMenu
          samples={samples}
          onSelect={handleSampleSelect}
          onClose={() => setShowSampleMenu(false)}
        />
      )}
    </div>
  );
}

export default App;

import { useState, useEffect, useCallback, useRef } from 'react';
import {
  HealthStatus, Language, MicState, RegisterRow, Sample,
  ExtractionRecord, ExtractAPIResponse, MissingFieldInfo
} from './types';
import { fetchHealth, fetchSamples, postExtract, postCommand, postExport } from './api';
import { transition } from './state/micStateMachine';
import { recordToRow } from './state/helpers';
import { speak, cancelSpeech } from './hooks/useTTS';
import { useAudioRecorder } from './hooks/useAudioRecorder';
import { useUpload } from './hooks/useUpload';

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
  const [consentGiven, setConsentGiven] = useState(false);
  const [secureContext, setSecureContext] = useState(true);
  const [followupCount, setFollowupCount] = useState(0);

  // Track the pending action context for audio
  const pendingContextRef = useRef<'extract' | 'consent' | 'confirm' | 'correct' | 'followup'>('extract');

  // Load health and samples on mount
  useEffect(() => {
    fetchHealth().then(setHealth).catch(() => setHealth(null));
    fetchSamples().then(setSamples).catch(() => setSamples([]));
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

  // ========== Audio recording handler ==========
  const handleRecordingComplete = useCallback(async (blob: Blob) => {
    const context = pendingContextRef.current;
    const today = new Date().toISOString().split('T')[0];

    if (context === 'consent') {
      // Interpret consent response
      setMicState('thinking');
      try {
        const result = await postCommand(blob, language, 'consent');
        if (result.intent === 'yes') {
          setConsentGiven(true);
          setMicState('idle');
          setStatusMessage(language === 'hinglish' ? 'धन्यवाद। अब बोलिये।' : 'ধন্যবাদ। এবার বলুন।');
        } else {
          setMicState('idle');
          setStatusMessage(language === 'hinglish' ? 'ठीक है, कुछ record नहीं किया।' : 'ঠিক আছে, কিছু record করা হয়নি।');
        }
      } catch {
        setMicState('error');
        setStatusMessage(language === 'hinglish' ? 'Network error. Button दबाएं।' : 'Network error. Button টিপুন।');
      }
      return;
    }

    if (context === 'confirm') {
      setMicState('thinking');
      try {
        const result = await postCommand(blob, language, 'confirm');
        if (result.intent === 'save') {
          handleSaveAction();
        } else if (result.intent === 'change') {
          setMicState('idle');
          setStatusMessage(language === 'hinglish' ? 'Kya badlana hai? Dobara boliye.' : 'Ki bodlate hobe? Abar bolun.');
        } else if (result.intent === 'cancel') {
          handleCancelAction();
        } else {
          setMicState('confirm');
          setStatusMessage(language === 'hinglish' ? 'Save, badlo, ya cancel boliye.' : 'Save, bodlan, ba cancel bolun.');
        }
      } catch {
        setMicState('error');
        setStatusMessage('Network error.');
      }
      return;
    }

    // Extract or followup
    setMicState('thinking');
    setStatusMessage(language === 'hinglish' ? 'सुन लिया, process हो रहा...' : 'শুনেছি, process হচ্ছে...');

    try {
      const response: ExtractAPIResponse = await postExtract(blob, language, today);

      if (response.records.length === 0) {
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

      setCurrentRecords(response.records);

      // Check for missing fields that need follow-up
      if (response.followup && followupCount < 2) {
        setFollowupCount((c) => c + 1);
        setMicState('speaking');
        setStatusMessage(response.followup);
        await speak(response.followup, language);
        // Auto-open mic for the answer
        setMicState('followup');
        pendingContextRef.current = 'followup';
        setStatusMessage(language === 'hinglish' ? 'जवाब दीजिए...' : 'উত্তর দিন...');
        return;
      }

      // Read back all records
      setMicState('speaking');
      for (const rec of response.records) {
        if (rec.readback_text) {
          setStatusMessage(rec.readback_text);
          await speak(rec.readback_text, language);
        }
      }

      // Move to confirm
      setMicState('confirm');
      pendingContextRef.current = 'confirm';
      setFollowupCount(0);
      const confirmMsg = language === 'hinglish' ? 'Theek hai? Save, badlo, ya cancel boliye.' : 'Thik ache? Save, bodlan, ba cancel bolun.';
      setStatusMessage(confirmMsg);
      await speak(confirmMsg, language);

    } catch {
      setMicState('error');
      setStatusMessage(language === 'hinglish' ? 'Error. Dobara try kijiye.' : 'Error. Abar try korun.');
    }
  }, [language, followupCount]);

  const { startRecording, stopRecording, error: recError, permissionDenied } = useAudioRecorder(handleRecordingComplete);

  const { triggerUpload } = useUpload(
    (blob) => {
      pendingContextRef.current = 'extract';
      setFollowupCount(0);
      handleRecordingComplete(blob);
    },
    (msg) => setStatusMessage(msg)
  );

  // ========== Helper actions ==========
  const handleSaveAction = useCallback(() => {
    if (currentRecords.length > 0) {
      const newRows = currentRecords.map((rec) => {
        const hasGrowthReview = rec.uncertain_fields?.includes('growth_review');
        const status = sampleMode ? 'sample' : (hasGrowthReview ? 'Review' : 'complete');
        return recordToRow(rec, status);
      });
      setRows((prev) => [...newRows, ...prev]);
      setStatusMessage(language === 'hinglish' ? '✅ Entry save हो गई!' : '✅ Entry save হয়ে গেছে!');
      setCurrentRecords([]);
      setFollowupCount(0);
    }
    setMicState('idle');
  }, [currentRecords, sampleMode, language]);

  const handleCancelAction = useCallback(() => {
    setCurrentRecords([]);
    setFollowupCount(0);
    setMicState('idle');
    setStatusMessage(language === 'hinglish' ? 'Entry cancel की गई।' : 'Entry cancel করা হয়েছে।');
  }, [language]);

  // ========== Mic button handler ==========
  const handleMicTap = useCallback(() => {
    if (sampleMode) {
      setShowSampleMenu(true);
      return;
    }

    if (micState === 'idle') {
      if (!consentGiven) {
        setMicState('consent');
        setStatusMessage(consentText);
        speak(consentText, language).then(() => {
          pendingContextRef.current = 'consent';
          startRecording();
          setMicState('listening');
        });
      } else {
        pendingContextRef.current = 'extract';
        setFollowupCount(0);
        startRecording();
        setMicState('listening');
        setStatusMessage(language === 'hinglish' ? 'बोलिये...' : 'বলুন...');
      }
    } else if (micState === 'followup') {
      pendingContextRef.current = 'followup';
      startRecording();
      setMicState('listening');
    } else if (micState === 'confirm') {
      pendingContextRef.current = 'confirm';
      startRecording();
      setMicState('listening');
    } else if (micState === 'listening') {
      stopRecording();
    } else if (micState === 'error') {
      setMicState('idle');
      setStatusMessage('');
    }
  }, [micState, sampleMode, consentGiven, consentText, language, startRecording, stopRecording]);

  // ========== On-screen button handler ==========
  const handleButtonAction = useCallback((action: 'yes' | 'no' | 'save' | 'change' | 'cancel') => {
    cancelSpeech();
    stopRecording();

    if (action === 'yes') {
      setConsentGiven(true);
      setMicState('idle');
      setStatusMessage(language === 'hinglish' ? 'धन्यवाद। Mic दबाकर बोलिये।' : 'ধন্যবাদ। Mic টিপে বলুন।');
    } else if (action === 'no') {
      setConsentGiven(false);
      setMicState('idle');
      setStatusMessage(language === 'hinglish' ? 'ठीक है, कुछ record नहीं किया।' : 'ঠিক আছে, কিছু record করা হয়নি।');
    } else if (action === 'save') {
      handleSaveAction();
    } else if (action === 'change') {
      setMicState('idle');
      setStatusMessage(language === 'hinglish' ? 'Kya badlana hai? Dobara boliye.' : 'Ki bodlate hobe? Abar bolun.');
    } else if (action === 'cancel') {
      handleCancelAction();
    }
  }, [language, handleSaveAction, handleCancelAction, stopRecording]);

  // ========== Sample selection handler ==========
  const handleSampleSelect = useCallback(async (sample: Sample) => {
    setShowSampleMenu(false);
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
    setStatusMessage(language === 'hinglish' ? 'Save करें? बटन दबाएं।' : 'Save করবেন? Button টিপুন।');
  }, [language]);

  // ========== Export handler ==========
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

  // ========== Mic label ==========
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
    return 'hidden';
  };

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      {/* Not secure context warning */}
      {!secureContext && (
        <div className="bg-red-100 border-b border-red-300 text-red-800 text-center py-2 text-sm">
          ⛔ Mic ki permission dijiye — secure context (HTTPS or localhost) chahiye.
        </div>
      )}

      {/* Mic permission denied */}
      {permissionDenied && (
        <div className="bg-red-100 border-b border-red-300 text-red-800 text-center py-2 text-sm">
          🎙️ Mic ki permission dijiye / Mic er permission din.
        </div>
      )}

      {/* Top bar */}
      <header className="bg-white shadow-sm px-4 py-3 flex items-center justify-between">
        <h1 className="text-lg font-bold text-indigo-700">बोल Register</h1>
        <div className="flex items-center gap-2">
          {!sampleMode && (
            <button
              onClick={triggerUpload}
              className="text-xs px-2 py-1 rounded-full border border-gray-300 text-gray-600 hover:bg-gray-50"
              title="Upload audio file"
            >
              📤 Upload
            </button>
          )}
          {rows.length > 0 && (
            <button
              onClick={handleExport}
              className="text-xs px-2 py-1 rounded-full border border-green-400 text-green-600 hover:bg-green-50"
            >
              📥 Excel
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

      {/* Main content */}
      <main className="flex-1 overflow-auto p-4 pb-32">
        <RegisterTable rows={rows} language={language} />
      </main>

      {/* Status message */}
      {statusMessage && <StatusMessage message={statusMessage} language={language} />}

      {/* Recording error */}
      {recError && !permissionDenied && (
        <div className="fixed bottom-32 left-1/2 -translate-x-1/2 z-30 max-w-sm w-full px-4">
          <div className="bg-red-50 border border-red-200 rounded-lg shadow px-4 py-2 text-center text-sm text-red-700">
            {recError}
          </div>
        </div>
      )}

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

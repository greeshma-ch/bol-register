import { useState, useEffect, useCallback, useRef } from 'react';
import {
  HealthStatus, Language, MicState, RegisterRow, Sample,
  ExtractionRecord, ExtractAPIResponse
} from './types';
import {
  fetchHealth, fetchSamples, postExtract, postCommand, postExport, setAccessCode
} from './api';
import { recordToRow, checkPlausibilityClient } from './state/helpers';
import { speak, cancelSpeech } from './hooks/useTTS';
import { useAudioRecorder } from './hooks/useAudioRecorder';
import { useUpload } from './hooks/useUpload';

import RegisterTable from './components/RegisterTable';
import MicButton from './components/MicButton';
import OnScreenButtons from './components/OnScreenButtons';
import SampleReplayMenu from './components/SampleReplayMenu';
import LanguageToggle from './components/LanguageToggle';
import StatusMessage from './components/StatusMessage';
import ManualEntryModal from './components/ManualEntryModal';
import AccessCodeModal from './components/AccessCodeModal';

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
  const [followupCount, setFollowupCount] = useState(0);
  const [emptyRetryCount, setEmptyRetryCount] = useState(0);
  const [offlineMode, setOfflineMode] = useState(false);
  const [showManualModal, setShowManualModal] = useState(false);
  const [editingRecord, setEditingRecord] = useState<ExtractionRecord | null>(null);
  const [needsAccessCode, setNeedsAccessCode] = useState(false);
  const [accessCodeError, setAccessCodeError] = useState('');

  const pendingContextRef = useRef<'extract' | 'consent' | 'confirm' | 'correct' | 'followup'>('extract');

  const loadInitialData = useCallback(async () => {
    try {
      const h: HealthStatus = await fetchHealth();
      setHealth(h);
      if (h.access_code_required) {
        setNeedsAccessCode(true);
      }
      const s = await fetchSamples();
      setSamples(s);
    } catch (err: unknown) {
      if (err instanceof Error && err.message === 'ACCESS_CODE_REQUIRED') {
        setNeedsAccessCode(true);
      }
    }
  }, []);

  useEffect(() => {
    loadInitialData();
    if (typeof window !== 'undefined' && window.isSecureContext === false) {
      setSecureContext(false);
    }
  }, [loadInitialData]);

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

  const retryAudioMsg = language === 'hinglish'
    ? 'Awaaz saaf nahi aayi, ek baar phir boliye.'
    : 'Awaaj porishkar shona gelo na, abar bolun.';

  // ========== Prompt confirmation for current record ==========
  const promptRecordConfirmation = useCallback(async (records: ExtractionRecord[], idx: number) => {
    const rec = records[idx];
    if (!rec) {
      setCurrentRecords([]);
      setCurrentRecordIndex(0);
      setMicState('idle');
      return;
    }

    const plausibilityFlags = checkPlausibilityClient(rec);
    const hasUncertain = (rec.uncertain_fields?.length ?? 0) > 0 || plausibilityFlags.length > 0;

    setMicState('speaking');
    if (rec.readback_text) {
      setStatusMessage(rec.readback_text);
      await speak(rec.readback_text, language);
    }

    setMicState('confirm');
    pendingContextRef.current = 'confirm';

    if (hasUncertain) {
      const warnFields = Array.from(new Set([...(rec.uncertain_fields || []), ...plausibilityFlags])).join(', ');
      const warnMsg = language === 'hinglish'
        ? `Dhyan dein (${warnFields}). Confirm karke Save ya Badlo dabayein.`
        : `Lokkho korun (${warnFields}). Confirm kore Save ba Bodlan tipun.`;
      setStatusMessage(warnMsg);
      await speak(warnMsg, language);
    } else {
      const confirmMsg = language === 'hinglish'
        ? `(${idx + 1}/${records.length}) Theek hai? Save, badlo, ya cancel boliye.`
        : `(${idx + 1}/${records.length}) Thik ache? Save, bodlan, ba cancel bolun.`;
      setStatusMessage(confirmMsg);
      await speak(confirmMsg, language);
    }
  }, [language]);

  // ========== Save / Advance / Cancel helpers ==========
  const saveRecordRow = useCallback((rec: ExtractionRecord, forcedStatus?: string) => {
    const plausibilityFlags = checkPlausibilityClient(rec);
    const mergedUncertain = Array.from(new Set([...(rec.uncertain_fields || []), ...plausibilityFlags]));
    const recWithFlags = { ...rec, uncertain_fields: mergedUncertain };

    let status = forcedStatus;
    if (!status) {
      if (offlineMode) {
        status = 'Pending sync';
      } else if (sampleMode) {
        status = 'sample';
      } else if (mergedUncertain.includes('growth_review')) {
        status = 'Review';
      } else {
        status = 'complete';
      }
    }
    const newRow = recordToRow(recWithFlags, status);
    setRows((prev) => [newRow, ...prev]);
  }, [offlineMode, sampleMode]);

  const advanceOrFinishRecords = useCallback(async (records: ExtractionRecord[], currentIdx: number) => {
    const nextIdx = currentIdx + 1;
    if (nextIdx < records.length) {
      setCurrentRecordIndex(nextIdx);
      await promptRecordConfirmation(records, nextIdx);
    } else {
      setCurrentRecords([]);
      setCurrentRecordIndex(0);
      setFollowupCount(0);
      setMicState('idle');
    }
  }, [promptRecordConfirmation]);

  const handleSaveAction = useCallback(async () => {
    const rec = currentRecords[currentRecordIndex];
    if (rec) {
      saveRecordRow(rec);
      setStatusMessage(
        offlineMode
          ? (language === 'hinglish' ? '📶 Network nahi / Offline, entry queued.' : '📶 Offline, entry queued.')
          : (language === 'hinglish' ? '✅ Entry save हो गई!' : '✅ Entry save হয়ে গেছে!')
      );
      await advanceOrFinishRecords(currentRecords, currentRecordIndex);
    } else {
      setMicState('idle');
    }
  }, [currentRecords, currentRecordIndex, saveRecordRow, offlineMode, language, advanceOrFinishRecords]);

  const handleCancelAction = useCallback(async () => {
    setStatusMessage(language === 'hinglish' ? 'Entry cancel की गई।' : 'Entry cancel করা হয়েছে।');
    await advanceOrFinishRecords(currentRecords, currentRecordIndex);
  }, [language, currentRecords, currentRecordIndex, advanceOrFinishRecords]);

  // ========== Audio recording handler ==========
  const handleRecordingComplete = useCallback(async (blob: Blob) => {
    const context = pendingContextRef.current;
    const today = new Date().toISOString().split('T')[0];

    if (context === 'consent') {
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
      } catch (err: unknown) {
        if (err instanceof Error && err.message === 'ACCESS_CODE_REQUIRED') {
          setNeedsAccessCode(true);
        }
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
          await handleSaveAction();
        } else if (result.intent === 'change') {
          const askChange = language === 'hinglish' ? 'Kya badlana hai?' : 'Ki bodlate hobe?';
          setStatusMessage(askChange);
          await speak(askChange, language);
          setEditingRecord(currentRecords[currentRecordIndex] || null);
          setShowManualModal(true);
          setMicState('idle');
        } else if (result.intent === 'cancel') {
          await handleCancelAction();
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
        const nextRetry = emptyRetryCount + 1;
        if (nextRetry <= 2) {
          setEmptyRetryCount(nextRetry);
          setMicState('speaking');
          setStatusMessage(retryAudioMsg);
          await speak(retryAudioMsg, language);
          setMicState('idle');
        } else {
          setEmptyRetryCount(0);
          setMicState('idle');
          setEditingRecord(null);
          setShowManualModal(true);
          setStatusMessage(language === 'hinglish' ? 'Register में टाइप करें।' : 'Register-এ টাইপ করুন।');
        }
        return;
      }

      setEmptyRetryCount(0);

      // Attach any server plausibility flags into uncertain_fields
      const flaggedRecords = response.records.map((rec, idx) => {
        const pFlags = response.plausibility_flags?.[String(idx)] || [];
        return {
          ...rec,
          uncertain_fields: Array.from(new Set([...(rec.uncertain_fields || []), ...pFlags])),
        };
      });

      setCurrentRecords(flaggedRecords);
      setCurrentRecordIndex(0);

      // Check for missing fields
      if (response.followup) {
        if (followupCount < 2) {
          setFollowupCount((c) => c + 1);
          setMicState('speaking');
          setStatusMessage(response.followup);
          await speak(response.followup, language);
          setMicState('followup');
          pendingContextRef.current = 'followup';
          setStatusMessage(language === 'hinglish' ? 'जवाब दीजिए...' : 'উত্তর দিন...');
          return;
        } else {
          // After 2 follow-ups, save as Incomplete
          for (const rec of flaggedRecords) {
            saveRecordRow(rec, offlineMode ? 'Pending sync' : 'Incomplete');
          }
          setCurrentRecords([]);
          setFollowupCount(0);
          setMicState('idle');
          setStatusMessage(language === 'hinglish' ? '⚠️ Incomplete entry save की गई।' : '⚠️ Incomplete entry save করা হয়েছে।');
          return;
        }
      }

      await promptRecordConfirmation(flaggedRecords, 0);
    } catch (err: unknown) {
      if (err instanceof Error && err.message === 'ACCESS_CODE_REQUIRED') {
        setNeedsAccessCode(true);
        setMicState('idle');
        return;
      }
      // API failure or no network -> queue entry notice
      setMicState('error');
      const netMsg = language === 'hinglish' ? 'Network nahi, entry queued.' : 'Network nei, entry queued.';
      setStatusMessage(netMsg);
    }
  }, [
    language, emptyRetryCount, retryAudioMsg, followupCount, offlineMode,
    currentRecords, currentRecordIndex, handleSaveAction, handleCancelAction,
    promptRecordConfirmation, saveRecordRow,
  ]);

  const { startRecording, stopRecording, error: recError, permissionDenied } = useAudioRecorder(handleRecordingComplete);

  const { triggerUpload } = useUpload(
    (blob) => {
      pendingContextRef.current = 'extract';
      setFollowupCount(0);
      handleRecordingComplete(blob);
    },
    (msg) => setStatusMessage(msg)
  );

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
  const handleButtonAction = useCallback(async (action: 'yes' | 'no' | 'save' | 'change' | 'cancel') => {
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
      await handleSaveAction();
    } else if (action === 'change') {
      const askChange = language === 'hinglish' ? 'Kya badlana hai?' : 'Ki bodlate hobe?';
      setStatusMessage(askChange);
      await speak(askChange, language);
      setEditingRecord(currentRecords[currentRecordIndex] || null);
      setShowManualModal(true);
      setMicState('idle');
    } else if (action === 'cancel') {
      await handleCancelAction();
    }
  }, [language, handleSaveAction, handleCancelAction, stopRecording, currentRecords, currentRecordIndex]);

  // ========== Sample selection handler ==========
  const handleSampleSelect = useCallback(async (sample: Sample) => {
    setShowSampleMenu(false);
    setMicState('thinking');
    setStatusMessage(language === 'hinglish' ? 'Sample process हो रहा...' : 'Sample process হচ্ছে...');

    await new Promise((r) => setTimeout(r, 600));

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
    await promptRecordConfirmation(records, 0);
  }, [language, promptRecordConfirmation]);

  // ========== Offline toggle handler ==========
  const handleToggleOffline = useCallback(() => {
    setOfflineMode((prev) => {
      const next = !prev;
      if (!next) {
        // Sync all Pending sync rows when going back online
        setRows((currentRows) =>
          currentRows.map((r) =>
            r.status === 'Pending sync'
              ? { ...r, status: sampleMode ? 'sample' : 'complete', isNew: true }
              : r
          )
        );
        setStatusMessage(language === 'hinglish' ? '✅ Pending entries sync हो गईं!' : '✅ Pending entries sync হয়েছে!');
      } else {
        setStatusMessage(language === 'hinglish' ? '📴 Offline mode ON (simulated)' : '📴 Offline mode ON (simulated)');
      }
      return next;
    });
  }, [sampleMode, language]);

  // ========== Manual entry save ==========
  const handleManualSave = useCallback(async (record: ExtractionRecord) => {
    setShowManualModal(false);
    setEditingRecord(null);
    saveRecordRow(record);
    setStatusMessage(language === 'hinglish' ? '✅ Entry save हो गई!' : '✅ Entry save হয়ে গেছে!');
    if (currentRecords.length > 0) {
      await advanceOrFinishRecords(currentRecords, currentRecordIndex);
    }
  }, [saveRecordRow, language, currentRecords, currentRecordIndex, advanceOrFinishRecords]);

  // ========== Access code submit ==========
  const handleAccessCodeSubmit = useCallback(async (code: string) => {
    setAccessCode(code);
    try {
      const s = await fetchSamples();
      setSamples(s);
      setNeedsAccessCode(false);
      setAccessCodeError('');
    } catch {
      setAccessCode('');
      setAccessCodeError('Invalid access code. Please try again.');
    }
  }, []);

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
    } catch (err: unknown) {
      if (err instanceof Error && err.message === 'ACCESS_CODE_REQUIRED') {
        setNeedsAccessCode(true);
      } else {
        setStatusMessage('Export failed.');
      }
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
      {!secureContext && (
        <div className="bg-red-100 border-b border-red-300 text-red-800 text-center py-2 text-sm">
          ⛔ Mic ki permission dijiye — secure context (HTTPS or localhost) chahiye.
        </div>
      )}

      {permissionDenied && (
        <div className="bg-red-100 border-b border-red-300 text-red-800 text-center py-2 text-sm">
          🎙️ Mic ki permission dijiye / Mic er permission din.
        </div>
      )}

      {/* Top bar */}
      <header className="bg-white shadow-sm px-4 py-3 flex items-center justify-between flex-wrap gap-2">
        <h1 className="text-lg font-bold text-indigo-700">बोल Register</h1>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={handleToggleOffline}
            className={`text-xs px-2.5 py-1 rounded-full border transition-colors ${
              offlineMode
                ? 'bg-slate-800 text-white border-slate-800'
                : 'border-gray-300 text-gray-600 hover:bg-gray-50'
            }`}
            aria-pressed={offlineMode}
          >
            {offlineMode ? '📴 Offline' : '🌐 Online'}
          </button>

          {!sampleMode && (
            <button
              onClick={triggerUpload}
              className="text-xs px-2.5 py-1 rounded-full border border-gray-300 text-gray-600 hover:bg-gray-50"
              title="Upload audio file"
            >
              📤 Upload
            </button>
          )}

          <button
            onClick={() => { setEditingRecord(null); setShowManualModal(true); }}
            className="text-xs px-2.5 py-1 rounded-full border border-gray-300 text-gray-600 hover:bg-gray-50"
            title="Type entry manually"
          >
            ✍️ Type
          </button>

          {rows.length > 0 && (
            <button
              onClick={handleExport}
              className="text-xs px-2.5 py-1 rounded-full border border-green-400 text-green-600 hover:bg-green-50"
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

      {statusMessage && <StatusMessage message={statusMessage} language={language} />}

      {recError && !permissionDenied && (
        <div className="fixed bottom-32 left-1/2 -translate-x-1/2 z-30 max-w-sm w-full px-4">
          <div className="bg-red-50 border border-red-200 rounded-lg shadow px-4 py-2 text-center text-sm text-red-700">
            {recError}
          </div>
        </div>
      )}

      <OnScreenButtons onAction={handleButtonAction} mode={buttonMode()} language={language} />

      <MicButton
        state={micState}
        onClick={handleMicTap}
        label={micLabel()}
        sampleMode={sampleMode}
      />

      {showSampleMenu && (
        <SampleReplayMenu
          samples={samples}
          onSelect={handleSampleSelect}
          onClose={() => setShowSampleMenu(false)}
        />
      )}

      {showManualModal && (
        <ManualEntryModal
          language={language}
          initialRecord={editingRecord}
          onSave={handleManualSave}
          onCancel={() => { setShowManualModal(false); setEditingRecord(null); }}
        />
      )}

      {needsAccessCode && (
        <AccessCodeModal
          onSubmit={handleAccessCodeSubmit}
          error={accessCodeError}
        />
      )}
    </div>
  );
}

export default App;

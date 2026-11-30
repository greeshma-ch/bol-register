import { useState, useEffect, useCallback, useRef } from 'react';
import {
  HealthStatus, Language, MicState, RegisterRow, Sample,
  ExtractionRecord, ExtractAPIResponse
} from './types';
import {
  fetchHealth, fetchSamples, postExtract, postCommand, postExport, setAccessCode
} from './api';
import { recordToRow, checkPlausibilityClient } from './state/helpers';
import { LABELS } from './state/i18n';
import {
  buildReadbackFromRecord,
  buildReadbackSpeakText,
  getPhraseSpeak,
} from './state/readback';
import {
  firstMissingField,
  getFollowupQuestion,
  getFollowupSpeak,
  resolveSampleDates,
  applySampleFollowupAnswer,
  mergeLiveFollowupRecord,
} from './state/followup';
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
  const [sampleAnswerText, setSampleAnswerText] = useState('');
  const [ttsFallbackNote, setTtsFallbackNote] = useState('');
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
  const [clipManifest, setClipManifest] = useState<Record<string, string>>({});

  const pendingContextRef = useRef<'extract' | 'consent' | 'confirm' | 'correct' | 'followup'>('extract');
  const pendingFollowupFieldRef = useRef<string>('');
  const stopRecordingRef = useRef<() => void>(() => {});
  const t = LABELS[language];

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
    try {
      const mRes = await fetch('/audio/manifest.json');
      if (mRes.ok) {
        const m = await mRes.json();
        if (m && typeof m === 'object') setClipManifest(m);
      }
    } catch {
      // Optional pre-generated clips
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

  const speakText = useCallback(
    async (text: string, lang: Language) => {
      // Keep mic closed while audio plays
      stopRecordingRef.current();
      return speak(text, lang, setTtsFallbackNote, {
        ttsConfigured: Boolean(health?.tts_configured),
        sampleMode,
        clipManifest,
      });
    },
    [health?.tts_configured, sampleMode, clipManifest]
  );

  // ========== Prompt confirmation for current record ==========
  const promptRecordConfirmation = useCallback(async (
    records: ExtractionRecord[],
    idx: number,
    langOverride?: Language
  ) => {
    const lang = langOverride ?? language;
    const rec = records[idx];
    if (!rec) {
      setCurrentRecords([]);
      setCurrentRecordIndex(0);
      setMicState('idle');
      return;
    }

    const plausibilityFlags = checkPlausibilityClient(rec);
    const allUncertain = Array.from(new Set([...(rec.uncertain_fields || []), ...plausibilityFlags]));
    const hasUncertain = allUncertain.length > 0;

    // Build Roman display read-back and native-script TTS read-back from extracted fields
    const formattedReadback = buildReadbackFromRecord(rec, lang);
    const speakReadback = buildReadbackSpeakText(rec, lang);
    const prefix = records.length > 1 ? `(${idx + 1}/${records.length}) ` : '';
    const displayMessage = hasUncertain
      ? `${prefix}${formattedReadback} [${allUncertain.join(', ')}]`
      : `${prefix}${formattedReadback}`;

    setSampleAnswerText('');
    setMicState('speaking');
    setStatusMessage(displayMessage);
    await speakText(speakReadback, lang);

    setMicState('confirm');
    pendingContextRef.current = 'confirm';
  }, [language, speakText]);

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

  const advanceOrFinishRecords = useCallback(async (
    records: ExtractionRecord[],
    currentIdx: number,
    langOverride?: Language
  ) => {
    const nextIdx = currentIdx + 1;
    if (nextIdx < records.length) {
      setCurrentRecordIndex(nextIdx);
      await promptRecordConfirmation(records, nextIdx, langOverride);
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
      setStatusMessage(offlineMode ? LABELS[language].savedOffline : LABELS[language].saved);
      setTtsFallbackNote('');
      setSampleAnswerText('');
      await advanceOrFinishRecords(currentRecords, currentRecordIndex);
    } else {
      setMicState('idle');
    }
  }, [currentRecords, currentRecordIndex, saveRecordRow, offlineMode, language, advanceOrFinishRecords]);

  const handleCancelAction = useCallback(async () => {
    setStatusMessage(LABELS[language].cancelled);
    setTtsFallbackNote('');
    setSampleAnswerText('');
    await advanceOrFinishRecords(currentRecords, currentRecordIndex);
  }, [language, currentRecords, currentRecordIndex, advanceOrFinishRecords]);

  // Ref to startRecording so handleRecordingComplete can reopen the mic after follow-up TTS
  const startRecordingRef = useRef<() => Promise<void>>(async () => {});

  // ========== Audio recording handler ==========
  const handleRecordingComplete = useCallback(async (blob: Blob) => {
    const context = pendingContextRef.current;
    const today = new Date().toISOString().split('T')[0];
    const lt = LABELS[language];

    if (context === 'consent') {
      setMicState('thinking');
      try {
        const result = await postCommand(blob, language, 'consent');
        if (result.intent === 'yes') {
          setConsentGiven(true);
          setMicState('idle');
          setStatusMessage(lt.consentYesFeedback);
        } else {
          setMicState('idle');
          setStatusMessage(lt.consentNoFeedback);
        }
      } catch (err: unknown) {
        if (err instanceof Error && err.message === 'ACCESS_CODE_REQUIRED') {
          setNeedsAccessCode(true);
        }
        setMicState('error');
        setStatusMessage(lt.networkQueued);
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
          setStatusMessage(lt.askChange);
          await speakText(getPhraseSpeak('ask_change', language), language);
          setEditingRecord(currentRecords[currentRecordIndex] || null);
          setShowManualModal(true);
          setMicState('idle');
        } else if (result.intent === 'cancel') {
          await handleCancelAction();
        } else {
          setMicState('confirm');
          setStatusMessage(`${lt.save} / ${lt.change} / ${lt.cancel}`);
        }
      } catch {
        setMicState('error');
        setStatusMessage(lt.networkQueued);
      }
      return;
    }

    // Extract or followup
    setMicState('thinking');
    setStatusMessage(lt.processing);

    try {
      const response: ExtractAPIResponse = await postExtract(blob, language, today);

      if (context === 'followup') {
        const currentRec = currentRecords[currentRecordIndex];
        const merged = mergeLiveFollowupRecord(
          currentRec,
          response.records[0],
          pendingFollowupFieldRef.current
        );
        const updatedRecords = currentRecords.map((r, i) => (i === currentRecordIndex ? merged : r));
        setCurrentRecords(updatedRecords);

        const nextMissing = firstMissingField(merged);
        if (nextMissing && followupCount < 2) {
          const question = getFollowupQuestion(nextMissing, language);
          setFollowupCount((c) => c + 1);
          pendingFollowupFieldRef.current = nextMissing;
          setMicState('speaking');
          setStatusMessage(question);
          await speakText(getFollowupSpeak(nextMissing, language), language);
          pendingContextRef.current = 'followup';
          setMicState('listening');
          setStatusMessage(lt.answerPrompt);
          await startRecordingRef.current();
          return;
        }

        if (nextMissing && followupCount >= 2) {
          saveRecordRow(merged, offlineMode ? 'Pending sync' : 'Incomplete');
          setCurrentRecords([]);
          setFollowupCount(0);
          setMicState('idle');
          setStatusMessage(lt.incompleteSaved);
          return;
        }

        await promptRecordConfirmation(updatedRecords, currentRecordIndex);
        return;
      }

      if (response.records.length === 0) {
        const nextRetry = emptyRetryCount + 1;
        if (nextRetry <= 2) {
          setEmptyRetryCount(nextRetry);
          setMicState('speaking');
          setStatusMessage(lt.retryAudio);
          await speakText(getPhraseSpeak('retry_audio', language), language);
          setMicState('idle');
        } else {
          setEmptyRetryCount(0);
          setMicState('idle');
          setEditingRecord(null);
          setShowManualModal(true);
          setStatusMessage(lt.typeInRegister);
        }
        return;
      }

      setEmptyRetryCount(0);

      const flaggedRecords = response.records.map((rec, idx) => {
        const pFlags = response.plausibility_flags?.[String(idx)] || [];
        return {
          ...rec,
          uncertain_fields: Array.from(new Set([...(rec.uncertain_fields || []), ...pFlags])),
        };
      });

      setCurrentRecords(flaggedRecords);
      setCurrentRecordIndex(0);

      const missingField = firstMissingField(flaggedRecords[0]);
      if (missingField) {
        const question = getFollowupQuestion(missingField, language);
        setFollowupCount(1);
        pendingFollowupFieldRef.current = missingField;
        setMicState('speaking');
        setStatusMessage(question);
        await speakText(getFollowupSpeak(missingField, language), language);
        // Auto-reopen mic and wait for the answer
        pendingContextRef.current = 'followup';
        setMicState('listening');
        setStatusMessage(lt.answerPrompt);
        await startRecordingRef.current();
        return;
      }

      await promptRecordConfirmation(flaggedRecords, 0);
    } catch (err: unknown) {
      if (err instanceof Error && err.message === 'ACCESS_CODE_REQUIRED') {
        setNeedsAccessCode(true);
        setMicState('idle');
        return;
      }
      setMicState('error');
      setStatusMessage(lt.networkQueued);
    }
  }, [
    language, emptyRetryCount, followupCount, offlineMode,
    currentRecords, currentRecordIndex, handleSaveAction, handleCancelAction,
    promptRecordConfirmation, saveRecordRow,
  ]);

  const { startRecording, stopRecording, error: recError, permissionDenied } = useAudioRecorder(handleRecordingComplete);
  startRecordingRef.current = startRecording;
  stopRecordingRef.current = stopRecording;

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
        setStatusMessage(t.consentPrompt);
        speakText(getPhraseSpeak('consent', language), language).then(() => {
          pendingContextRef.current = 'consent';
          startRecording();
          setMicState('listening');
        });
      } else {
        pendingContextRef.current = 'extract';
        setFollowupCount(0);
        startRecording();
        setMicState('listening');
        setStatusMessage(t.speakPrompt);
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
      setTtsFallbackNote('');
      setSampleAnswerText('');
    }
  }, [micState, sampleMode, consentGiven, t, language, startRecording, stopRecording]);

  // ========== On-screen button handler ==========
  const handleButtonAction = useCallback(async (action: 'yes' | 'no' | 'save' | 'change' | 'cancel') => {
    cancelSpeech();
    stopRecording();
    const lt = LABELS[language];

    if (action === 'yes') {
      setConsentGiven(true);
      setMicState('idle');
      setStatusMessage(lt.consentYesFeedback);
    } else if (action === 'no') {
      setConsentGiven(false);
      setMicState('idle');
      setStatusMessage(lt.consentNoFeedback);
    } else if (action === 'save') {
      await handleSaveAction();
    } else if (action === 'change') {
      setStatusMessage(lt.askChange);
      await speakText(getPhraseSpeak('ask_change', language), language);
      setEditingRecord(currentRecords[currentRecordIndex] || null);
      setShowManualModal(true);
      setMicState('idle');
    } else if (action === 'cancel') {
      await handleCancelAction();
    }
  }, [language, handleSaveAction, handleCancelAction, stopRecording, currentRecords, currentRecordIndex]);

  // ========== Sample selection handler (with relative dates & scripted follow-ups) ==========
  const handleSampleSelect = useCallback(async (rawSample: Sample) => {
    const now = new Date();
    const sample = resolveSampleDates(rawSample, now);
    const sampleLang: Language =
      sample.extraction.language_mix === 'benglish' ? 'benglish' : 'hinglish';
    setLanguage(sampleLang);
    const lt = LABELS[sampleLang];
    setShowSampleMenu(false);
    setSampleAnswerText('');
    setMicState('thinking');
    setStatusMessage(lt.processing);

    await new Promise((r) => setTimeout(r, 300));

    const records = sample.extraction.records;
    if (records.length === 0) {
      setMicState('speaking');
      setStatusMessage(lt.noDataFound);
      await speakText(getPhraseSpeak('no_data_found', sampleLang), sampleLang);
      setMicState('idle');
      setStatusMessage('');
      setTtsFallbackNote('');
      return;
    }

    // Run scripted follow-ups for missing required fields (up to 2) BEFORE read-back
    const updatedRecords = [...records];
    let rec = updatedRecords[0];
    let asked = 0;

    while (asked < 2) {
      const missingField = firstMissingField(rec);
      if (!missingField) break;

      const question = getFollowupQuestion(missingField, sampleLang);
      setMicState('speaking');
      setStatusMessage(question);
      await speakText(getFollowupSpeak(missingField, sampleLang), sampleLang);

      const scriptedAnswer = sample.followup_answers?.[missingField];
      if (!scriptedAnswer) {
        asked++;
        break;
      }

      setSampleAnswerText(scriptedAnswer.label);
      await new Promise((r) => setTimeout(r, 250));
      rec = applySampleFollowupAnswer(rec, missingField, scriptedAnswer, now);
      updatedRecords[0] = rec;
      asked++;
    }

    setCurrentRecords(updatedRecords);
    setCurrentRecordIndex(0);
    await promptRecordConfirmation(updatedRecords, 0, sampleLang);
  }, [promptRecordConfirmation]);

  // ========== Offline toggle handler ==========
  const handleToggleOffline = useCallback(() => {
    const lt = LABELS[language];
    setOfflineMode((prev) => {
      const next = !prev;
      if (!next) {
        setRows((currentRows) =>
          currentRows.map((r) =>
            r.status === 'Pending sync'
              ? { ...r, status: sampleMode ? 'sample' : 'complete', isNew: true }
              : r
          )
        );
        setStatusMessage(lt.syncedOnline);
      } else {
        setStatusMessage(lt.offlineOn);
      }
      return next;
    });
  }, [sampleMode, language]);

  // ========== Manual entry save ==========
  const handleManualSave = useCallback(async (record: ExtractionRecord) => {
    setShowManualModal(false);
    setEditingRecord(null);
    saveRecordRow(record);
    setStatusMessage(LABELS[language].saved);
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
      setAccessCodeError(LABELS[language].invalidAccessCode);
    }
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
    } catch (err: unknown) {
      if (err instanceof Error && err.message === 'ACCESS_CODE_REQUIRED') {
        setNeedsAccessCode(true);
      } else {
        setStatusMessage(LABELS[language].exportFailed);
      }
    }
  }, [rows, language]);

  // ========== Mic label ==========
  const micLabel = (): string => {
    if (sampleMode && micState === 'idle') return t.samplePick;
    return t.mic[micState] ?? t.mic.idle;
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
          {t.secureContextWarning}
        </div>
      )}

      {permissionDenied && (
        <div className="bg-red-100 border-b border-red-300 text-red-800 text-center py-2 text-sm">
          {t.micPermissionWarning}
        </div>
      )}

      {/* Top bar */}
      <header className="bg-white shadow-sm px-4 py-3 flex items-center justify-between flex-wrap gap-2">
        <h1 className="text-lg font-bold text-indigo-700">Bol Register</h1>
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
            {offlineMode ? t.offline : t.online}
          </button>

          {!sampleMode && (
            <button
              onClick={triggerUpload}
              className="text-xs px-2.5 py-1 rounded-full border border-gray-300 text-gray-600 hover:bg-gray-50"
              title={t.upload}
            >
              {t.upload}
            </button>
          )}

          <button
            onClick={() => { setEditingRecord(null); setShowManualModal(true); }}
            className="text-xs px-2.5 py-1 rounded-full border border-gray-300 text-gray-600 hover:bg-gray-50"
            title={t.type}
          >
            {t.type}
          </button>

          {rows.length > 0 && (
            <button
              onClick={handleExport}
              className="text-xs px-2.5 py-1 rounded-full border border-green-400 text-green-600 hover:bg-green-50"
            >
              {t.excel}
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
          Gemini key not set. Running recorded samples (not live).
        </div>
      )}

      {/* Main content — reserve bottom padding (>= mic height + 24px + dock) */}
      <main className="flex-1 overflow-auto p-4 pb-52">
        <RegisterTable rows={rows} language={language} />
      </main>

      {/* Bottom area ABOVE floating mic: read-back card, then row of equal-width buttons */}
      <div
        data-testid="bottom-action-dock"
        className="fixed bottom-28 left-1/2 -translate-x-1/2 z-40 w-full max-w-md px-4 flex flex-col items-center gap-2 pointer-events-none"
      >
        {(statusMessage || ttsFallbackNote || sampleAnswerText) && (
          <StatusMessage
            message={statusMessage}
            language={language}
            fallbackNote={ttsFallbackNote}
            sampleAnswer={sampleAnswerText}
          />
        )}

        {recError && !permissionDenied && (
          <div className="w-full bg-red-50 border border-red-200 rounded-lg shadow px-4 py-2 text-center text-sm text-red-700 pointer-events-auto">
            {recError}
          </div>
        )}

        <OnScreenButtons onAction={handleButtonAction} mode={buttonMode()} language={language} />
      </div>

      <MicButton
        state={micState}
        onClick={handleMicTap}
        label={micLabel()}
        sampleMode={sampleMode}
      />

      {showSampleMenu && (
        <SampleReplayMenu
          samples={samples}
          language={language}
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

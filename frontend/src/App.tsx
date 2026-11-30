import { useState, useEffect, useCallback, useRef } from 'react';
import {
  HealthStatus, Language, MicState, RegisterRow, Sample,
  ExtractionRecord, ExtractAPIResponse
} from './types';
import {
  APIError, fetchHealth, fetchSamples, postExtract, postCommand, postExport, setAccessCode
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
  mergeSingleFieldValue,
  applyRecordUpdateToRow,
  findTargetRowIndex,
  findRowIndexByName,
  mergeUpdateRecords,
} from './state/followup';
import {
  CommandContext,
  CommandIntent,
  abortActiveSpeechRecognition,
  isSpeechRecognitionAvailable,
  listenForLocalCommand,
} from './state/commandRecognition';
import { speak, cancelSpeech, isTTSSpeaking, getLastSpokenPrompt } from './hooks/useTTS';
import { StartRecordingOptions, useAudioRecorder } from './hooks/useAudioRecorder';
import { useUpload } from './hooks/useUpload';

import RegisterTable from './components/RegisterTable';
import MicButton from './components/MicButton';
import OnScreenButtons from './components/OnScreenButtons';
import SampleReplayMenu from './components/SampleReplayMenu';
import LanguageToggle from './components/LanguageToggle';
import StatusMessage from './components/StatusMessage';
import ManualEntryModal from './components/ManualEntryModal';
import AccessCodeModal from './components/AccessCodeModal';

function logTiming(label: string, sinceMs: number) {
  if (import.meta.env.DEV && sinceMs > 0) {
    console.debug(`[Timing] ${label}: ${Math.round(performance.now() - sinceMs)}ms`);
  }
}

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
  const [showButtons, setShowButtons] = useState(false);
  const [hasPendingRetry, setHasPendingRetry] = useState(false);

  const pendingContextRef = useRef<'extract' | 'consent' | 'confirm' | 'correct' | 'followup' | 'update_clarify'>('extract');
  const pendingFollowupFieldRef = useRef<string>('');
  const pendingUpdatePatchRef = useRef<ExtractionRecord | null>(null);
  const sameFieldRetryRef = useRef<number>(0);
  const isSpeakingRef = useRef(false);
  const isProcessingRef = useRef(false);
  const lastSpokenPromptRef = useRef('');
  const startRecordingRef = useRef<(opts?: StartRecordingOptions) => Promise<void>>(async () => {});
  const stopRecordingRef = useRef<() => void>(() => {});
  const skipNextCommandClipRef = useRef(false);
  const localCommandCancelRef = useRef<(() => void) | null>(null);
  const buttonDelayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRetryBlobRef = useRef<Blob | null>(null);

  // Dev timing markers
  const speechEndTsRef = useRef<number>(0);
  const micOpenTsRef = useRef<number>(0);
  const answerTsRef = useRef<number>(0);

  const t = LABELS[language];

  const clearCommandTimers = useCallback(() => {
    if (buttonDelayTimerRef.current) {
      clearTimeout(buttonDelayTimerRef.current);
      buttonDelayTimerRef.current = null;
    }
    if (localCommandCancelRef.current) {
      localCommandCancelRef.current();
      localCommandCancelRef.current = null;
    }
  }, []);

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
    return () => clearCommandTimers();
  }, [loadInitialData, clearCommandTimers]);

  // Clear "isNew" animation after 2 seconds
  useEffect(() => {
    const timer = setTimeout(() => {
      setRows((prev) => prev.map((r) => ({ ...r, isNew: false })));
    }, 2000);
    return () => clearTimeout(timer);
  }, [rows]);

  const sampleMode = !health?.llm_configured;

  const isMicBlocked = useCallback(
    () => isSpeakingRef.current || isProcessingRef.current || isTTSSpeaking(),
    []
  );

  const safeStartRecording = useCallback(
    async (opts?: StartRecordingOptions) => {
      if (isMicBlocked()) return;
      await startRecordingRef.current(opts);
    },
    [isMicBlocked]
  );

  const speakText = useCallback(
    async (text: string, lang: Language, isFixedPhrase = true) => {
      // Strictly abort any active SpeechRecognition & keep mic closed while audio plays
      isSpeakingRef.current = true;
      lastSpokenPromptRef.current = text;
      abortActiveSpeechRecognition();
      stopRecordingRef.current();
      if (answerTsRef.current > 0) {
        logTiming('answer -> next_prompt', answerTsRef.current);
        answerTsRef.current = 0;
      }
      try {
        const res = await speak(text, lang, setTtsFallbackNote, {
          ttsConfigured: Boolean(health?.tts_configured),
          sampleMode,
          clipManifest,
          isFixedPhrase,
          onEnded: () => {
            speechEndTsRef.current = performance.now();
          },
        });
        speechEndTsRef.current = performance.now();
        return res;
      } finally {
        isSpeakingRef.current = false;
      }
    },
    [health?.tts_configured, sampleMode, clipManifest]
  );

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

  const promptRecordConfirmationRef = useRef<
    (records: ExtractionRecord[], idx: number, langOverride?: Language) => Promise<void>
  >(async () => {});

  const advanceOrFinishRecords = useCallback(async (
    records: ExtractionRecord[],
    currentIdx: number,
    langOverride?: Language
  ) => {
    const nextIdx = currentIdx + 1;
    if (nextIdx < records.length) {
      setCurrentRecordIndex(nextIdx);
      await promptRecordConfirmationRef.current(records, nextIdx, langOverride);
    } else {
      setCurrentRecords([]);
      setCurrentRecordIndex(0);
      setFollowupCount(0);
      setShowButtons(false);
      setMicState('idle');
    }
  }, []);

  const handleSaveAction = useCallback(async () => {
    clearCommandTimers();
    setShowButtons(false);
    const rec = currentRecords[currentRecordIndex];
    if (rec) {
      saveRecordRow(rec);
      setStatusMessage(offlineMode ? LABELS[language].savedOffline : LABELS[language].saved);
      setTtsFallbackNote('');
      setSampleAnswerText('');
      await speakText(getPhraseSpeak(offlineMode ? 'saved_offline' : 'saved', language), language);
      await advanceOrFinishRecords(currentRecords, currentRecordIndex);
    } else {
      setMicState('idle');
    }
  }, [clearCommandTimers, currentRecords, currentRecordIndex, saveRecordRow, offlineMode, language, speakText, advanceOrFinishRecords]);

  const handleCancelAction = useCallback(async () => {
    clearCommandTimers();
    setShowButtons(false);
    setStatusMessage(LABELS[language].cancelled);
    setTtsFallbackNote('');
    setSampleAnswerText('');
    await advanceOrFinishRecords(currentRecords, currentRecordIndex);
  }, [clearCommandTimers, language, currentRecords, currentRecordIndex, advanceOrFinishRecords]);

  // Apply a recognised command intent (either from local SpeechRecognition or /api/command)
  const applyCommandIntent = useCallback(async (
    intent: CommandIntent,
    context: CommandContext,
    lang: Language
  ) => {
    const lt = LABELS[lang];
    answerTsRef.current = performance.now();
    clearCommandTimers();

    if (context === 'consent') {
      if (intent === 'yes') {
        setConsentGiven(true);
        setShowButtons(false);
        setMicState('idle');
        setStatusMessage(lt.consentYesFeedback);
      } else if (intent === 'no') {
        setConsentGiven(false);
        setShowButtons(false);
        setMicState('idle');
        setStatusMessage(lt.consentNoFeedback);
      } else {
        setShowButtons(true);
        setMicState('consent');
      }
      return;
    }

    // confirm context
    if (intent === 'save') {
      await handleSaveAction();
    } else if (intent === 'change') {
      setShowButtons(false);
      setStatusMessage(lt.askChange);
      await speakText(getPhraseSpeak('ask_change', lang), lang);
      setEditingRecord(currentRecords[currentRecordIndex] || null);
      setShowManualModal(true);
      setMicState('idle');
    } else if (intent === 'cancel') {
      await handleCancelAction();
    } else {
      setShowButtons(true);
      setMicState('confirm');
      setStatusMessage(`${lt.save} / ${lt.change} / ${lt.cancel}`);
    }
  }, [clearCommandTimers, handleSaveAction, handleCancelAction, speakText, currentRecords, currentRecordIndex]);

  // Voice-first command listening:
  // 1) Wait 200ms after TTS ends so speaker audio never clips/triggers mic
  // 2) Keep touch buttons hidden until 3.5s after TTS finishes (immediately in sample mode)
  // 3) Run SpeechRecognition first; if nomatch/no-speech/timeout (3.5s), record ~2.5s clip for /api/command
  const startCommandListening = useCallback(async (context: CommandContext, lang: Language) => {
    clearCommandTimers();
    pendingContextRef.current = context;

    if (sampleMode) {
      setShowButtons(true);
      setMicState(context);
      return;
    }

    setShowButtons(false);
    buttonDelayTimerRef.current = setTimeout(() => {
      setShowButtons(true);
    }, 3500);

    // 250ms post-TTS buffer before opening mic / SpeechRecognition
    await new Promise((r) => setTimeout(r, 250));
    if (pendingContextRef.current !== context || isMicBlocked()) return;

    const srAvailable = isSpeechRecognitionAvailable();
    micOpenTsRef.current = performance.now();
    logTiming('speech_end -> mic_open', speechEndTsRef.current);

    if (srAvailable) {
      setMicState('listening');
      const local = listenForLocalCommand(lang, context, 3500, {
        lastSpokenPrompt: lastSpokenPromptRef.current || getLastSpokenPrompt(),
        isBlocked: isMicBlocked,
      });
      localCommandCancelRef.current = local.cancel;
      const localIntent = await local.promise;
      if (localIntent !== 'other') {
        logTiming('mic_open -> answer (local)', micOpenTsRef.current);
        await applyCommandIntent(localIntent, context, lang);
        return;
      }
      // SpeechRecognition fired nomatch / no-speech / 3.5s timeout -> stop & record ~2.5s clip for /api/command
      local.cancel();
      if (pendingContextRef.current !== context || isMicBlocked()) return;
      setShowButtons(true);
      skipNextCommandClipRef.current = false;
      setMicState('listening');
      await safeStartRecording({ silenceMs: 1000, maxDurationMs: 2500 });
      return;
    }

    // SpeechRecognition unavailable -> record ~2.5s clip for /api/command
    skipNextCommandClipRef.current = false;
    setMicState('listening');
    await safeStartRecording({ silenceMs: 1000, maxDurationMs: 2500 });
  }, [clearCommandTimers, sampleMode, applyCommandIntent, isMicBlocked, safeStartRecording]);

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
      setShowButtons(false);
      setMicState('idle');
      return;
    }

    const plausibilityFlags = checkPlausibilityClient(rec);
    const allUncertain = Array.from(new Set([...(rec.uncertain_fields || []), ...plausibilityFlags]));
    const hasUncertain = allUncertain.length > 0;

    const formattedReadback = buildReadbackFromRecord(rec, lang);
    const speakReadback = buildReadbackSpeakText(rec, lang);
    const prefix = records.length > 1 ? `(${idx + 1}/${records.length}) ` : '';
    const displayMessage = hasUncertain
      ? `${prefix}${formattedReadback} [${allUncertain.join(', ')}]`
      : `${prefix}${formattedReadback}`;

    setSampleAnswerText('');
    pendingContextRef.current = 'confirm';
    setShowButtons(false);
    setMicState('speaking');
    setStatusMessage(displayMessage);
    await speakText(speakReadback, lang, false);

    await startCommandListening('confirm', lang);
  }, [language, speakText, startCommandListening]);

  promptRecordConfirmationRef.current = promptRecordConfirmation;

  // Retry 503 and 429 once after 1 s
  const postExtractWithRetry = useCallback(async (
    blob: Blob,
    lang: string,
    today: string,
    options?: { expectedField?: string; beneficiaryName?: string }
  ) => {
    try {
      return await postExtract(blob, lang, today, options);
    } catch (err: unknown) {
      if (err instanceof APIError && (err.status === 503 || err.status === 429)) {
        await new Promise((r) => setTimeout(r, 1000));
        return await postExtract(blob, lang, today, options);
      }
      throw err;
    }
  }, []);

  // ========== Audio recording handler ==========
  const handleRecordingComplete = useCallback(async (blob: Blob) => {
    const context = pendingContextRef.current;
    const today = new Date().toISOString().split('T')[0];
    const lt = LABELS[language];

    if (context === 'consent' || context === 'confirm') {
      if (skipNextCommandClipRef.current) {
        skipNextCommandClipRef.current = false;
        return;
      }
      isProcessingRef.current = true;
      abortActiveSpeechRecognition();
      stopRecordingRef.current();
      setMicState('thinking');
      try {
        const result = await postCommand(blob, language, context);
        isProcessingRef.current = false;
        logTiming('mic_open -> answer (server)', micOpenTsRef.current);
        await applyCommandIntent(result.intent, context, language);
      } catch (err: unknown) {
        isProcessingRef.current = false;
        if (err instanceof Error && err.message === 'ACCESS_CODE_REQUIRED') {
          setNeedsAccessCode(true);
        }
        // On /api/command failure: show buttons at once, never queue a command
        clearCommandTimers();
        setShowButtons(true);
        setMicState(context);
      }
      return;
    }

    // Extract, followup, or update_clarify
    logTiming('mic_open -> answer (note)', micOpenTsRef.current);
    answerTsRef.current = performance.now();
    isProcessingRef.current = true;
    abortActiveSpeechRecognition();
    stopRecordingRef.current();
    setMicState('thinking');
    setStatusMessage(lt.processing);
    setHasPendingRetry(false);

    const getUpdateClarifyPrompt = (lang: Language) =>
      lang === 'benglish'
        ? {
            display: 'Kon beneficiary-r row update korte hobe ar ki bodlate hobe?',
            speak: 'কোন বেনিফিশিয়ারির রো আপডেট করতে হবে আর কী বদলাতে হবে?',
          }
        : {
            display: 'Kis beneficiary ki row update karni hai aur kya badalna hai?',
            speak: 'Kis beneficiary ki row update karni hai aur kya badalna hai?',
          };

    const getNotFoundPrompt = (lang: Language) =>
      lang === 'benglish'
        ? {
            display: 'Ei naamer kono entry paoa jayni',
            speak: 'এই নামের কোনো এন্ট্রি পাওয়া যায়নি',
          }
        : {
            display: 'Is naam ki koi entry nahi mili',
            speak: 'Is naam ki koi entry nahi mili',
          };

    try {
      if (context === 'update_clarify') {
        let response: ExtractAPIResponse;
        try {
          response = await postExtractWithRetry(blob, language, today);
        } finally {
          isProcessingRef.current = false;
        }
        pendingRetryBlobRef.current = null;

        const detectedLang = response.detected_language;
        const effectiveLang: Language =
          detectedLang === 'benglish' || detectedLang === 'hinglish' ? detectedLang : language;
        if (effectiveLang !== language) {
          setLanguage(effectiveLang);
        }
        const effLt = LABELS[effectiveLang];

        if (response.records.length === 0) {
          pendingUpdatePatchRef.current = null;
          setMicState('speaking');
          setStatusMessage(effLt.retryAudio);
          await speakText(getPhraseSpeak('retry_audio', effectiveLang), effectiveLang);
          setMicState('idle');
          return;
        }

        const mergedPatch = mergeUpdateRecords(pendingUpdatePatchRef.current, response.records[0]);
        if (!mergedPatch.beneficiary_name?.trim()) {
          pendingUpdatePatchRef.current = mergedPatch;
          const clarify = getUpdateClarifyPrompt(effectiveLang);
          pendingContextRef.current = 'update_clarify';
          setMicState('speaking');
          setStatusMessage(clarify.display);
          await speakText(clarify.speak, effectiveLang, false);
          await new Promise((r) => setTimeout(r, 250));
          if (isMicBlocked()) return;
          setMicState('listening');
          setStatusMessage(effLt.answerPrompt);
          await safeStartRecording({ silenceMs: 2000, maxDurationMs: 30000 });
          return;
        }

        const targetIdx = findRowIndexByName(rows, mergedPatch.beneficiary_name);
        pendingUpdatePatchRef.current = null;
        if (targetIdx === -1) {
          const notFound = getNotFoundPrompt(effectiveLang);
          setMicState('speaking');
          setStatusMessage(notFound.display);
          await speakText(notFound.speak, effectiveLang, false);
          setMicState('idle');
          return;
        }

        setRows((prev) =>
          prev.map((r, idx) => (idx === targetIdx ? applyRecordUpdateToRow(r, mergedPatch) : r))
        );
        setMicState('speaking');
        setStatusMessage(effLt.saved);
        await speakText(getPhraseSpeak('saved', effectiveLang), effectiveLang);
        setMicState('idle');
        return;
      }

      if (context === 'followup') {
        const currentRec = currentRecords[currentRecordIndex];
        const expectedField = pendingFollowupFieldRef.current;
        let response: ExtractAPIResponse;
        try {
          response = await postExtractWithRetry(blob, language, today, {
            expectedField,
            beneficiaryName: currentRec?.beneficiary_name || '',
          });
        } finally {
          isProcessingRef.current = false;
        }
        pendingRetryBlobRef.current = null;

        const extractedVal =
          response.field === expectedField
            ? response.value
            : (response.records?.[0]?.[expectedField as keyof ExtractionRecord] as string | number | null | undefined);

        if (extractedVal === null || extractedVal === undefined || extractedVal === '') {
          // Answer could not be parsed: ask same question once more, then save as Incomplete
          if (sameFieldRetryRef.current < 1) {
            sameFieldRetryRef.current += 1;
            const question = getFollowupQuestion(expectedField, language);
            setMicState('speaking');
            setStatusMessage(question);
            await speakText(getFollowupSpeak(expectedField, language), language);
            await new Promise((r) => setTimeout(r, 250));
            if (isMicBlocked()) return;
            pendingContextRef.current = 'followup';
            micOpenTsRef.current = performance.now();
            logTiming('speech_end -> mic_open', speechEndTsRef.current);
            setMicState('listening');
            setStatusMessage(lt.answerPrompt);
            await safeStartRecording({ silenceMs: 2000, maxDurationMs: 30000 });
            return;
          }

          sameFieldRetryRef.current = 0;
          const highlightedRec: ExtractionRecord = {
            ...currentRec,
            uncertain_fields: Array.from(new Set([...(currentRec.uncertain_fields || []), expectedField])),
          };
          saveRecordRow(highlightedRec, offlineMode ? 'Pending sync' : 'Incomplete');
          setCurrentRecords([]);
          setFollowupCount(0);
          setMicState('idle');
          setStatusMessage(lt.incompleteSaved);
          return;
        }

        sameFieldRetryRef.current = 0;
        const merged = mergeSingleFieldValue(currentRec, expectedField, extractedVal);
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
          await new Promise((r) => setTimeout(r, 250));
          if (isMicBlocked()) return;
          pendingContextRef.current = 'followup';
          micOpenTsRef.current = performance.now();
          logTiming('speech_end -> mic_open', speechEndTsRef.current);
          setMicState('listening');
          setStatusMessage(lt.answerPrompt);
          await safeStartRecording({ silenceMs: 2000, maxDurationMs: 30000 });
          return;
        }

        if (nextMissing && followupCount >= 2) {
          const highlightedRec: ExtractionRecord = {
            ...merged,
            uncertain_fields: Array.from(new Set([...(merged.uncertain_fields || []), nextMissing])),
          };
          saveRecordRow(highlightedRec, offlineMode ? 'Pending sync' : 'Incomplete');
          setCurrentRecords([]);
          setFollowupCount(0);
          setMicState('idle');
          setStatusMessage(lt.incompleteSaved);
          return;
        }

        await promptRecordConfirmation(updatedRecords, currentRecordIndex);
        return;
      }

      let response: ExtractAPIResponse;
      try {
        response = await postExtractWithRetry(blob, language, today);
      } finally {
        isProcessingRef.current = false;
      }
      pendingRetryBlobRef.current = null;

      // Auto-switch between Hinglish and Benglish based on detected spoken language
      const detectedLang = response.detected_language;
      const effectiveLang: Language =
        detectedLang === 'benglish' || detectedLang === 'hinglish' ? detectedLang : language;
      if (effectiveLang !== language) {
        setLanguage(effectiveLang);
      }
      const effLt = LABELS[effectiveLang];

      if (response.records.length === 0) {
        const nextRetry = emptyRetryCount + 1;
        if (nextRetry <= 2) {
          setEmptyRetryCount(nextRetry);
          setMicState('speaking');
          setStatusMessage(effLt.retryAudio);
          await speakText(getPhraseSpeak('retry_audio', effectiveLang), effectiveLang);
          setMicState('idle');
        } else {
          setEmptyRetryCount(0);
          setMicState('idle');
          setEditingRecord(null);
          setShowManualModal(true);
          setStatusMessage(effLt.typeInRegister);
        }
        return;
      }

      setEmptyRetryCount(0);

      // Spoken row updates (only when is_update is true)
      const firstRec = response.records[0];
      const isRowUpdate =
        response.records.length === 1 &&
        Boolean(firstRec.is_update) &&
        rows.length > 0;

      if (isRowUpdate) {
        const hasNamedTarget = Boolean(firstRec.beneficiary_name?.trim());
        if (hasNamedTarget) {
          const targetIdx = findRowIndexByName(rows, firstRec.beneficiary_name!);
          if (targetIdx === -1) {
            const notFound = getNotFoundPrompt(effectiveLang);
            setMicState('speaking');
            setStatusMessage(notFound.display);
            await speakText(notFound.speak, effectiveLang, false);
            setMicState('idle');
            return;
          }
          setRows((prev) =>
            prev.map((r, idx) => (idx === targetIdx ? applyRecordUpdateToRow(r, firstRec) : r))
          );
          setMicState('speaking');
          setStatusMessage(effLt.saved);
          await speakText(getPhraseSpeak('saved', effectiveLang), effectiveLang);
          setMicState('idle');
          return;
        }

        // Check if target_hint points to a row whose name is empty
        const hintIdx = findTargetRowIndex(rows, firstRec);
        const targetHasEmptyName =
          hintIdx !== -1 &&
          Boolean(firstRec.target_hint?.trim()) &&
          (!rows[hintIdx].name || rows[hintIdx].name === '-');

        if (targetHasEmptyName) {
          setRows((prev) =>
            prev.map((r, idx) => (idx === hintIdx ? applyRecordUpdateToRow(r, firstRec) : r))
          );
          setMicState('speaking');
          setStatusMessage(effLt.saved);
          await speakText(getPhraseSpeak('saved', effectiveLang), effectiveLang);
          setMicState('idle');
          return;
        }

        // Missing target beneficiary_name -> store partial patch & ask user which row to update
        pendingUpdatePatchRef.current = firstRec;
        const clarify = getUpdateClarifyPrompt(effectiveLang);
        pendingContextRef.current = 'update_clarify';
        setMicState('speaking');
        setStatusMessage(clarify.display);
        await speakText(clarify.speak, effectiveLang, false);
        await new Promise((r) => setTimeout(r, 250));
        if (isMicBlocked()) return;
        setMicState('listening');
        setStatusMessage(effLt.answerPrompt);
        await safeStartRecording({ silenceMs: 2000, maxDurationMs: 30000 });
        return;
      }

      const flaggedRecords = response.records.map((rec, idx) => {
        const pFlags = response.plausibility_flags?.[String(idx)] || [];
        return {
          ...rec,
          uncertain_fields: Array.from(new Set([...(rec.uncertain_fields || []), ...pFlags])),
        };
      });

      setCurrentRecords(flaggedRecords);
      setCurrentRecordIndex(0);
      sameFieldRetryRef.current = 0;

      const missingField = firstMissingField(flaggedRecords[0]);
      if (missingField) {
        const question = getFollowupQuestion(missingField, effectiveLang);
        setFollowupCount(1);
        pendingFollowupFieldRef.current = missingField;
        setMicState('speaking');
        setStatusMessage(question);
        await speakText(getFollowupSpeak(missingField, effectiveLang), effectiveLang);
        await new Promise((r) => setTimeout(r, 250));
        if (isMicBlocked()) return;
        pendingContextRef.current = 'followup';
        micOpenTsRef.current = performance.now();
        logTiming('speech_end -> mic_open', speechEndTsRef.current);
        setMicState('listening');
        setStatusMessage(effLt.answerPrompt);
        await safeStartRecording({ silenceMs: 2000, maxDurationMs: 30000 });
        return;
      }

      await promptRecordConfirmation(flaggedRecords, 0, effectiveLang);
    } catch (err: unknown) {
      isProcessingRef.current = false;
      if (err instanceof Error && err.message === 'ACCESS_CODE_REQUIRED') {
        setNeedsAccessCode(true);
        setMicState('idle');
        return;
      }
      pendingRetryBlobRef.current = blob;
      setHasPendingRetry(true);
      setMicState('error');
      if (err instanceof APIError && err.isNetworkError) {
        setStatusMessage(lt.networkQueued);
      } else if (err instanceof APIError && (err.status === 503 || err.status === 429)) {
        setStatusMessage(lt.serviceBusy);
      } else {
        setStatusMessage(lt.serviceBusy);
      }
    }
  }, [
    language, emptyRetryCount, followupCount, offlineMode, rows,
    currentRecords, currentRecordIndex, applyCommandIntent, clearCommandTimers,
    postExtractWithRetry, promptRecordConfirmation, saveRecordRow, speakText,
    isMicBlocked, safeStartRecording,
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
    if (isMicBlocked()) {
      return;
    }

    if (micState === 'idle') {
      if (!consentGiven) {
        pendingContextRef.current = 'consent';
        setShowButtons(false);
        setMicState('speaking');
        setStatusMessage(t.consentPrompt);
        speakText(getPhraseSpeak('consent', language), language).then(() => {
          void startCommandListening('consent', language);
        });
      } else {
        pendingContextRef.current = 'extract';
        setFollowupCount(0);
        micOpenTsRef.current = performance.now();
        startRecording({ silenceMs: 2000, maxDurationMs: 30000 });
        setMicState('listening');
        setStatusMessage(t.speakPrompt);
      }
    } else if (micState === 'followup') {
      pendingContextRef.current = 'followup';
      micOpenTsRef.current = performance.now();
      startRecording({ silenceMs: 2000, maxDurationMs: 30000 });
      setMicState('listening');
    } else if (micState === 'confirm' || micState === 'consent') {
      void startCommandListening(micState, language);
    } else if (micState === 'listening') {
      stopRecording();
    } else if (micState === 'error') {
      if (pendingRetryBlobRef.current) {
        const retryBlob = pendingRetryBlobRef.current;
        void handleRecordingComplete(retryBlob);
      } else {
        setMicState('idle');
        setStatusMessage('');
        setTtsFallbackNote('');
        setSampleAnswerText('');
      }
    }
  }, [
    micState, sampleMode, consentGiven, t, language,
    speakText, startCommandListening, startRecording, stopRecording, handleRecordingComplete,
  ]);

  // ========== On-screen button handler ==========
  const handleButtonAction = useCallback(async (action: 'yes' | 'no' | 'save' | 'change' | 'cancel') => {
    cancelSpeech();
    clearCommandTimers();
    skipNextCommandClipRef.current = true;
    stopRecording();
    const lt = LABELS[language];

    if (action === 'yes') {
      setConsentGiven(true);
      setShowButtons(false);
      setMicState('idle');
      setStatusMessage(lt.consentYesFeedback);
    } else if (action === 'no') {
      setConsentGiven(false);
      setShowButtons(false);
      setMicState('idle');
      setStatusMessage(lt.consentNoFeedback);
    } else if (action === 'save') {
      await handleSaveAction();
    } else if (action === 'change') {
      setShowButtons(false);
      setStatusMessage(lt.askChange);
      await speakText(getPhraseSpeak('ask_change', language), language);
      setEditingRecord(currentRecords[currentRecordIndex] || null);
      setShowManualModal(true);
      setMicState('idle');
    } else if (action === 'cancel') {
      await handleCancelAction();
    }
  }, [language, clearCommandTimers, handleSaveAction, handleCancelAction, stopRecording, currentRecords, currentRecordIndex, speakText]);

  // ========== Sample selection handler (with relative dates & scripted follow-ups) ==========
  const handleSampleSelect = useCallback(async (rawSample: Sample) => {
    const now = new Date();
    const sample = resolveSampleDates(rawSample, now);
    const sampleLang: Language =
      sample.extraction.language_mix === 'benglish' ? 'benglish' : 'hinglish';
    setLanguage(sampleLang);
    const lt = LABELS[sampleLang];
    setShowSampleMenu(false);
    setShowButtons(false);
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
  }, [promptRecordConfirmation, speakText]);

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
    if (!showButtons) return 'hidden';
    if (
      micState === 'consent' ||
      (pendingContextRef.current === 'consent' && (micState === 'speaking' || micState === 'listening'))
    ) {
      return 'consent';
    }
    if (
      micState === 'confirm' ||
      (pendingContextRef.current === 'confirm' && (micState === 'speaking' || micState === 'listening'))
    ) {
      return 'confirm';
    }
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

      {/* Bottom area ABOVE floating mic */}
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

        {hasPendingRetry && micState === 'error' && (
          <button
            type="button"
            onClick={() => {
              const b = pendingRetryBlobRef.current;
              if (b) void handleRecordingComplete(b);
            }}
            className="pointer-events-auto px-4 py-1.5 rounded-full bg-amber-600 text-white text-xs font-medium shadow hover:bg-amber-700"
          >
            {t.retryLabel}
          </button>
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

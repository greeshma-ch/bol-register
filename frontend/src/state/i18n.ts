import { Language, MicState } from '../types';
import ttsPhrases from '../tts_phrases.json';

export interface LanguageLabels {
  // Confirmation & consent buttons (Roman script matching spoken commands)
  save: string;
  change: string;
  cancel: string;
  yes: string;
  no: string;
  // Top bar & actions
  online: string;
  offline: string;
  upload: string;
  type: string;
  excel: string;
  languageName: string;
  // Mic labels (never repeat read-back text)
  samplePick: string;
  mic: Record<MicState, string>;
  // Messages & table
  emptyTable: string;
  consentPrompt: string;
  consentYesFeedback: string;
  consentNoFeedback: string;
  processing: string;
  saved: string;
  savedOffline: string;
  cancelled: string;
  askChange: string;
  noDataFound: string;
  retryAudio: string;
  typeInRegister: string;
  incompleteSaved: string;
  networkQueued: string;
  serviceBusy: string;
  retryLabel: string;
  syncedOnline: string;
  offlineOn: string;
  speakPrompt: string;
  answerPrompt: string;
  closingQuestion: string;
  noVoiceNote: string;
  // Sample replay & sample answer bubble
  sampleReplayTitle: string;
  sampleReplaySubtitle: string;
  sampleAnswerPrefix: string;
  // Manual entry modal (Roman script)
  manualModalTitle: string;
  fieldName: string;
  fieldCategory: string;
  fieldPregMonth: string;
  fieldAgeMonths: string;
  fieldWeight: string;
  fieldNextVisit: string;
  catPregnant: string;
  catLactating: string;
  catChild: string;
  catAdolescent: string;
  // Warnings & errors (Roman script)
  secureContextWarning: string;
  micPermissionWarning: string;
  invalidAccessCode: string;
  exportFailed: string;
}

export const LABELS: Record<Language, LanguageLabels> = {
  hinglish: {
    save: 'Save karo',
    change: 'Badlo',
    cancel: 'Cancel',
    yes: 'Haan',
    no: 'Na',
    online: 'Online',
    offline: 'Offline',
    upload: 'Upload',
    type: 'Type',
    excel: 'Excel',
    languageName: 'Hinglish',
    samplePick: 'Sample chunen',
    mic: {
      idle: 'Boliye',
      consent: 'Sahmati...',
      listening: 'Sun raha...',
      thinking: 'Soch raha...',
      speaking: 'Bol raha...',
      followup: 'Jawab dijiye',
      confirm: 'Confirm karein',
      error: 'Error',
    },
    emptyTable: 'Koi entry nahi — mic dabakar boliye',
    consentPrompt: ttsPhrases.hinglish.consent.display,
    consentYesFeedback: 'Dhanyavaad. Ab boliye.',
    consentNoFeedback: 'Theek hai, kuch record nahi kiya.',
    processing: 'Sun liya, process ho raha...',
    saved: ttsPhrases.hinglish.saved.display,
    savedOffline: ttsPhrases.hinglish.saved_offline.display,
    cancelled: ttsPhrases.hinglish.cancelled.display,
    askChange: ttsPhrases.hinglish.ask_change.display,
    noDataFound: ttsPhrases.hinglish.no_data_found.display,
    retryAudio: ttsPhrases.hinglish.retry_audio.display,
    typeInRegister: 'Register mein type karein.',
    incompleteSaved: 'Incomplete entry save ki gayi.',
    networkQueued: 'Network nahi, entry queued.',
    serviceBusy: 'Service busy. Dobara try karein.',
    retryLabel: 'Retry',
    syncedOnline: 'Pending entries sync ho gayin!',
    offlineOn: 'Offline mode ON (simulated)',
    speakPrompt: 'Boliye...',
    answerPrompt: 'Jawab dijiye...',
    closingQuestion: ttsPhrases.hinglish.closing_question.display,
    noVoiceNote: 'Hindi voice nahi mili — Roman text dikhaya ja raha hai.',
    sampleReplayTitle: 'Replay Sample',
    sampleReplaySubtitle: 'Key not set. Pick a sample to see the flow.',
    sampleAnswerPrefix: 'Sample answer',
    manualModalTitle: 'Register mein type karein',
    fieldName: 'Name',
    fieldCategory: 'Category',
    fieldPregMonth: 'Pregnancy Month',
    fieldAgeMonths: 'Age (months)',
    fieldWeight: 'Weight (kg)',
    fieldNextVisit: 'Next Visit Date',
    catPregnant: 'Pregnant Woman',
    catLactating: 'Lactating Mother',
    catChild: 'Child < 6 Years',
    catAdolescent: 'Adolescent Girl',
    secureContextWarning: 'Mic ki permission dijiye — secure context (HTTPS ya localhost) chahiye.',
    micPermissionWarning: 'Mic ki permission dijiye.',
    invalidAccessCode: 'Galat access code. Dobara try karein.',
    exportFailed: 'Export failed.',
  },
  benglish: {
    save: 'Save korun',
    change: 'Bodlan',
    cancel: 'Batil',
    yes: 'Haan',
    no: 'Na',
    online: 'Online',
    offline: 'Offline',
    upload: 'Upload',
    type: 'Type',
    excel: 'Excel',
    languageName: 'Benglish',
    samplePick: 'Sample bachhun',
    mic: {
      idle: 'Bolun',
      consent: 'Shommoti...',
      listening: 'Shunchhi...',
      thinking: 'Bhabchhi...',
      speaking: 'Bolchhi...',
      followup: 'Uttor din',
      confirm: 'Confirm korun',
      error: 'Error',
    },
    emptyTable: 'Kono entry nei — mic tipe bolun',
    consentPrompt: ttsPhrases.benglish.consent.display,
    consentYesFeedback: 'Dhonyobad. Ebar bolun.',
    consentNoFeedback: 'Thik ache, kichhu record kora hoy ni.',
    processing: 'Shunechhi, process hochhe...',
    saved: ttsPhrases.benglish.saved.display,
    savedOffline: ttsPhrases.benglish.saved_offline.display,
    cancelled: ttsPhrases.benglish.cancelled.display,
    askChange: ttsPhrases.benglish.ask_change.display,
    noDataFound: ttsPhrases.benglish.no_data_found.display,
    retryAudio: ttsPhrases.benglish.retry_audio.display,
    typeInRegister: 'Register-e type korun.',
    incompleteSaved: 'Incomplete entry save kora hoyeche.',
    networkQueued: 'Network nei, entry queued.',
    serviceBusy: 'Service busy. Abar try korun.',
    retryLabel: 'Retry',
    syncedOnline: 'Pending entries sync hoyeche!',
    offlineOn: 'Offline mode ON (simulated)',
    speakPrompt: 'Bolun...',
    answerPrompt: 'Uttor din...',
    closingQuestion: ttsPhrases.benglish.closing_question.display,
    noVoiceNote: 'Bengali voice paowa jay ni — Roman text dekhano hochhe.',
    sampleReplayTitle: 'Replay Sample',
    sampleReplaySubtitle: 'Key not set. Flow dekhte ekta sample bachhun.',
    sampleAnswerPrefix: 'Sample answer',
    manualModalTitle: 'Register-e type korun',
    fieldName: 'Name',
    fieldCategory: 'Category',
    fieldPregMonth: 'Pregnancy Month',
    fieldAgeMonths: 'Age (months)',
    fieldWeight: 'Ojon (kg)',
    fieldNextVisit: 'Porer Visit Date',
    catPregnant: 'Pregnant Woman',
    catLactating: 'Lactating Mother',
    catChild: 'Child < 6 Years',
    catAdolescent: 'Adolescent Girl',
    secureContextWarning: 'Mic er permission din — secure context (HTTPS ba localhost) lagbe.',
    micPermissionWarning: 'Mic er permission din.',
    invalidAccessCode: 'Bhul access code. Abar try korun.',
    exportFailed: 'Export failed.',
  },
};

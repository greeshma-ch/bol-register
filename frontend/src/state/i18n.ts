import { Language, MicState } from '../types';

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
  // Mic labels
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
  syncedOnline: string;
  offlineOn: string;
  speakPrompt: string;
  answerPrompt: string;
  closingQuestion: string;
  noVoiceNote: string;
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
      confirm: 'Theek hai?',
      error: 'Error',
    },
    emptyTable: 'Koi entry nahi — mic dabakar boliye',
    consentPrompt: 'Parivar ki sahmati mili? Haan ya na boliye.',
    consentYesFeedback: 'Dhanyavaad. Ab boliye.',
    consentNoFeedback: 'Theek hai, kuch record nahi kiya.',
    processing: 'Sun liya, process ho raha...',
    saved: 'Entry save ho gayi!',
    savedOffline: 'Offline mode, entry queued.',
    cancelled: 'Entry cancel ki gayi.',
    askChange: 'Kya badlana hai?',
    noDataFound: 'Register ke liye kuch nahi mila.',
    retryAudio: 'Awaaz saaf nahi aayi, ek baar phir boliye.',
    typeInRegister: 'Register mein type karein.',
    incompleteSaved: 'Incomplete entry save ki gayi.',
    networkQueued: 'Network nahi, entry queued.',
    syncedOnline: 'Pending entries sync ho gayin!',
    offlineOn: 'Offline mode ON (simulated)',
    speakPrompt: 'Boliye...',
    answerPrompt: 'Jawab dijiye...',
    closingQuestion: 'Theek hai?',
    noVoiceNote: 'Hindi voice nahi mili — Roman text dikhaya ja raha hai.',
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
      confirm: 'Thik ache?',
      error: 'Error',
    },
    emptyTable: 'Kono entry nei — mic tipe bolun',
    consentPrompt: 'Poribaar er shommoti peyechen? Haan ba na bolun.',
    consentYesFeedback: 'Dhonyobad. Ebar bolun.',
    consentNoFeedback: 'Thik ache, kichhu record kora hoy ni.',
    processing: 'Shunechhi, process hochhe...',
    saved: 'Entry save hoye geche!',
    savedOffline: 'Offline mode, entry queued.',
    cancelled: 'Entry batil kora hoyeche.',
    askChange: 'Ki bodlate hobe?',
    noDataFound: 'Register er jonyo kichhu paowa jay ni.',
    retryAudio: 'Awaaj porishkar shona gelo na, abar bolun.',
    typeInRegister: 'Register-e type korun.',
    incompleteSaved: 'Incomplete entry save kora hoyeche.',
    networkQueued: 'Network nei, entry queued.',
    syncedOnline: 'Pending entries sync hoyeche!',
    offlineOn: 'Offline mode ON (simulated)',
    speakPrompt: 'Bolun...',
    answerPrompt: 'Uttor din...',
    closingQuestion: 'Thik ache?',
    noVoiceNote: 'Bengali voice paowa jay ni — Roman text dekhano hochhe.',
  },
};

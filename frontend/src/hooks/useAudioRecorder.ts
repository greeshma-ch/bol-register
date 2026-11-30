import { useRef, useCallback, useState } from 'react';

const SILENCE_THRESHOLD = 0.01; // RMS below this = silence
const DEFAULT_SILENCE_MS = 2000; // 2 seconds for notes
const DEFAULT_MAX_DURATION_MS = 30000; // 30 seconds max

export interface StartRecordingOptions {
  silenceMs?: number;
  maxDurationMs?: number;
}

interface UseAudioRecorderReturn {
  isRecording: boolean;
  startRecording: (options?: StartRecordingOptions) => Promise<void>;
  stopRecording: () => void;
  error: string | null;
  permissionDenied: boolean;
}

export function useAudioRecorder(
  onRecordingComplete: (blob: Blob) => void
): UseAudioRecorderReturn {
  const [isRecording, setIsRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [permissionDenied, setPermissionDenied] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const silenceStartRef = useRef<number | null>(null);
  const recordingStartRef = useRef<number>(0);
  const silenceMsRef = useRef<number>(DEFAULT_SILENCE_MS);
  const maxDurationMsRef = useRef<number>(DEFAULT_MAX_DURATION_MS);
  const rafRef = useRef<number | null>(null);
  const maxTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cleanup = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (maxTimerRef.current) {
      clearTimeout(maxTimerRef.current);
      maxTimerRef.current = null;
    }
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    analyserRef.current = null;
    mediaRecorderRef.current = null;
    setIsRecording(false);
  }, []);

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    }
    cleanup();
  }, [cleanup]);

  const checkSilence = useCallback(() => {
    if (!analyserRef.current || !mediaRecorderRef.current) return;
    if (mediaRecorderRef.current.state !== 'recording') return;

    const analyser = analyserRef.current;
    const dataArray = new Float32Array(analyser.fftSize);
    analyser.getFloatTimeDomainData(dataArray);

    // Calculate RMS
    let sum = 0;
    for (let i = 0; i < dataArray.length; i++) {
      sum += dataArray[i] * dataArray[i];
    }
    const rms = Math.sqrt(sum / dataArray.length);

    const now = Date.now();

    if (rms < SILENCE_THRESHOLD) {
      if (silenceStartRef.current === null) {
        silenceStartRef.current = now;
      } else if (now - silenceStartRef.current >= silenceMsRef.current) {
        // Silence threshold reached — auto-stop
        stopRecording();
        return;
      }
    } else {
      silenceStartRef.current = null;
    }

    // Check max duration
    if (now - recordingStartRef.current >= maxDurationMsRef.current) {
      stopRecording();
      return;
    }

    rafRef.current = requestAnimationFrame(checkSilence);
  }, [stopRecording]);

  const startRecording = useCallback(async (options?: StartRecordingOptions) => {
    setError(null);
    setPermissionDenied(false);
    chunksRef.current = [];
    silenceMsRef.current = options?.silenceMs ?? DEFAULT_SILENCE_MS;
    maxDurationMsRef.current = options?.maxDurationMs ?? DEFAULT_MAX_DURATION_MS;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          sampleRate: 16000,
          echoCancellation: true,
          noiseSuppression: true,
        },
      });
      streamRef.current = stream;

      // Set up audio analysis for silence detection
      const audioContext = new AudioContext();
      audioContextRef.current = audioContext;
      const source = audioContext.createMediaStreamSource(stream);
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);
      analyserRef.current = analyser;

      // Set up MediaRecorder
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : 'audio/webm';
      const mediaRecorder = new MediaRecorder(stream, { mimeType });
      mediaRecorderRef.current = mediaRecorder;

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) {
          chunksRef.current.push(e.data);
        }
      };

      mediaRecorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mimeType });
        if (blob.size > 0) {
          onRecordingComplete(blob);
        }
        cleanup();
      };

      // Start recording
      mediaRecorder.start(250); // collect data every 250ms
      setIsRecording(true);
      recordingStartRef.current = Date.now();
      silenceStartRef.current = null;

      // Start silence detection
      rafRef.current = requestAnimationFrame(checkSilence);

      // Max duration failsafe
      maxTimerRef.current = setTimeout(() => {
        stopRecording();
      }, maxDurationMsRef.current + 500);

    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : 'Unknown error';
      if (errorMessage.includes('Permission') || errorMessage.includes('NotAllowed')) {
        setPermissionDenied(true);
        setError('Mic ki permission dijiye');
      } else {
        setError(`Recording failed: ${errorMessage}`);
      }
      cleanup();
    }
  }, [onRecordingComplete, checkSilence, cleanup, stopRecording]);

  return { isRecording, startRecording, stopRecording, error, permissionDenied };
}

import { useEffect, useRef } from 'react';

interface UseUploadReturn {
  triggerUpload: () => void;
}

const ACCEPTED_TYPES = '.ogg,.wav,.mp3,.webm,.m4a';
const MAX_FILE_SIZE = 2 * 1024 * 1024; // 2 MB

export function useUpload(
  onFile: (blob: Blob) => void,
  onError: (msg: string) => void
): UseUploadReturn {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const onFileRef = useRef(onFile);
  const onErrorRef = useRef(onError);
  onFileRef.current = onFile;
  onErrorRef.current = onError;

  useEffect(() => {
    return () => {
      if (inputRef.current) {
        inputRef.current.remove();
        inputRef.current = null;
      }
    };
  }, []);

  const triggerUpload = () => {
    // Create a hidden file input
    if (!inputRef.current) {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = ACCEPTED_TYPES;
      input.style.display = 'none';
      input.addEventListener('change', () => {
        const file = input.files?.[0];
        if (!file) return;

        // Validate type
        if (!file.type.startsWith('audio/')) {
          onErrorRef.current('Only audio files accepted (.ogg, .wav, .mp3)');
          return;
        }

        // Validate size
        if (file.size > MAX_FILE_SIZE) {
          onErrorRef.current('File too large. Maximum 2 MB.');
          return;
        }

        onFileRef.current(file);
        input.value = ''; // reset
      });
      document.body.appendChild(input);
      inputRef.current = input;
    }

    inputRef.current.click();
  };

  return { triggerUpload };
}

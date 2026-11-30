"""Audio processing: validation, normalisation via ffmpeg."""

from __future__ import annotations

import os
import subprocess
import tempfile
from pathlib import Path

# Magic bytes for supported audio formats
AUDIO_SIGNATURES: dict[str, list[tuple[bytes, int]]] = {
    "audio/wav": [(b"RIFF", 0)],
    "audio/x-wav": [(b"RIFF", 0)],
    "audio/wave": [(b"RIFF", 0)],
    "audio/ogg": [(b"OggS", 0)],
    "audio/mpeg": [(b"\xff\xfb", 0), (b"\xff\xf3", 0), (b"\xff\xf2", 0), (b"ID3", 0)],
    "audio/mp3": [(b"\xff\xfb", 0), (b"\xff\xf3", 0), (b"\xff\xf2", 0), (b"ID3", 0)],
    "audio/webm": [(b"\x1a\x45\xdf\xa3", 0)],
    "audio/mp4": [(b"ftyp", 4)],
    "audio/x-m4a": [(b"ftyp", 4)],
}

# All allowed MIME types
ALLOWED_MIME_TYPES = set(AUDIO_SIGNATURES.keys())

MAX_UPLOAD_BYTES = 2 * 1024 * 1024  # 2 MB
MAX_AUDIO_SECONDS = 35
MAX_COMMAND_SECONDS = 4


def validate_mime_type(content_type: str) -> bool:
    """Check if the MIME type is an allowed audio type."""
    ct = content_type.lower().split(";")[0].strip()
    return ct in ALLOWED_MIME_TYPES or ct.startswith("audio/")


def verify_magic_bytes(data: bytes, claimed_type: str) -> bool:
    """Verify file signature (magic bytes) against claimed MIME type."""
    ct = claimed_type.lower().split(";")[0].strip()

    # Check specific signatures first
    if ct in AUDIO_SIGNATURES:
        for sig, offset in AUDIO_SIGNATURES[ct]:
            if len(data) > offset + len(sig) and data[offset:offset + len(sig)] == sig:
                return True
        return False

    # For other audio/* types, check against all known signatures
    if ct.startswith("audio/"):
        for sigs in AUDIO_SIGNATURES.values():
            for sig, offset in sigs:
                if len(data) > offset + len(sig) and data[offset:offset + len(sig)] == sig:
                    return True
    return False


def normalise_audio(input_data: bytes, input_ext: str = ".wav") -> bytes:
    """
    Convert audio to 16 kHz mono WAV using ffmpeg.
    Uses argument list (never shell=True), 10-second timeout.
    Temp files deleted in finally.
    """
    in_path = None
    out_path = None
    try:
        # Write input to temp file
        fd_in, in_path = tempfile.mkstemp(suffix=input_ext)
        os.write(fd_in, input_data)
        os.close(fd_in)

        # Output temp file
        fd_out, out_path = tempfile.mkstemp(suffix=".wav")
        os.close(fd_out)

        # Run ffmpeg with argument list
        cmd = [
            "ffmpeg", "-y",
            "-i", in_path,
            "-ar", "16000",
            "-ac", "1",
            "-f", "wav",
            out_path,
        ]
        subprocess.run(
            cmd,
            capture_output=True,
            timeout=10,
            check=True,
        )

        with open(out_path, "rb") as f:
            return f.read()
    except (subprocess.TimeoutExpired, subprocess.CalledProcessError, OSError):
        raise ValueError("Audio normalisation failed")
    finally:
        if in_path and os.path.exists(in_path):
            os.unlink(in_path)
        if out_path and os.path.exists(out_path):
            os.unlink(out_path)


def get_audio_duration_seconds(data: bytes, ext: str = ".wav") -> float:
    """Get duration of audio in seconds using ffprobe."""
    path = None
    try:
        fd, path = tempfile.mkstemp(suffix=ext)
        os.write(fd, data)
        os.close(fd)

        cmd = [
            "ffprobe",
            "-v", "quiet",
            "-show_entries", "format=duration",
            "-of", "default=noprint_wrappers=1:nokey=1",
            path,
        ]
        result = subprocess.run(
            cmd,
            capture_output=True,
            timeout=10,
            text=True,
        )
        if result.returncode == 0 and result.stdout.strip():
            return float(result.stdout.strip())
        return 0.0
    except (subprocess.TimeoutExpired, subprocess.CalledProcessError, OSError, ValueError):
        return 0.0
    finally:
        if path and os.path.exists(path):
            os.unlink(path)

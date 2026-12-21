"""Kokoro-82M (Apache-2.0) speech synthesis on the CPU.

Everything runs in this process: the text to speak is never sent anywhere, written to disk or logged.
The model files are optional. Without them the app falls back to the browser's own voice.
"""

from __future__ import annotations

import asyncio
import base64
import json
import threading
from collections import OrderedDict
from pathlib import Path

from neurocv.services.voice import visemes
from neurocv.services.voice.pronounce import PUNCT, Pronouncer

SAMPLE_RATE = 24_000
MAX_CHARS = 600
MAX_TOKENS = 500  # the model accepts 510 plus padding
KEEP_CLIPS = 48  # recent clips kept in memory so "Repeat" is instant
VOICES = ("af_heart", "af_bella", "am_michael", "am_fenrir")
FILES = ("model_quantized.onnx", "tokenizer.json", "us_gold.json", "us_silver.json",
         *(f"voices/{v}.bin" for v in VOICES))


class VoiceUnavailable(RuntimeError):
    """The model files or the runtime are not installed."""


class VoiceEngine:
    def __init__(self, folder: Path) -> None:
        self.folder = folder
        self._lock = threading.Lock()
        self._model = None
        self._clips: OrderedDict[tuple[str, str], dict] = OrderedDict()

    def installed(self) -> bool:
        try:
            import numpy  # noqa: F401
            import onnxruntime  # noqa: F401
        except ImportError:
            return False
        return all((self.folder / f).is_file() for f in FILES)

    def _load(self):  # noqa: ANN202
        if self._model is None:
            if not self.installed():
                raise VoiceUnavailable("voice model not installed")
            import os

            import numpy as np
            import onnxruntime as ort

            opts = ort.SessionOptions()
            opts.intra_op_num_threads = max(1, min(6, (os.cpu_count() or 2) // 2))  # leave room for the browser
            opts.log_severity_level = 3
            session = ort.InferenceSession(str(self.folder / "model_quantized.onnx"), opts, providers=["CPUExecutionProvider"])
            vocab = json.loads((self.folder / "tokenizer.json").read_text(encoding="utf-8"))["model"]["vocab"]
            styles = {v: np.fromfile(self.folder / "voices" / f"{v}.bin", "<f4").reshape(-1, 256) for v in VOICES}
            self._model = (session, vocab, styles, Pronouncer.load(self.folder))
        return self._model

    def _speak(self, text: str, voice: str) -> dict:
        with self._lock:  # one clip at a time: the model already uses several cores
            key = (voice, text)
            if key in self._clips:
                self._clips.move_to_end(key)
                return self._clips[key]
            import numpy as np

            session, vocab, styles, pron = self._load()
            symbols = [c for c in pron.phonemes(text) if c in vocab]
            pieces, marks, at = [], [], 0.0
            for part in _split(symbols):
                ids = [0, *(vocab[c] for c in part), 0]
                wave, frames = session.run(None, {"input_ids": np.array([ids], dtype=np.int64),
                                                  "style": styles[voice][len(part)][None], "speed": np.ones(1, np.float32)})
                wave = wave.ravel()
                marks += [[round(t + at, 3), s] for t, s in visemes.timeline(["", *part, ""], frames.ravel().tolist())]
                pieces.append(wave)
                at += wave.size / SAMPLE_RATE
            wave = np.concatenate(pieces) if pieces else np.zeros(1, np.float32)
            clip = {"sample_rate": SAMPLE_RATE, "seconds": round(wave.size / SAMPLE_RATE, 3), "visemes": marks,
                    "audio": base64.b64encode(_pcm16(wave)).decode("ascii")}
            self._clips[key] = clip
            while len(self._clips) > KEEP_CLIPS:
                self._clips.popitem(last=False)
            return clip

    async def speak(self, text: str, voice: str) -> dict:
        return await asyncio.to_thread(self._speak, text, voice)

    async def warm(self) -> None:
        def go() -> None:
            with self._lock:
                self._load()
        await asyncio.to_thread(go)


def _pcm16(wave) -> bytes:  # noqa: ANN001
    """Same loudness for every voice (their recordings differ by almost half), without clipping."""
    import numpy as np

    loud = wave[np.abs(wave) > 0.01]
    if loud.size:
        rms = float(np.sqrt(np.mean(loud**2)))
        wave = wave * min(0.12 / rms, 0.95 / float(np.abs(wave).max()))
    return (np.clip(wave, -1, 1) * 32767).astype("<i2").tobytes()


def _split(symbols: list[str]) -> list[list[str]]:
    """Long text → parts the model can take, cut at punctuation or a space."""
    parts = []
    while len(symbols) > MAX_TOKENS:
        window = symbols[:MAX_TOKENS]
        cut = max((i for i, c in enumerate(window) if c in PUNCT), default=0) or \
            max((i for i, c in enumerate(window) if c == " "), default=MAX_TOKENS - 1)
        parts.append(symbols[:cut + 1])
        symbols = symbols[cut + 1:]
    return [*parts, symbols] if symbols else parts

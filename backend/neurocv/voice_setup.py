"""One-time download of the interviewer's voice (~100 MB).  Usage: python -m neurocv.voice_setup [--offline]

Every file is pinned to a commit and checked against a SHA-256, so a changed upstream file fails loudly.
"""

from __future__ import annotations

import hashlib
import sys
import urllib.request
from pathlib import Path

from neurocv.core.config import get_settings

_MODEL = "https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX-timestamped/resolve/dd4401a9add81ac692d20e240d22ec9dda82cc29"
_VOICES = "https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231"
_WORDS = "https://raw.githubusercontent.com/hexgrad/misaki/fba1236595f2d2bf21d414ba6e57d25256afada3/misaki/data"

FILES: dict[str, tuple[str, str]] = {
    "tokenizer.json": (f"{_MODEL}/tokenizer.json", "77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34"),
    "us_gold.json": (f"{_WORDS}/us_gold.json", "dc414872a49a28ae6c141463d502fd945f3b2fde040484fdc47d00cc4612686f"),
    "us_silver.json": (f"{_WORDS}/us_silver.json", "de8f67be911bb6c659187b4a65fd966b6a30e56350e0f790d763210b053ac475"),
    "voices/af_heart.bin": (f"{_VOICES}/voices/af_heart.bin", "d583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b"),
    "voices/af_bella.bin": (f"{_VOICES}/voices/af_bella.bin", "f69d836209b78eb8c66e75e3cda491e26ea838a3674257e9d4e5703cbaf55c8b"),
    "voices/am_michael.bin": (f"{_VOICES}/voices/am_michael.bin", "1d1f21dd8da39c30705cd4c75d039d265e9bc4a2a93ed09bc9e1b1225eb95ba1"),
    "voices/am_fenrir.bin": (f"{_VOICES}/voices/am_fenrir.bin", "c27989f741f7ee34d273a39d8a595cc0837d35f5ced9a29b7cc162614616df43"),
    "model_quantized.onnx": (f"{_MODEL}/onnx/model_quantized.onnx", "c0c02b3299fd97c34ea92a98e6d41eaa1a739c8f77bf685aac34bd7b34c1132c"),
}


def digest(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        while block := f.read(1 << 20):
            h.update(block)
    return h.hexdigest()


def fetch(url: str, want: str, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    part = dst.with_name(dst.name + ".part")
    h = hashlib.sha256()
    with urllib.request.urlopen(url, timeout=60) as r, part.open("wb") as f:  # noqa: S310 (pinned https addresses)
        while block := r.read(1 << 20):
            h.update(block)
            f.write(block)
    if h.hexdigest() != want:
        part.unlink()
        raise ValueError(f"checksum mismatch for {dst.name} (got {h.hexdigest()}); not installed")
    part.replace(dst)


def main(argv: list[str]) -> int:
    folder = get_settings().voice_dir
    missing = [n for n, (_, want) in FILES.items() if not (folder / n).is_file() or digest(folder / n) != want]
    if not missing:
        print("OK  Interviewer voice present and verified")
        return 0
    if "--offline" in argv:
        print("!   --offline: interviewer voice not downloaded. The browser's own voice is used instead.")
        return 0
    print("... Downloading the interviewer voice (Kokoro, ~100 MB, one time)")
    try:
        for n in missing:
            fetch(*FILES[n], folder / n)
    except (OSError, ValueError) as e:
        print(f"X   Interviewer voice: {e}")
        return 1
    print("OK  Interviewer voice present and verified")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

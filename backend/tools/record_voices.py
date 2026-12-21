"""Records everything the interviewers say, once, for the online version (docs/DEPLOYMENT_PLAN.md, step 2).

  python tools/record_voices.py            record what is missing (about an hour the first time)
  python tools/record_voices.py --prune    also delete recordings of lines that are no longer used

This computer's voice model makes the audio; nobody speaks. Needs the `soundfile` package (requirements-dev.txt).
Output: frontend/recordings/<voice>/<id>.mp3, and index.json with the mouth shapes for each file. The id is the start
of the SHA-1 of the line. `frontend/parity/recordings.test.ts` fails when a line has no recording.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
import sys
import time
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

from neurocv.core.config import Settings  # noqa: E402
from neurocv.services import bank, interview_engine  # noqa: E402
from neurocv.services.voice import VoiceEngine  # noqa: E402

OUT = BACKEND.parent / "frontend" / "recordings"
# Keep in step with frontend/src/studio/characters.ts.
NAMES = {"af_heart": "Maya", "af_bella": "Claire", "am_fenrir": "Daniel", "am_michael": "Martin"}


def common_lines() -> list[str]:
    questions = bank.ALL_QUESTIONS.values()
    lines = [q.prompt for q in questions] + [p.text for q in questions for p in q.probes]
    lines += interview_engine.GENERIC_PROBES.values()
    lines += [p.text for kind in ("project", "requirement") for p in bank.personalised_question(kind, "x").probes]
    lines += [
        "Thank you.", "Okay, thanks.", "Alright, thank you.", "Got it, thanks.",
        "Hello. This is how interview questions will sound.",
        # Questions about someone's own resume can't be recorded in advance, so the names stay on the screen
        # (frontend/src/engine/spoken.ts).
        "Tell me about the skill shown on your screen. Describe a specific problem you worked on with it, how you approached it, "
        "and what you would do differently now.",
        "Walk me through the project shown on your screen. What was your specific contribution and the hardest decision you made?",
        "This role asks for the requirement shown on your screen. Tell me about a time you applied it. If you have not yet, explain "
        "how you would build that capability in your first months.",
        "What alternative to your approach did you consider, and why did you reject it?",
    ]
    return list(dict.fromkeys(lines))


def lines_for(name: str) -> list[str]:
    return [f"Hi, I'm {name}, and I'll be your practice interviewer today. Let's begin.",
            f"Hi, I'm {name}. I'll ask you questions just like in a real interview.", *common_lines()]


def clip_id(text: str) -> str:
    return hashlib.sha1(text.encode()).hexdigest()[:12]


def main() -> None:
    import numpy as np
    import soundfile as sf

    p = argparse.ArgumentParser()
    p.add_argument("--prune", action="store_true")
    prune = p.parse_args().prune
    engine = VoiceEngine(Settings().voice_dir)
    began, seconds, made = time.monotonic(), 0.0, 0
    for voice, name in NAMES.items():
        folder = OUT / voice
        folder.mkdir(parents=True, exist_ok=True)
        index_file = folder / "index.json"
        index = json.loads(index_file.read_text("utf-8")) if index_file.exists() else {}
        lines = {clip_id(t): t for t in lines_for(name)}

        def save(index: dict = index, index_file: Path = index_file) -> None:
            index_file.write_text(json.dumps(dict(sorted(index.items())), separators=(",", ":")) + "\n", "utf-8", newline="\n")

        for i, (cid, text) in enumerate(lines.items()):
            path = folder / f"{cid}.mp3"
            if cid in index and path.exists():
                continue
            clip = engine._speak(text, voice)
            wave = np.frombuffer(base64.b64decode(clip["audio"]), "<i2")
            sf.write(path, wave, clip["sample_rate"], format="MP3", subtype="MPEG_LAYER_III", compression_level=0.7)
            index[cid] = clip["visemes"]
            seconds, made = seconds + clip["seconds"], made + 1
            if made % 20 == 0:
                save()
                print(f"{name} {i + 1}/{len(lines)} · {seconds / 60:.0f} min of speech in {(time.monotonic() - began) / 60:.0f} min", flush=True)
        if prune:
            for path in folder.glob("*.mp3"):
                if path.stem not in lines:
                    path.unlink()
            index = {k: v for k, v in index.items() if k in lines}
            save(index)
        else:
            save()
    size = sum(f.stat().st_size for f in OUT.rglob("*.mp3"))
    print(f"done: {made} new, {len(list(OUT.rglob('*.mp3')))} in total, {size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()

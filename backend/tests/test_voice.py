"""Interviewer voice: pronunciation rules, mouth-shape timing, API behaviour, and (when installed) real speech."""

from __future__ import annotations

import base64
import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from neurocv import voice_setup
from neurocv.core.config import BACKEND_DIR, Settings
from neurocv.main import create_app
from neurocv.services import bank
from neurocv.services.voice import numbers, synth, visemes
from neurocv.services.voice.pronounce import Pronouncer

REAL = BACKEND_DIR / "models" / "kokoro"
needs_dictionary = pytest.mark.skipif(not (REAL / "us_gold.json").is_file(), reason="voice files not installed")
needs_voice = pytest.mark.skipif(not synth.VoiceEngine(REAL).installed(), reason="voice files not installed")


@pytest.mark.parametrize(("raw", "said"), [
    ("0", "zero"), ("21", "twenty one"), ("105", "one hundred and five"), ("1,000", "one thousand"),
    ("1000000", "one million"), ("99.9", "ninety nine point nine"), ("2023", "twenty twenty three"),
    ("2005", "two thousand and five"), ("1905", "nineteen oh five"), ("007", "zero zero seven"), ("3.12.1", "three point twelve point one"),
])
def test_numbers(raw: str, said: str) -> None:
    assert " ".join(numbers.number(raw)) == said


def test_ordinals() -> None:
    assert [" ".join(numbers.ordinal(n)) for n in (1, 2, 12, 20, 33)] == ["first", "second", "twelfth", "twentieth", "thirty third"]


@pytest.fixture(scope="module")
def pron() -> Pronouncer:
    return Pronouncer.load(REAL)


@needs_dictionary
class TestPronunciation:
    def test_every_bank_question_uses_known_sounds_and_no_guessed_words(self, pron: Pronouncer, monkeypatch) -> None:  # noqa: ANN001
        vocab = json.loads((REAL / "tokenizer.json").read_text(encoding="utf-8"))["model"]["vocab"]
        guessed: list[str] = []
        monkeypatch.setattr(pron, "_spell", lambda w: guessed.append(w) or "")
        for q in bank.ALL_QUESTIONS.values():
            for text in (q.prompt, *(p.text for p in q.probes)):
                ps = pron.phonemes(text)
                assert ps, text
                assert all(c in vocab for c in ps), text
        assert guessed == []

    @pytest.mark.parametrize(("written", "spoken"), [
        ("REST API", "rest A P I"), ("C++ vs. C#", "C plus plus versus C sharp"), ("99.9%", "ninety nine point nine percent"),
        ("p95", "P ninety five"), ("a 10x bigger input", "a ten times bigger input"), ("CI/CD", "C I C D"),
        ("1NF", "first normal form"), ("$5M", "five million dollars"), ("MySQL", "my S Q L"),
        ("the 1st one", "the first one"), ("trade-offs", "trade offs"), ("LangChain", "lang chain"),
    ])
    def test_technical_writing_is_read_like_a_person_would(self, pron: Pronouncer, written: str, spoken: str) -> None:
        strip = str.maketrans("", "", "ˈˌ ")
        assert pron.phonemes(written).translate(strip) == pron.phonemes(spoken).translate(strip)

    def test_same_spelling_different_word(self, pron: Pronouncer) -> None:
        assert pron.phonemes("how did you use it") != pron.phonemes("what is the use")
        assert "jˈuz" in pron.phonemes("how did you use it")
        assert "jˈus" in pron.phonemes("what is the use")
        assert "kənflˈɪkt" not in pron.phonemes("tell me about a conflict")
        assert pron.phonemes("the answer").startswith("ði ")
        assert pron.phonemes("the question").startswith("ðə ")

    def test_names_nobody_put_in_a_dictionary_still_get_a_sound(self, pron: Pronouncer) -> None:
        for name in ("Flipkart", "Zomato", "Bengaluru", "Xqzt", "Müller"):
            assert pron.phonemes(name), name

    def test_only_symbols_or_other_scripts_is_silent_not_an_error(self, pron: Pronouncer) -> None:
        assert pron.phonemes("🙂 *** ") == ""


def test_mouth_shapes_follow_the_sounds_and_close_on_pauses() -> None:
    line = visemes.timeline(["", "ˈ", "m", "A", " ", "p", ",", ""], [4, 2, 2, 4, 1, 2, 8, 4])
    names = [visemes.SHAPES[i] for _, i in line]
    assert names == ["sil", "PP", "E", "I", "PP", "sil"]
    times = [t for t, _ in line]
    assert times == sorted(times)
    assert times[1] == pytest.approx(4 * visemes.FRAME)  # the stress mark's time belongs to the "m"


def test_long_text_is_cut_at_punctuation() -> None:
    parts = synth._split(list("ab, " * 300))
    assert all(len(p) <= synth.MAX_TOKENS for p in parts)
    assert "".join("".join(p) for p in parts) == "ab, " * 300
    assert parts[0][-1] == ","


def test_without_the_model_the_app_says_so(client: TestClient) -> None:
    assert client.get("/api/v1/voice").json()["available"] is False
    assert client.post("/api/v1/voice/prepare").json() == {"ready": False}
    r = client.post("/api/v1/voice/speech", json={"text": "Hello", "voice": "af_heart"})
    assert r.status_code == 503
    assert r.json()["error"]["code"] == "VOICE_NOT_INSTALLED"


@pytest.mark.parametrize("body", [{"text": "", "voice": "af_heart"}, {"text": "   ", "voice": "af_heart"}, {"text": "x" * 601, "voice": "af_heart"},
                                  {"text": "hi", "voice": "../../etc"}])
def test_bad_requests_are_rejected(client: TestClient, body: dict) -> None:
    assert client.post("/api/v1/voice/speech", json=body).status_code == 422


def test_installer_refuses_a_file_with_the_wrong_fingerprint(tmp_path: Path) -> None:
    src = tmp_path / "src.bin"
    src.write_bytes(b"tampered")
    with pytest.raises(ValueError, match="checksum"):
        voice_setup.fetch(src.as_uri(), "0" * 64, tmp_path / "out.bin")
    assert not (tmp_path / "out.bin").exists()
    assert not list(tmp_path.glob("*.part"))


def test_installer_covers_every_file_the_engine_needs() -> None:
    assert set(voice_setup.FILES) == set(synth.FILES)


@needs_voice
def test_real_speech(settings: Settings) -> None:
    import numpy as np

    with TestClient(create_app(settings.model_copy(update={"voice_dir": REAL}))) as c:
        assert c.post("/api/v1/voice/prepare").json() == {"ready": True}
        clips = [c.post("/api/v1/voice/speech", json={"text": "Tell me about yourself.", "voice": v}).json() for v in synth.VOICES]
        again = c.post("/api/v1/voice/speech", json={"text": " Tell me  about yourself. ", "voice": synth.VOICES[0]}).json()
    assert again == clips[0]
    assert len({k["audio"] for k in clips}) == len(synth.VOICES)
    for k in clips:
        pcm = np.frombuffer(base64.b64decode(k["audio"]), "<i2")
        assert k["seconds"] == pytest.approx(pcm.size / k["sample_rate"], abs=0.01)
        assert 0.8 < k["seconds"] < 4
        assert 3000 < np.abs(pcm).max() <= 32767
        assert k["visemes"][0][1] == 0
        assert k["visemes"][-1][1] == 0
        assert len({s for _, s in k["visemes"]}) >= 5
        assert k["visemes"][-1][0] <= k["seconds"] + 0.1

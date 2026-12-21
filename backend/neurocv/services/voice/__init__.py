"""The interviewer's voice: text → pronunciation → speech, on this computer only."""

from neurocv.services.voice.synth import MAX_CHARS, VOICES, VoiceEngine, VoiceUnavailable

__all__ = ["MAX_CHARS", "VOICES", "VoiceEngine", "VoiceUnavailable"]

"""Phoneme timings → the 15 mouth shapes the interviewer characters have."""

from __future__ import annotations

SHAPES = ("sil", "PP", "FF", "TH", "DD", "kk", "CH", "SS", "nn", "RR", "aa", "E", "I", "O", "U")
FRAME = 600 / 24_000  # seconds of audio per model frame
PAUSE = 0.09  # a gap at least this long closes the mouth; shorter ones hold the last shape

_MAP: dict[str, tuple[str, ...]] = {}
for _shape, _chars in {"PP": "pbm", "FF": "fv", "TH": "θð", "DD": "tdT", "kk": "kɡŋh", "CH": "ʃʒʧʤj", "SS": "sz", "nn": "nl",
                       "RR": "ɹɜɚ", "aa": "ɑaæʌɐə", "E": "ɛᵊ", "I": "iɪᵻ", "O": "ɔɒo", "U": "uʊw"}.items():
    for _c in _chars:
        _MAP[_c] = (_shape,)
_MAP.update({"A": ("E", "I"), "I": ("aa", "I"), "O": ("O", "U"), "W": ("aa", "U"), "Y": ("O", "I")})


def timeline(symbols: list[str], frames: list[float]) -> list[list[float | int]]:
    """[[start_seconds, shape_index], …] in time order, without repeats."""
    out: list[list[float | int]] = []

    def add(t: float, shape: str) -> None:
        i = SHAPES.index(shape)
        if not out or out[-1][1] != i:
            out.append([round(t, 3), i])

    t = held = 0.0  # `held`: when a stress mark's own time started; the sound after it begins there
    marks = False
    for sym, n in zip(symbols, frames, strict=True):
        dur = float(n) * FRAME
        if sym and sym in "ˈˌː":
            if not marks:
                held, marks = t, True
        elif sym in _MAP:
            shapes, begin = _MAP[sym], held if marks else t
            for k, s in enumerate(shapes):
                add(begin + (t + dur - begin) * k / len(shapes), s)
            marks = False
        else:  # space, punctuation or the padding at either end
            if dur >= PAUSE or not out:
                add(t, "sil")
            marks = False
        t += dur
    add(t, "sil")
    return out

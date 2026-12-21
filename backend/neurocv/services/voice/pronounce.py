"""English text → the phoneme alphabet the Kokoro voice model was trained on.

Uses the Misaki pronunciation dictionaries (Apache-2.0). The word-ending and stress rules follow Misaki's published
behaviour. The usual alternative, eSpeak, is GPL-licensed, so it is deliberately not used anywhere in NeuroCV.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from pathlib import Path

from neurocv.services.voice import numbers

PRIMARY, SECONDARY = "ˈ", "ˌ"
VOWELS = frozenset("AIOQWYaiuæɑɒɔəɛɜɪʊʌᵻ")
_TAUS = frozenset("AIOWYiuæɑəɛɪɹʊʌ")  # a "t" after these is flapped: "writing", "data"
PUNCT = frozenset(";:,.!?—…")

# How technical terms are really said. Values are ordinary words, single capital letters, or /phonemes/.
SAY: dict[str, str] = {
    "a/b": "A B", "algorithm": "/ˈælɡəɹˌɪðəm/", "algorithms": "/ˈælɡəɹˌɪðəmz/", "ascii": "/ˈæski/", "async": "/ˈAsɪŋk/",
    "aws": "A W S", "c#": "C sharp", "c++": "C plus plus", "ci/cd": "C I C D", "cuda": "/kˈudə/", "cv": "C V",
    "django": "/ʤˈæŋɡO/", "e.g.": "for example", "etc.": "et cetera", "faang": "/fˈæŋ/", "fastapi": "fast A P I",
    "github": "git hub", "graphql": "graph Q L", "gui": "/ɡˈui/", "i.e.": "that is", "idempotency": "/ˌIdəmpˈOtᵊnsi/",
    "idempotent": "/ˌIdəmpˈOtᵊnt/", "javascript": "java script", "jpeg": "/ʤˈApˌɛɡ/", "json": "/ʤˈAsən/",
    "kafka": "/kˈɑfkə/", "keras": "/kˈɛɹəs/", "kubernetes": "/kˌubəɹnˈɛTiz/", "latex": "/lˈAtˌɛk/", "linux": "/lˈɪnəks/",
    "llm-based": "L L M based", "lstm": "L S T M", "mutex": "/mjˈutˌɛks/", "mysql": "my S Q L", "liskov": "/lˈɪskˌɔf/", "neurocv": "/nˈʊɹO/ C V", "non": "/nˈɑn/", "rest": "rest",
    "nginx": "engine X", "node.js": "node J S", "nosql": "no S Q L", "numpy": "/nˈʌmpˌI/", "oauth": "O auth",
    "p&l": "P and L", "postgresql": "/pˈOstɡɹˌɛs/ Q L", "pytorch": "pie torch", "react.js": "react J S", "redis": "/ɹˈɛdɪs/",
    "regex": "/ɹˈɛʤˌɛks/", "saas": "/sˈæs/", "sklearn": "S K learn", "sql": "S Q L", "sqlite": "S Q lite",
    "tcp/ip": "T C P I P", "typescript": "type script", "ui": "U I", "ux": "U X", "vs": "versus", "vs.": "versus",
    "vue.js": "view J S", "w/": "with", "yaml": "/jˈæməl/", "24/7": "twenty four seven", "i/o": "I O", ".net": "dot net",
    "r&d": "R and D", "q&a": "Q and A", "1nf": "first normal form", "2nf": "second normal form", "3nf": "third normal form",
}
SYMBOLS = {"%": "percent", "&": "and", "+": "plus", "@": "at", "=": "equals", "/": "slash", "#": "number", "°": "degrees",
           "×": "times", "<": "less than", ">": "greater than", "~": "about"}
CURRENCY = {"$": "dollar", "£": "pound", "€": "euro", "₹": "rupee"}
SPOKEN_UNITS = {"ms": "milliseconds", "gb": "gigabytes", "mb": "megabytes", "kb": "kilobytes", "tb": "terabytes",
                "k": "thousand", "m": "million", "x": "times", "hz": "hertz", "s": "seconds"}
_VERB_BEFORE = frozenset("to you we i they would will did do does can could should must might may not don't didn't".split())
_NOUN_BEFORE = frozenset("a an the this that your my our their his her its one each every any some no of in on for with "
                         "recent new next last big first second good common".split())

# Fallback spelling-to-sound rules, longest first, for names no dictionary has ("Flipkart", "Zomato").
_RULES = [(re.compile(p), s) for p, s in (
    (r"tion", "ʃən"), (r"sion", "ʒən"), (r"ough", "O"), (r"augh", "ɔ"), (r"eigh", "A"), (r"igh", "I"), (r"tch", "ʧ"),
    (r"dge", "ʤ"), (r"sch", "sk"), (r"air", "ɛɹ"), (r"eer|ear", "ɪɹ"), (r"our", "ɔɹ"), (r"ch", "ʧ"), (r"sh", "ʃ"), (r"th", "θ"),
    (r"ph", "f"), (r"wh", "w"), (r"ck", "k"), (r"ng(?=$|[^aeiou])", "ŋ"), (r"qu", "kw"), (r"kn(?=.)", "n"), (r"wr", "ɹ"),
    (r"ee|ea|ie(?=.)", "i"), (r"oo", "u"), (r"ai|ay|ei|ey(?=.)", "A"), (r"oa|ow$", "O"), (r"ou|ow", "W"), (r"oi|oy", "Y"),
    (r"au|aw", "ɔ"), (r"ew|ue", "u"), (r"ar", "ɑɹ"), (r"or", "ɔɹ"), (r"er|ir|ur", "əɹ"),
    (r"a(?=[^aeiouwy]e$)", "A"), (r"i(?=[^aeiouwy]e$)", "I"), (r"o(?=[^aeiouwy]e$)", "O"), (r"u(?=[^aeiouwy]e$)", "u"),
    (r"(?<=[aeiouy][^aeiou])e$", ""), (r"ey$|y$|i$", "i"), (r"o$", "O"), (r"a$", "ə"), (r"u$", "u"), (r"^y", "j"),
    (r"c(?=[eiy])", "s"), (r"(?<!g)g(?=[ey])", "ʤ"), (r"bb|cc|dd|ff|gg|kk|ll|mm|nn|pp|rr|ss|tt|zz", ""), (r"x", "ks"),
    (r"a", "æ"), (r"e", "ɛ"), (r"i|y", "ɪ"), (r"o", "ɑ"), (r"u", "ʌ"), (r"c", "k"), (r"g", "ɡ"), (r"j", "ʤ"), (r"r", "ɹ"),
    (r"h$", ""), (r"q", "k"),
)]
_TOKEN = re.compile(
    r"[$£€₹]?\d[\d,]*(?:\.\d+)*(?:[a-zA-Z]+)?%?"  # 1,000 · 99.9% · $5 · 10x · 1st
    r"|(?:[A-Za-z]\.){2,}|\.[A-Za-z]+\b|[^\W\d_]+(?:['’][^\W\d_]+)*['’]?\d*|[;:,.!?—…]|[%&+@=/#°×<>~]")


def _apply_stress(ps: str, stress: float | None) -> str:
    if stress is None:
        return ps
    if stress < -1:
        return ps.replace(PRIMARY, "").replace(SECONDARY, "")
    if stress == -1 or (stress in (0, -0.5) and PRIMARY in ps):
        return ps.replace(SECONDARY, "").replace(PRIMARY, SECONDARY)
    has_stress = PRIMARY in ps or SECONDARY in ps
    if not has_stress and stress >= 0:
        i = next((i for i, c in enumerate(ps) if c in VOWELS), None)
        return ps if i is None else ps[:i] + (PRIMARY if stress > 1 else SECONDARY) + ps[i:]
    if stress >= 1 and PRIMARY not in ps:
        return ps.replace(SECONDARY, PRIMARY)
    return ps


@dataclass
class _Ctx:
    before: str | None = None  # the previous word, lower case
    next_vowel: bool | None = None  # None at the end of a phrase
    next_to: bool = False


class Pronouncer:
    def __init__(self, gold: dict, silver: dict) -> None:
        self.gold, self.silver = gold, silver

    @classmethod
    def load(cls, folder: Path) -> Pronouncer:
        def read(name: str) -> dict:
            return json.loads((folder / name).read_text(encoding="utf-8"))
        return cls(read("us_gold.json"), read("us_silver.json"))

    # -- words ------------------------------------------------------------------
    def _entry(self, w: str):  # noqa: ANN202
        for d in (self.gold, self.silver):
            for k in (w, w.lower(), w.capitalize()):
                if k in d and (len(k) > 1 or k == w):
                    return d[k]
        return None

    def _pick(self, entry: str | dict, ctx: _Ctx, suffix: str = "") -> str:
        if isinstance(entry, str):
            return entry
        if ctx.next_vowel is None and entry.get("None"):
            return entry["None"]
        verb = suffix in ("ed", "ing") or ctx.before in _VERB_BEFORE
        noun = ctx.before in _NOUN_BEFORE
        return (entry.get("VERB") if verb and not noun else entry.get("NOUN") if noun else None) or entry["DEFAULT"]

    def _letters(self, s: str) -> str:
        """Acronyms: every letter named, the last one stressed."""
        ps = [str(self.gold.get(c.upper(), "")) for c in s]
        flat = [p.replace(PRIMARY, SECONDARY) for p in ps]
        flat[-1] = flat[-1].replace(SECONDARY, PRIMARY)
        return "".join(flat)

    def _inflected(self, w: str, ctx: _Ctx) -> str | None:
        """'deploys', 'retrained', 'hashing' from the base word."""
        def stem(*options: str, suffix: str) -> str | None:
            for o in options:
                e = self._entry(o) if len(o) > 1 else None
                if e is not None:
                    return self._pick(e, ctx, suffix)
            return None

        if w.endswith(("'s", "s'", "s")) and not w.endswith("ss") and len(w) > 2:
            base = w[:-2] if w.endswith("'s") else w[:-2] if w.endswith("s'") else w[:-1]
            ps = stem(base, *([w[:-2]] if w.endswith("es") else []), *([w[:-3] + "y"] if w.endswith("ies") else []), suffix="s")
            if ps:
                return ps + ("s" if ps[-1] in "ptkfθ" else "ᵻz" if ps[-1] in "szʃʒʧʤ" else "z")
        if w.endswith("ed") and len(w) > 4:
            ps = stem(w[:-1], w[:-2], w[:-3] if w[-3] == w[-4] else "", *([w[:-3] + "y"] if w.endswith("ied") else []), suffix="ed")
            if ps:
                if ps[-1] in "pkfθʃsʧ":
                    return ps + "t"
                if ps[-1] == "d":
                    return ps + "ᵻd"
                if ps[-1] != "t":
                    return ps + "d"
                return ps[:-1] + "ɾᵻd" if ps[-2:-1] and ps[-2] in _TAUS else ps + "ᵻd"
        if w.endswith("ing") and len(w) > 5:
            ps = stem(w[:-3], w[:-3] + "e", w[:-4] if w[-4] == w[-5] else "", suffix="ing")
            if ps:
                return ps[:-1] + "ɾɪŋ" if ps[-1] == "t" and ps[-2:-1] and ps[-2] in _TAUS else ps + "ɪŋ"
        for prefix, sound in (("re", "ɹi"), ("un", "ʌn"), ("de", "di"), ("non", "nɑn"), ("pre", "pɹi"), ("over", "Ovəɹ"),
                              ("micro", "mIkɹO"), ("multi", "mʌlti"), ("sub", "sʌb")):
            if w.startswith(prefix) and len(w) > len(prefix) + 2:
                e = self._entry(w[len(prefix):])
                rest = self._pick(e, ctx) if e is not None else self._inflected(w[len(prefix):], ctx)
                if rest:
                    return _apply_stress(sound, 0) + rest
        return None

    def _spell(self, w: str) -> str:
        """Best guess from spelling; only reached for names outside the dictionaries."""
        w, out, i = re.sub(r"[^a-z]", "", w.lower()), "", 0
        while i < len(w):
            for rx, sound in _RULES:
                m = rx.match(w, i)
                if m and m.end() > i:
                    if sound or m.end() - i == 1:
                        out, i = out + sound, m.end()
                    else:
                        i += 1  # doubled consonant: say it once
                    break
            else:
                out, i = out + w[i], i + 1
        return _apply_stress(out, 2)

    def word(self, raw: str, ctx: _Ctx | None = None) -> str:
        ctx = ctx or _Ctx()
        w = raw.replace("’", "'")
        w = w if w.lower().endswith("s'") else w.rstrip("'")
        low = w.lower()
        if low == "a" and w != "A":
            return "ɐ"
        if low == "the":
            return "ði" if ctx.next_vowel else "ðə"
        if low == "to":
            return str(self.gold["to"]) if ctx.next_vowel is None else "tʊ" if ctx.next_vowel else "tə"
        if low == "an":
            return "ɐn"
        if low == "in":
            return "ɪn" if ctx.next_vowel is not None else "ˈɪn"
        if w == "I":
            return "ˌI"
        if low == "used" and isinstance(self.gold.get("used"), dict):
            return self.gold["used"]["VBD" if ctx.next_to and ctx.before not in ("is", "are", "be", "was", "were") else "DEFAULT"]
        # Capitals emphasise a little, all-capitals more; the first word of a sentence sounds natural either way.
        acronym = len(w) > 1 and w.isupper() and w.isalpha()
        if acronym and w not in self.gold and (len(w) <= 5 or self._entry(low) is None):
            return self._letters(w)
        entry = self._entry(w)
        if entry is not None:
            return self._pick(entry, ctx)
        found = self._inflected(low, ctx)
        if found:
            return found
        parts = re.findall(r"[A-Z]+(?![a-z])|[A-Z]?[a-z']+|\d+", w)
        if len(parts) > 1:  # camelCase product names: "LangChain", "OpenAI"
            return " ".join(self.word(p) for p in parts if not p.isdigit())
        for cut in range(len(low) - 3, 2, -1):  # closed compounds: "lakehouse"
            a, b = self._entry(low[:cut]), self._entry(low[cut:])
            if a is not None and b is not None:
                return self._pick(a, ctx) + _apply_stress(self._pick(b, ctx), -0.5)
        if len(low) <= 4 and not re.search(r"[aeiouy]", low):
            return self._letters(low)
        return self._spell(low)

    # -- sentences --------------------------------------------------------------
    def _expand(self, text: str) -> list[str]:
        """Text → spoken tokens: words, /phonemes/ and punctuation."""
        out: list[str] = []
        text = re.sub(r"\s[-–]\s|—|–(?=\s)", " — ", text)
        text = re.sub(r"(?<=\d)\s?[-–]\s?(?=\d)", " to ", text)
        text = re.sub(r"[()\[\]]", ", ", text)
        for chunk in text.split():
            core = chunk.strip("\"“”‘*_`").rstrip("'’" if chunk[:1] in "'‘" else "")
            core = core[1:] if core[:1] in "'’" else core
            tail = re.search(r"[;:,.!?…]*$", core).group()
            body = core[:len(core) - len(tail)]
            said = SAY.get(core.lower()) or SAY.get(body.lower())
            if said:
                out += said.split() + ([tail[-1]] if tail and not (core.lower() in SAY and core.lower().endswith(".")) else [])
                continue
            for piece in re.split(r"[-‐‑]", core):
                if piece.lower().rstrip(";:,.!?") in SAY:
                    m = re.search(r"[;:,.!?]*$", piece).group()
                    out += SAY[piece.lower().rstrip(";:,.!?")].split() + list(m[-1:])
                    continue
                for t in _TOKEN.findall(piece):
                    out += self._token(t)
        return out

    @staticmethod
    def _token(t: str) -> list[str]:
        m = re.match(r"([$£€₹]?)(\d[\d,]*(?:\.\d+)*)([a-zA-Z]*)(%?)$", t)
        if m:
            cur, num, suffix, pct = m.groups()
            num = num.rstrip(",")
            low = suffix.lower()
            if low in ("st", "nd", "rd", "th") and num.isdigit():
                return numbers.ordinal(int(num))
            if low == "s" and num.isdigit() and num.endswith("0") and not cur:  # "1990s", "90s"
                *head, last = numbers.number(num)
                return [*head, last[:-1] + "ies" if last.endswith("y") else last + "s"]
            words = numbers.number(num)
            if low in SPOKEN_UNITS:
                words.append(SPOKEN_UNITS[low])
            elif suffix:
                words.append(suffix)
            if cur:
                words.append(CURRENCY[cur] + ("" if num == "1" and not suffix else "s"))
            return words + (["percent"] if pct else [])
        if t in SYMBOLS:
            return SYMBOLS[t].split()
        if re.fullmatch(r"(?:[A-Za-z]\.){2,}", t):
            return [c.upper() for c in t if c.isalpha()]
        if t.startswith(".") and len(t) > 1:
            return ["dot", t[1:]]
        m = re.fullmatch(r"([^\W\d_]+)(\d+)", t)
        if m:  # "p95", "S3", "L1"
            head = m.group(1)
            return ([c.upper() for c in head] if len(head) <= 2 else [head]) + numbers.number(m.group(2))
        return [t]

    def phonemes(self, text: str) -> str:
        toks = self._expand(text)
        out: list[str] = []
        ctx_vowel: bool | None = None
        next_word = ""
        for i in range(len(toks) - 1, -1, -1):  # right to left: "the" and "to" depend on what follows
            t = toks[i]
            if t in PUNCT:
                if not (out and out[-1] in PUNCT):
                    out.append(t)
                ctx_vowel, next_word = None, ""
                continue
            before = toks[i - 1].lower() if i else None
            ps = t[1:-1] if len(t) > 2 and t[0] == t[-1] == "/" else self.word(t, _Ctx(before, ctx_vowel, next_word == "to"))
            if not ps:
                continue
            first = next((c for c in ps if c.isalpha() and c not in (PRIMARY, SECONDARY)), "")
            ctx_vowel, next_word = first in VOWELS or first == "ɐ", t.lower()
            out.append(ps)
        s = ""
        for p in reversed(out):
            s += p if p in PUNCT and p != "—" else (" " if s else "") + p
        # The published model expects these two sounds spelled this way.
        return s.replace("ɾ", "T").replace("ʔ", "t").strip()

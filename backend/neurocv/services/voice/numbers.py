"""Numbers as spoken English words."""

from __future__ import annotations

_ONES = ("zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen "
         "seventeen eighteen nineteen").split()
_TENS = "_ _ twenty thirty forty fifty sixty seventy eighty ninety".split()
_SCALES = ((10**12, "trillion"), (10**9, "billion"), (10**6, "million"), (1000, "thousand"), (100, "hundred"))
_ORDINALS = {"one": "first", "two": "second", "three": "third", "five": "fifth", "eight": "eighth", "nine": "ninth",
             "twelve": "twelfth"}


def cardinal(n: int) -> list[str]:
    if n < 20:
        return [_ONES[n]]
    if n < 100:
        return [_TENS[n // 10]] + ([_ONES[n % 10]] if n % 10 else [])
    for size, name in _SCALES:
        if n >= size:
            if n // size >= 1000 and size == 10**12:
                return digits(str(n))
            head, rest = cardinal(n // size) + [name], n % size
            if not rest:
                return head
            return head + (["and"] if rest < 100 else []) + cardinal(rest)
    raise AssertionError(n)


def ordinal(n: int) -> list[str]:
    *head, last = cardinal(n)
    if last in _ORDINALS:
        return [*head, _ORDINALS[last]]
    return [*head, last[:-1] + "ieth" if last.endswith("y") else last + "th"]


def year(n: int) -> list[str]:
    hi, lo = divmod(n, 100)
    if n % 1000 < 10:  # 2000–2009
        return cardinal(n)
    if lo == 0:
        return [*cardinal(hi), "hundred"]
    return [*cardinal(hi), *(["oh", _ONES[lo]] if lo < 10 else cardinal(lo))]


def digits(s: str) -> list[str]:
    return [_ONES[int(c)] for c in s if c.isdigit()]


def number(raw: str) -> list[str]:
    """'1,000' → one thousand · '99.9' → ninety nine point nine · '2024' → twenty twenty four · '007' → digits."""
    s = raw.replace(",", "")
    if s.count(".") > 1:
        out: list[str] = []
        for i, p in enumerate(s.split(".")):
            out += (["point"] if i else []) + (cardinal(int(p)) if p else [])
        return out
    whole, _, frac = s.partition(".")
    if frac:
        return cardinal(int(whole or 0)) + ["point"] + digits(frac)
    if len(whole) > 15 or (len(whole) > 1 and whole[0] == "0"):
        return digits(whole)
    n = int(whole)
    return year(n) if "," not in raw and 1100 <= n <= 2099 and n % 1000 else cardinal(n)

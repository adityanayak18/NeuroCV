"""Reference fixtures (synthetic) for the deterministic scorer."""

from neurocv.services.bank import ALL_QUESTIONS
from neurocv.services.scoring import RUBRICS, evaluate, session_score

HASH = ALL_QUESTIONS["swe-t-hashmap"]
CONFLICT = ALL_QUESTIONS["beh-conflict"]
URL = ALL_QUESTIONS["swe-d-url-shortener"]

STRONG = ("A hash map stores key-value pairs in an array of buckets. First, a hash function converts the key into an array "
          "index, so lookups avoid scanning everything. When two keys land in the same bucket we get a collision, which is "
          "handled with chaining or open addressing with probing. Because collisions slow lookups, the table tracks a load "
          "factor and resizes and rehashes when it gets too full. That gives O(1) average time, but the worst case is O(n) "
          "if many keys collide, for example with a poor hash function. The trade-off is extra memory for speed.")
WEAK = "A hash map is a data structure for storing things. Lookups are usually fast in a hash map."
IRRELEVANT = "I really enjoy playing football on weekends with my friends and going hiking in the mountains."
CONTRADICTORY = ("A hash map always gives guaranteed constant lookups in every case. It uses a hash function to pick a "
                 "bucket and there are never collisions to worry about.")
STUFFED = "hash function, bucket, collision, chaining, load factor, resize, o(1), worst case, open addressing, probing"
STAR = ("In my internship at a small startup, a teammate and I disagreed about rewriting our test suite before a release. "
        "My task was to ship the payment feature by Friday. I scheduled a short call, listened to his concerns about "
        "flaky tests, and proposed we fix only the five flakiest tests first. I also wrote a one-page comparison of both "
        "options. As a result we shipped on time and flaky failures dropped from 12 to 2 per week. I learned to bring "
        "data to disagreements, and next time I would raise the concern earlier.")


def test_weights_sum_to_100() -> None:
    for r in RUBRICS.values():
        assert sum(d["weight"] for d in r["dimensions"]) == 100


def test_fixture_ordering() -> None:
    s = {k: evaluate(HASH, v).score for k, v in
         {"strong": STRONG, "weak": WEAK, "irrelevant": IRRELEVANT, "contradictory": CONTRADICTORY, "stuffed": STUFFED}.items()}
    assert s["strong"] >= 75
    assert s["strong"] > s["weak"] and s["strong"] > s["contradictory"] and s["strong"] > s["stuffed"]
    assert s["irrelevant"] <= 10
    assert s["weak"] < 50


def test_empty_and_skip() -> None:
    e = evaluate(HASH, "   ")
    assert e.status == "empty" and e.score == 0
    k = evaluate(HASH, None, skipped=True)
    assert k.status == "skipped" and k.score == 0 and k.concepts_missing


def test_misconception_detected() -> None:
    e = evaluate(HASH, CONTRADICTORY)
    assert e.misconceptions
    assert next(d for d in e.dims if d.key == "correctness").score <= 1


def test_keyword_stuffing_capped() -> None:
    e = evaluate(HASH, STUFFED)
    assert "keyword_list" in e.flags
    assert e.score < 50


def test_repetition_not_rewarded() -> None:
    once = evaluate(HASH, STRONG).score
    repeated = evaluate(HASH, " ".join([STRONG] * 4)).score
    assert repeated <= once  # length/repetition never adds points


def test_length_alone_not_rewarded() -> None:
    padded = WEAK + " " + " ".join(["It is a very common thing that people use a lot in many programs."] * 10)
    assert evaluate(HASH, padded).score <= evaluate(HASH, WEAK).score + 10


def test_stability() -> None:
    a = evaluate(HASH, STRONG).to_dict()
    b = evaluate(HASH, STRONG).to_dict()
    assert a == b


def test_evidence_grounded_in_transcript() -> None:
    for q, text in ((HASH, STRONG), (CONFLICT, STAR), (HASH, CONTRADICTORY)):
        e = evaluate(q, text)
        assert e.evidence and e.evidence["excerpt"] in text


def test_star_strong_and_we_only() -> None:
    e = evaluate(CONFLICT, STAR)
    assert e.score >= 75
    we = evaluate(CONFLICT, "We had a disagreement once and we talked about it and we resolved it as a team.")
    act = next(d for d in we.dims if d.key == "action")
    assert act.score <= 1 and we.score < 40


def test_star_rewrite_does_not_invent_facts() -> None:
    e = evaluate(CONFLICT, "I disagreed with a teammate about a design. I listened and proposed a compromise.")
    assert "[State the real outcome" in e.improved_example
    for num in ("%", "12", "2 per"):
        assert num not in e.improved_example


def test_design_scoring() -> None:
    good = ("First I would clarify requirements: it is read heavy, maybe 100 writes and 10k reads per second, with low latency. "
            "Short codes come from a counter encoded in base62 so there are no collisions; the mapping is stored in a key-value "
            "database. Redirect lookups hit a Redis cache for hot links and return a 302. An alternative is hashing the URL, "
            "but that needs collision checks, a trade-off of simplicity versus coordination. If the database fails, replicas and "
            "the cache keep redirects working, and we monitor and alert on error rates.")
    e = evaluate(URL, good)
    assert e.score >= 70
    assert evaluate(URL, "Use a database.").score < 30


def test_skip_dims_renormalise() -> None:
    q = ALL_QUESTIONS["ds-t-pvalue"]
    e = evaluate(q, "Assuming the null hypothesis is true, the p-value is the probability of observing data at least as "
                    "extreme as what we saw. It does not mean the probability that the hypothesis is true. We compare it "
                    "with alpha such as 0.05 because that is the significance level.")
    assert all(d.key != "tradeoffs" for d in e.dims)
    assert e.score >= 70


def test_session_score_incomplete_and_skips() -> None:
    a = evaluate(HASH, STRONG).to_dict()
    sk = evaluate(HASH, None, skipped=True).to_dict()
    res = session_score([a], planned=3)
    assert res["status"] == "incomplete" and res["overall"] is None and res["not_reached"] == 2
    res = session_score([a, sk], planned=3)
    assert res["status"] == "incomplete"  # only one assessed of three
    res = session_score([a, a, sk], planned=3)
    assert res["status"] == "complete" and res["skipped"] == 1
    assert res["overall"] == round((a["score"] * 2) / 3, 1)


def test_non_english_and_too_short_answers_are_not_called_skipped() -> None:
    hindi = evaluate(HASH, "हैश मैप कुंजी और मान को जोड़ता है और खोज तेज़ होती है")
    assert hindi.status == "unassessable" and hindi.score == 0 and "English" in hindi.gap
    short = evaluate(HASH, "a" * 500)
    assert short.status == "empty" and "too short" in short.gap
    summary = session_score([hindi.to_dict(), short.to_dict(), evaluate(HASH, None, skipped=True).to_dict()], 3)
    assert summary["skipped"] == 1 and summary["unassessed"] == 2 and summary["assessed"] == 0


def test_concepts_match_in_natural_word_order() -> None:
    idx = ALL_QUESTIONS["swe-t-sql-index"]
    e = evaluate(idx, "An index makes lookups faster because the database can avoid scanning everything. "
                      "It works best on selective columns, but it slows down writes and costs disk space.")
    assert {"Faster lookups", "Selectivity"} <= set(e.concepts_hit)


def test_reordered_words_must_stay_close_and_in_one_sentence() -> None:
    idx = ALL_QUESTIONS["swe-t-sql-index"]
    e = evaluate(idx, "Lookups are what this is about. The cache is faster than the disk, and the table has many rows.")
    assert "Faster lookups" not in e.concepts_hit


def test_dimension_reasons_read_naturally() -> None:
    e = evaluate(HASH, "A hash map stores keys and values in buckets.")
    reasons = [d["note"] for d in e.to_dict()["dims"]]
    assert not any("signal(s)" in r for r in reasons)
    assert any(r.endswith("none found") for r in reasons)


def test_common_action_verbs_count_as_personal_actions() -> None:
    from neurocv.services.bank import ALL_QUESTIONS
    e = evaluate(ALL_QUESTIONS["beh-customer-focus"],
                 "A client had a complaint: their export failed before a board meeting. I stayed late, found the bug and sent "
                 "them a manual export. I followed up the next morning.")
    action = next(d for d in e.dims if d.key == "action")
    assert action.score >= 2 and "only as 'we'" not in action.note


def test_singular_and_plural_share_a_stem() -> None:
    from neurocv.services.scoring import _stem
    for a, b in [("clause", "clauses"), ("write", "writes"), ("cache", "caches"), ("service", "services"),
                 ("case", "cases"), ("write", "writing"), ("cache", "caching"), ("selective", "selectivity")]:
        assert _stem(a) == _stem(b), (a, b)
    idx = ALL_QUESTIONS["swe-t-sql-index"]
    assert "Selectivity" in evaluate(idx, "Index the columns used in WHERE clauses so lookups are fast.").concepts_hit

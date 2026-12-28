"""Portable probes of carried claims, publication, seed projection and nesting."""
from copy import deepcopy

from replay import digest, evaluate, validator
from wd15 import encoded, load


def requests(directory, reference):
    serial = 0
    unavailable = str(directory / "not-present")

    def path(x):
        nonlocal serial
        if isinstance(x, str):
            return x
        serial += 1
        p = directory / f"wd17-{serial}.json"
        p.write_bytes(x if isinstance(x, bytes) else encoded(x))
        return str(p)

    def case(name, outcome, *args):
        cmd = list(map(path, args))
        got = reference(cmd)
        assert got.get("status", got.get("error", "ok")) == outcome, (name, got)
        if got.get("ok") is not False and cmd[0] in ("carry", "check-seeds"):
            validator("carry" if cmd[0] == "carry" else "seeds").validate(got)
        return name, cmd, got

    for name, n in (("check-seeds", 2), ("carry", 3), ("replace", 2), ("verify-replacement", 3)):
        yield case(name + "-short", "usage", name, *([unavailable] * (n - 1)))
        yield case(name + "-option", "usage", name, *([unavailable] * n), "--bad")

    first = load("books/festival.book.json")
    second = load("books/linked-release.book.json")
    original = first["plans"][0]
    head = load("external/festival-1.journal.json")
    extended = load("external/festival-2.journal.json")
    extended["claims"][1]["at"] = "70"
    first["inventory"][0]["capacity"] = "6"
    second["inventory"][0].update(capacity="6", committed="4")
    second["supersedes"] = digest(first)
    releases = second.pop("releases")
    other = second["plans"][0]
    empty = dict(janus=other["janus"], planHash=digest(other),
                 resultHash=digest(evaluate(encoded(other))), claims=[])
    third = deepcopy(second)
    third.update(id="third", supersedes=digest(second), opening=dict(at="200", index="0"),
                 evidence=second["evidence"] + [other], closing=[digest(extended), digest(empty)])
    third["inventory"][0].update(capacity="8", committed="6")
    third["plans"][0].update(id="later", decision=dict(at="201", index="0"))
    third["plans"][0].pop("claim")
    yield case("opening", "reconciled", "replace", first, second, head)
    yield case("unchanged", "ok", "carry", second, original, head)
    for second_at, result in ((52, "E_CLOSING"), (60, "E_CLOSING"), (61, "ok"), (70, "ok"),
                              (99, "ok"), (100, "E_CLAIM"), (101, "E_CLAIM")):
        journal = deepcopy(extended)
        journal["claims"][1]["at"] = str(second_at)
        item = case(f"route-{second_at}", result, "carry", second, original, journal)
        if result == "ok":
            assert len(item[2]["receipt"]["routes"]) == 2 and item[2]["receipt"]["unclaimed"] == []
        yield item
    yield case("missing-head", "unavailable", "carry", second, original, unavailable)
    yield case("not-carried", "E_REF", "carry", second, other, unavailable)
    yield case("old-plan-error", "E_SCHEMA", "carry", first, {}, unavailable)
    yield case("head-count", "E_CLOSING", "carry", dict(second, closing=[]), original, extended)
    for n in (1, 2):
        reduced = dict(second, releases=[dict(releases[0], amount=str(n))])
        yield case(f"released-{n}", "E_RELEASED", "carry", reduced, original, extended)
    chain = case("longer-head", "reconciled", "replace", second, third, extended, empty)
    assert [row["routed"] for row in chain[2]["awards"]] == [True, True, False]
    yield chain
    yield case("third-head", "ok", "carry", third, original, extended)
    yield case("second-slot", "ok", "carry", third, other, empty)
    yield case("truncated", "E_CLOSING", "carry", third, original, head)
    rewritten = deepcopy(extended)
    rewritten["claims"][0]["at"] = "50"
    changed = dict(third, closing=[digest(rewritten), digest(empty)])
    yield case("rewritten", "E_CLOSING", "replace", second, changed, rewritten, empty)
    yield case("read-before-prefix", "unavailable", "replace", second, changed, rewritten, unavailable)
    yield case("count-before-read", "E_CLOSING", "replace", second, changed, unavailable)
    yield case("malformed-head", "E_CLOSING", "replace", second, changed, b"{", empty)
    conflict = dict(third, releases=releases)
    disputed = case("routed-release", "disagreement", "replace", second, conflict, extended, empty)
    assert disputed[2]["awards"][1]["state"] == "routedConflict"
    yield disputed

    def verify(name, status, book=third, report=chain[2], journals=(extended, empty), pins=()):
        return case(name, status, "verify-replacement", second, book, report, *journals, *pins)

    flags = ["--previous-hash", digest(second), "--book-hash", digest(third),
             "--receipt-hash", digest(chain[2])]
    matched = verify("pinned", "matched", pins=flags)
    sources = {(digest(p), x["id"]) for p in third["evidence"] + third["plans"] for x in p["inputs"]}
    assert [(x["planHash"], x["id"]) for x in matched[2]["sources"]] == sorted(sources)
    schema = validator("verification")
    assert schema.is_valid(matched[2])
    for field in ("previousHash", "bookHash", "receiptHash", "fulfillment", "supplyEvidence"):
        assert not schema.is_valid({k: v for k, v in matched[2].items() if k != field})
    assert not schema.is_valid(dict(matched[2], entry="none"))
    yield matched
    for i in range(0, 6, 2):
        wrong = flags.copy()
        wrong[i+1] = "0" * 64
        item = verify(flags[i], "integrity", pins=wrong)
        assert ("previousHash" in item[2]) == (i == 4)
        yield item
    for bad in (flags[:1], flags * 2, ["--plan-hash", "bad"]):
        yield verify("bad-option", "usage", pins=bad)
    yield verify("wrong-publication", "disagreement", report={})
    yield verify("no-publication", "unavailable", report=unavailable)
    yield verify("invalid-publication", "integrity", report=b"{")
    yield verify("closed", "rejected", journals=(), report={"error": "E_CLOSING"})
    yield verify("missing-input", "unavailable", journals=(unavailable, empty), report=b"{")
    yield verify("new-first", "integrity", book=b"{", pins=flags)
    published = verify("accurate-conflict", "disagreement", book=conflict, report=disputed[2])
    assert published[2]["comparison"] == "matched" and not published[2]["ok"]
    yield published

    plan = load("vectors/tie-draw.plan.json")
    plan["steps"].insert(1, dict(op="draw", id="lot", seed="0"*64, count="2", **{"from": "pick"}))
    plan["steps"][2]["from"] = "lot"
    pin = digest(plan)
    yield case("placeholder", "ok", "check-seeds", plan, pin)
    plan["steps"][0]["tieSeed"] = "1" * 64
    plan["steps"][1]["seed"] = "a" * 64
    item = case("two-seeds", "ok", "check-seeds", plan, pin)
    assert item[2] == dict(janus=plan["janus"], planHash=digest(plan), commitment=pin, steps=["pick", "lot"])
    yield item
    yield case("wrong-seed-pin", "E_SEED", "check-seeds", plan, digest(plan))
    plan["steps"][-1]["id"] = "different"
    yield case("step-rename", "E_SEED", "check-seeds", plan, pin)
    yield case("no-seed", "E_SEED", "check-seeds", original, digest(original))
    yield case("invalid-first", "E_JSON", "check-seeds", b"{", pin)

    child = load("vectors/consolation.plan.json")
    for depth in (127, 128, 129, 256, 4096):
        raw = b"[" * depth + encoded('a"\\' + "[{" * 200) + b"]" * depth
        reason = "E_JSON" if depth > 128 else "E_SCHEMA"
        yield case(f"depth-{depth}", reason, "plan", raw)
        yield case(f"publication-{depth}", "integrity" if depth > 128 else "disagreement",
                   "verify", child, raw)
        yield case(f"parent-{depth}", "unavailable", "verify", child, "--links", raw)
        yield case(f"journal-{depth}", reason, "carry", second, original, raw)

"""Compare a separate JSONL reader against WD20 documents and required report fields."""
import json
from collections import Counter
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import external
import inventory
import replay
import external_cases
import revision
import precedence
import wd15
import handover
import wd17
import wd18
import wd19
import wd20


def reference(argv):
    mode, *args = argv
    try:
        if mode == "verify" and (len(args) < 2 or args[0].startswith("--")):
            return replay.review_scope(ok=False, status="usage")
        if mode in ("plan", "book", "extend"):
            if len(args) != (2 if mode == "extend" else 1) or any(a.startswith("--") for a in args):
                return {"ok": False, "status": "usage"}
        if mode == "plan":
            return replay.evaluate(replay.read_document(args[0]))
        if mode in ("digest", "commit-seeds"):
            if len(args) != 1 or args[0].startswith("--"):
                return {"ok": False, "status": "usage"}
            fn = replay.digest_document if mode == "digest" else replay.commit_seeds
            return fn(replay.read_document(args[0]))
        if mode == "book":
            return inventory.check(replay.read_document(args[0]))
        if mode in ("carry", "replace", "check-seeds"):
            n = {"carry": (3,), "check-seeds": (2, 3)}.get(mode)
            if (len(args) < 2 or (n and len(args) not in n) or any(v.startswith("--") for v in args)):
                return {"ok": False, "status": "usage"}
        if mode == "verify-replacement":
            return inventory.verify_replacement(args)
        if mode == "carry":
            return inventory.carry(*map(inventory.document, args))
        if mode == "check-seeds":
            return replay.check_seeds(replay.read_document(args[0]), *args[1:])
        if mode == "replace":
            return inventory.replace(*args)
        if mode == "extend":
            return inventory.check(replay.read_document(args[1]), lambda: replay.read_document(args[0]))
        if mode == "verify":
            only = args[1].startswith("--")
            return replay.verification(args[0], None if only else args[1],
                                       args[1:] if only else args[2:])
        if mode == "verify-book":
            if len(args) < 2 or any(a.startswith("--") for a in args[:2]):
                return replay.review_scope("book", ok=False, status="usage")
            pins = replay.pin_options(args[2:], ("book", "receipt"))
            return inventory.report_book(lambda: replay.read_document(args[0]),
                                         lambda: replay.read_document(args[1]), **pins)
        return external.main(argv)
    except replay.Usage:
        if mode == "verify-book":
            return replay.review_scope("book", ok=False, status="usage")
        raise
    except OSError:
        return {"ok": False, "status": "unavailable"}


def unique(pairs):
    if len(pairs) != len(dict(pairs)):
        raise ValueError("Repeated output field")
    return dict(pairs)


def batch(reader, commands):
    data = "".join(json.dumps(cmd) + "\n" for cmd in commands)
    runtime = ["node"] if reader.suffix in (".js", ".cjs", ".mjs") else [sys.executable, "-B"]
    result = subprocess.run([*runtime, str(reader), "batch"], input=data,
                            encoding="utf8", stdout=subprocess.PIPE, check=True, timeout=300)
    return [json.loads(line, object_pairs_hook=unique) for line in result.stdout.splitlines()]


def canonical(x):
    return json.dumps(x, sort_keys=True, separators=(",", ":"), allow_nan=False)


def difference(mode, expected, got):
    if not mode.startswith("verify"):
        return None if canonical(expected) == canonical(got) else "document"
    if not replay.valid_source_reviews(expected) or not replay.valid_source_reviews(got):
        return "report schema"
    # Compare both the presence and the value of each standard field. Local
    # diagnostics are outside the protocol.
    fields = {"ok", "status", "authority", "settlement", "supplyEvidence",
              "authorization", "fulfillment", "concurrentAcceptance", "error",
              "planHash", "resultHash", "previousHash", "bookHash", "receiptHash", "journalHash",
              "suppliedHash", "comparison", "continuity", "entry", "parentHashes", "parents",
              "unused", "successorSources", "unmergedSubjects", "winnersOnly", "undated", "uncheckedUnits", "failedLink", "ancestry",
              "sharedPositions", "openingEvidence", "unlistedEvidence", "planWarnings"}
    # Before comparison or traversal readers may leave the source rows empty.
    def needs_rows(report):
        return (report["ok"] or "parentHashes" in report or report.get("ancestry") == "incomplete"
                or ("comparison" in report and report["status"] != "rejected"))

    if mode == "verify-replacement" or needs_rows(expected) or needs_rows(got) or (got["sources"] and expected["sources"]):
        fields.update(("sources", "reviews"))
    if mode == "verify-book" and not expected["ok"] and not got["ok"]:
        # Section 8 allows a reader to omit book details on a failed comparison.
        details = {"openingEvidence", "unlistedEvidence", "sharedPositions", "entry", "planWarnings"}
        fields -= details - details.intersection(expected, got)
    for key in sorted(fields):
        if (key in expected) != (key in got):
            return key
        if key in expected and canonical(expected[key]) != canonical(got[key]):
            return key
    return None


def check_comparator():
    plan = ROOT / "vectors" / "holder-roster.plan.json"
    result = plan.with_name("holder-roster.result.json")
    clean = reference(["verify", str(plan), str(result)])
    assert clean["ok"] and "ancestry" not in clean
    assert difference("verify", clean, dict(clean, undated=True)) == "undated"
    for key in ("successorSources", "unmergedSubjects"):
        changed = dict(clean, **{key: ["0x" + "1" * 40]})
        assert difference("verify", clean, changed) == key
        assert difference("verify", changed, clean) == key
    assert difference("verify", clean, dict(clean, winnersOnly=True)) == "winnersOnly"
    assert difference("verify", dict(clean, winnersOnly=True), clean) == "winnersOnly"
    partial = dict(clean, ok=False, status="unavailable", ancestry="incomplete",
                   failedLink=dict(id="past", planHash=clean["planHash"], parentHash="0"*64, reason="missing"))
    del partial["comparison"]
    missing = dict(partial, sources=[])
    assert difference("verify", partial, missing) == "sources"
    assert difference("verify", missing, partial) == "sources"


def published_reports():
    rows = (ROOT / "vectors" / "verification.jsonl").read_text(encoding="utf8").splitlines()
    assert len(rows) == 28
    for line, raw in enumerate(rows, 1):
        row = json.loads(raw, object_pairs_hook=unique)
        cmd = [str(ROOT / a) if a.endswith(".json") else a for a in row["argv"]]
        expected = row["expected"]
        assert not difference(cmd[0], expected, reference(cmd)), line
        yield f"report-{line}", cmd, expected


def requests(directory):
    yield from published_reports()
    yield from wd15.requests(directory)
    yield from handover.requests(directory)
    yield from wd17.requests(directory, reference)
    yield from wd18.requests(directory, reference)
    yield from wd19.requests(directory, reference)
    yield from wd20.requests(directory, reference)
    bad = "bad\0path"
    plan = str(ROOT / "vectors" / "consolation.plan.json")
    for cmd in (["verify", bad, "--links"], ["verify", plan, bad], ["verify", plan, "--links", bad],
                ["verify-book", bad, bad], ["verify-claims", bad, bad, bad]):
        expected = reference(cmd)
        assert expected["status"] == "unavailable" and replay.valid_source_reviews(expected)
        yield "unusable-path", cmd, expected
    for area, kind, out in (("vectors", "plan", "result"), ("books", "book", "receipt")):
        for f in sorted((ROOT / area).glob(f"*.{kind}.json")):
            supplied = f.with_name(f.name.replace(f".{kind}.", f".{out}."))
            yield f.name, [kind, str(f)], json.loads(supplied.read_bytes())
            mode = "verify" if kind == "plan" else "verify-book"
            cmd = [mode, str(f), str(supplied)]
            yield f.name, cmd, reference(cmd)
    for name, args, _ in external_cases.probes():
        cmd = []
        for i, x in enumerate(args):
            if isinstance(x, bytes):
                path = directory / f"external-{name}-{i}"
                path.write_bytes(x)
                x = str(path)
            cmd.append(x)
        yield name, cmd, reference(cmd)
    # Exercise the independent author's own inputs in the opposite direction.
    examples = ROOT / "independent" / "examples"
    queue = str(examples / "tickets.json")
    journal = str(examples / "claims.json")
    for cmd in (["plan", queue], ["claims", queue, journal]):
        expected = reference(cmd)
        assert "error" not in expected and "status" not in expected
        yield "ticket-queue", cmd, expected
    yield from precedence.requests(directory)
    saved = []

    def exchange(jobs, reports):
        for cmd, (name, result) in zip(jobs, reports, strict=True):
            saved.append((name, cmd, result))

    revision.run(directory, exchange)
    yield from saved


def compare(reader, cases):
    check_comparator()
    results = batch(reader, [cmd for _, cmd, _ in cases])
    counts = Counter()
    mismatches = []
    for (name, cmd, expected), result in zip(cases, results, strict=True):
        counts[cmd[0]] += 1
        diff = difference(cmd[0], expected, result)
        if diff:
            mismatches.append((name, cmd[0], diff, str(expected)[:120], str(result)[:120]))
    print(len(results), "requests", dict(counts), len(mismatches), "differences")
    if mismatches:
        raise ValueError(mismatches[:6])


if __name__ == "__main__":
    if len(sys.argv) != 2 or not __debug__:
        raise SystemExit("Use python tests/interop.py READER with assertions enabled")
    with tempfile.TemporaryDirectory() as tmp:
        compare(Path(sys.argv[1]).resolve(), list(requests(Path(tmp))))

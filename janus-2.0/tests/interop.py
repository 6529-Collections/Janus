"""Compare a separate JSONL reader against WD23 documents and required report fields."""
import json
from collections import Counter
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from portable import reference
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
import wd21
import wd22
import wd23
import wd24
import wd25
import wd26
import wd27
import wd28
import wd30
import wd31
import wd32
import wd33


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
    assert difference("verify", partial, missing) == "report schema"
    assert difference("verify", missing, partial) == "report schema"
    changed = dict(partial, sources=[dict(partial["sources"][0], id="other")])
    assert difference("verify", partial, changed) == "sources"


def published_reports():
    rows = (ROOT / "vectors" / "verification.jsonl").read_text(encoding="utf8").splitlines()
    assert len(rows) == 32
    for line, raw in enumerate(rows, 1):
        row = json.loads(raw, object_pairs_hook=unique)
        cmd = [str(ROOT / a) if a.endswith(".json") else a for a in row["argv"]]
        expected = row["expected"]
        actual = reference(cmd)
        assert not difference(cmd[0], expected, actual), line
        assert row["local"] == {k: actual[k] for k in ("addressTies", "diagnostic") if k in actual}
        assert not row["local"].keys() & expected.keys()
        yield f"report-{line}", cmd, expected


def requests(directory):
    yield from published_reports()
    yield from wd15.requests(directory)
    yield from handover.requests(directory)
    yield from wd17.requests(directory, reference)
    yield from wd18.requests(directory, reference)
    yield from wd19.requests(directory, reference)
    yield from wd20.requests(directory, reference)
    yield from wd21.requests(directory, reference)
    yield from wd22.requests(directory, reference)
    yield from wd23.requests(directory, reference)
    yield from wd24.requests(directory, reference)
    yield from wd25.requests(directory, reference)
    yield from wd26.requests(directory, reference)
    yield from wd27.requests(directory, reference)
    yield from wd28.requests(directory, reference)
    yield from wd30.requests(directory, reference)
    wd31.checks(directory)
    wd32.checks(reference)
    yield from wd33.requests(directory, reference)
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
        reader = Path(sys.argv[1]).resolve()
        wd23.transport(reader)
        wd26.exits(reader)
        compare(reader, list(requests(Path(tmp))))

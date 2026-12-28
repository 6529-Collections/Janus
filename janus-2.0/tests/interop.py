"""Compare a separate JSONL reader against WD12 documents and required report fields."""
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


def reference(argv):
    mode, *args = argv
    try:
        if mode == "plan":
            return replay.evaluate(Path(args[0]).read_bytes())
        if mode == "book":
            return inventory.check(Path(args[0]).read_bytes())
        if mode == "extend":
            return inventory.check(Path(args[1]).read_bytes(), lambda: Path(args[0]).read_bytes())
        if mode == "verify":
            only = args[1].startswith("--")
            return replay.verification(args[0], None if only else args[1],
                                       args[1:] if only else args[2:])
        if mode == "verify-book":
            pins = replay.pin_options(args[2:], ("book", "receipt"))
            return inventory.report_book(lambda: Path(args[0]).read_bytes(),
                                         lambda: Path(args[1]).read_bytes(), **pins)
        return external.main(argv)
    except ValueError:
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
    result = subprocess.run([sys.executable, "-B", str(reader), "batch"], input=data,
                            encoding="utf8", stdout=subprocess.PIPE, check=True, timeout=300)
    return [json.loads(line, object_pairs_hook=unique) for line in result.stdout.splitlines()]


def canonical(x):
    return json.dumps(x, sort_keys=True, separators=(",", ":"), allow_nan=False)


def difference(mode, expected, got):
    if not mode.startswith("verify"):
        return None if canonical(expected) == canonical(got) else "document"
    if not replay.valid_source_reviews(got):
        return "report schema"
    # Compare standard fields. Readers may supply different local diagnostics.
    fields = {"ok", "status", "authority", "settlement", "supplyEvidence",
              "authorization", "fulfillment", "concurrentAcceptance", "error",
              "planHash", "resultHash", "bookHash", "receiptHash", "journalHash",
              "suppliedHash", "comparison", "entry", "parentHashes", "parents",
              "unused", "successorSources", "sharedPositions"}
    if expected["ok"] or "parentHashes" in expected or (
            "comparison" in expected and expected["status"] != "rejected"):
        fields.add("sources")
    elif got["sources"] and expected["sources"]:
        fields.add("sources")
    if mode == "verify-book":
        # Section 8 allows a reader to omit book details on a failed comparison.
        details = {"openingEvidence", "unlistedEvidence", "sharedPositions", "entry"}
        fields -= details
        fields.update(details if expected["ok"] else details.intersection(got))
    for key in sorted(fields):
        if key in expected and canonical(expected[key]) != canonical(got.get(key)):
            return key
    return None


def requests(directory):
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
    saved = []

    def exchange(jobs, reports):
        for cmd, (name, result) in zip(jobs, reports, strict=True):
            saved.append((name, cmd, result))

    revision.run(directory, exchange)
    yield from saved


def compare(reader, cases):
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

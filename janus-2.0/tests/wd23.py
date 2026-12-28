"""WD23 raw transport, diagnostics, inventory and chronology checks."""
from copy import deepcopy
import json
from pathlib import Path
import subprocess
import sys

import inventory
import replay

ROOT = Path(__file__).resolve().parents[1]


def transport(reader):
    # Exercise raw bytes. Serializing an argument array first would erase some
    # syntax failures and apply the test host's integer conversion limit.
    usage = {"ok": False, "status": "usage"}
    cases = []
    for mode in ("verify", "verify-claims", "verify-book", "verify-replacement"):
        fields = ["authority", "settlement"]
        if mode != "verify":
            fields.append("concurrentAcceptance")
        if mode in ("verify-book", "verify-replacement"):
            fields.append("supplyEvidence")
        if mode in ("verify-claims", "verify-replacement"):
            fields.extend(["authorization", "fulfillment"])
        scoped = dict(usage, sources=[], **dict.fromkeys(fields, "unchecked"))
        prefix = b'["' + mode.encode() + b'",'
        for value in (b"NaN", b"Infinity", b"-Infinity", b"00", b"+1", b"1e", b"1.", b'"\xff"',
                      b'"\\ud800"', b'{"x":1,"\\u0078":2}', b'[{"\\udc00":true}]', b"1] true"):
            cases.append((prefix + value + b"]", usage))
        for size in (1, 127, 128, 129, 256):
            cases.append((prefix + b"[" * size + b"]" * size + b"]", scoped))
        for digits in (4300, 4301, 5000, 10000):
            cases.append((prefix + b"9" * digits + b"]", scoped))
        for value in (b"1e9999", b"-1.5e-7000", b'{"a":1,"b":2}', b"false", b"null"):
            cases.append((prefix + value + b"]", scoped))
    for line in (b"", b"  ", b"[]", b'[1]', b'["other"]', b"\xef\xbb\xbf[\"verify\",7]", b"null"):
        cases.append((line, usage))
    # Recovery must include a real successful operation, not just another rejection.
    plan = ROOT / "vectors/sale-time-only.plan.json"
    cases.append((json.dumps(["plan", str(plan)]).encode(), replay.evaluate(plan.read_bytes())))
    runtime = ["node"] if reader.suffix in (".js", ".cjs", ".mjs") else [sys.executable, "-B"]
    data = b"\n".join(line for line, _ in cases) + b"\n"
    output = subprocess.run([*runtime, str(reader), "batch"], input=data, stdout=subprocess.PIPE,
                            check=True, timeout=120).stdout.splitlines()
    for i, ((_, expected), raw) in enumerate(zip(cases, output, strict=True)):
        got = json.loads(raw)
        assert json.dumps(got, sort_keys=True) == json.dumps(expected, sort_keys=True), (i, got)
    print(len(cases), "raw batch responses agree")


def requests(directory, reference):
    def load(path):
        return json.loads((ROOT / path).read_bytes())

    def store(name, data):
        path = directory / f"wd23-{name}.json"
        path.write_bytes(json.dumps(data).encode())
        return str(path)

    plan = load("vectors/holder-roster.plan.json")
    plan["inputs"].append(dict(id="empty", kind="set", rows=[], source="Synthetic", method="Empty list"))
    plan["decision"]["population"] = "empty"
    for name, doc, error, pointer in (
        ("empty", plan, "E_RECORD", "/decision/population"),
        ("routes", load("vectors/reject-delivery.plan.json"), "E_DELIVERY", "/delivery"),
    ):
        info = {}
        expected = replay.evaluate(json.dumps(doc).encode(), diagnostics=info)
        assert expected == {"error": error}
        assert info["diagnostic"] == {"pointer": pointer, "reason": error}
        yield name, ["plan", store(name, doc)], expected

    old = load("books/festival.book.json")
    new = load("books/waitlist-approved.book.json")
    active = new["plans"][0]
    prior = old["plans"][0]
    result = replay.evaluate(json.dumps(prior).encode())
    earlier = next(t for t in active["inputs"] if t["id"] == "earlier")
    assert replay.digest(old) in new["source"] and replay.digest(result) in earlier["source"]
    assert sorted(earlier["rows"]) == sorted({r["recipient"] for r in result["allocations"]})
    assert [inventory.position(d) for d in (prior["decision"], new["opening"], active["decision"])] == [
        (45, 0), (60, 0), (61, 0)]
    active["decision"] = new["opening"]
    yield "waitlist-cutoff", ["book", store("cutoff", new)], {"error": "E_COMMITTED"}

    for i, (first, second, warn) in enumerate((
        ((1, 2), (1, 1), True), ((1, 10), (1, 2), True), ((1, 2), (1, 10), False),
        ((2, 0), (1, 9), True), ((1, 9), (2, 0), False), ((1, 0), (1, 0), False),
    )):
        book = load("books/full.book.json")
        for p, (at, index) in zip(book["plans"], (first, second), strict=True):
            p["decision"] = dict(at=str(at), index=str(index))
        prefix = deepcopy(book)
        last = prefix["plans"].pop()
        details = {}
        receipt = inventory.check(json.dumps(book).encode(), json.dumps(prefix).encode(), report=details)
        assert "balances" in receipt
        assert details.get("earlierDecisions", []) == ([last["id"]] if warn else [])
        cmd = ["extend", store(f"prefix-{i}", prefix), store(f"append-{i}", book)]
        assert reference(cmd) == receipt
        yield f"chronology-{i}", cmd, receipt

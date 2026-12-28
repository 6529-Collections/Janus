"""Independent input expectations for CSV evidence, aliases and journals."""

import json
import sys
from hashlib import sha256
from pathlib import Path
from random import Random

D = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(D))
from external import CLAIMS, IMPORT, claims, import_csv, verify_claims, verify_csv
from replay import MAX, VERSION, digest, evaluate

if not __debug__:
    raise SystemExit("Enable assertions")


def encode(v):
    return json.dumps(v, separators=(",", ":"), sort_keys=True).encode()


def error(code):
    return {"error": "E_" + code}


def read(name):
    return (D / "external" / name).read_bytes()


def plan(name):
    return (D / "vectors" / (name + ".plan.json")).read_bytes()


def who(i):
    return f"x:{i:064x}"


def evm(i):
    return f"0x{i:040x}"


def data(v):
    return {"evidence": sha256(v).hexdigest()}


EXT = "external:" + "a" * 64
NATIVE = "6529:" + "a" * 64


def probes():
    a = who(1)
    raw = read("attendance.csv")
    sample = plan("festival")
    expected = json.loads(read("attendance.import.json"))
    yield "exact", ["check-csv", sample, "attendance", raw], dict(expected, planHash=digest(json.loads(sample)), id="attendance")
    yield (
        "evidence",
        ["check-csv", sample, "attendance", raw.replace(b"\r\n", b"\n")],
        error("EVIDENCE"),
    )
    yield "wrong-table", ["check-csv", sample, "students", raw], error("REF")
    doc = json.loads(sample)
    doc["inputs"][0]["rows"].reverse()
    yield "order", ["check-csv", encode(doc), "attendance", raw], error("EVIDENCE")
    yield "prior-error", ["check-csv", b"{}", "attendance", raw], error("SCHEMA")
    yield "bad-evidence", ["check-csv", sample, "attendance", b"bad"], error("CSV")
    bad = [
        b"",
        b"\xef\xbb\xbfaddress",
        b"address\n\n",
        b"address\r",
        b"address\n\xff",
        b"ADDRESS",
        b"address,",
        b'addr"ess',
        b'"address" ',
        b'"address',
        b'"ad""dress"',
        b'"ad\ndress"',
        b"address\rx",
        b'address\n"' + a.encode(),
        b"address\n " + a.encode(),
        b"address\n=1+2",
        b"address\n" + who(0).encode(),
        b"address\n" + evm(1).encode(),
        b"address\n" + a.encode() + b",",
        b"address\n" + a.encode() + b"\n\n",
    ]
    for i, v in enumerate(bad):
        yield f"bad-csv-{i}", ["csv", "list", EXT, v], error("CSV")
    for i, n in enumerate(
        ["1.0", "01", "-0", "+5", "-1", str(MAX + 1), " 2", "١", "1e2", ""]
    ):
        yield (
            f"bad-number-{i}",
            ["csv", "scores", EXT, f"address,value\n{a},{n}".encode()],
            error("CSV"),
        )
    for i, (kind, scope) in enumerate(
        [
            ("holdings", EXT),
            ("set", "external:" + "0" * 64),
            ("list", "0"),
            ("set", str(MAX + 1)),
        ]
    ):
        yield f"bad-argument-{i}", ["csv", kind, scope, b"address"], error("CSV")
    for k in ["scores", "set", "list"]:
        title = "address,value" if k == "scores" else "address"
        row = a + (",1" if k == "scores" else "")
        v = f"{title}\n{row}\n{row}\n".encode()
        yield "duplicate-" + k, ["csv", k, EXT, v], error("DUPLICATE")
        yield "precedence-" + k, ["csv", k, EXT, v + b"bad"], error("CSV")
        yield (
            "empty-" + k,
            ["csv", k, EXT, title.encode()],
            {**data(title.encode()), "rows": []},
        )
    rng = Random(2942)
    for i in range(90):
        kind = ["scores", "list", "set"][i % 3]
        domain, fmt = [(EXT, who), ("1", evm), (NATIVE, lambda n: f"{n:064x}")][
            i // 3 % 3
        ]
        rows = []
        lines = [["address", "value"] if kind == "scores" else ["address"]]
        for j, n in enumerate(rng.sample(range(1, 120), 1 + i % 21)):
            v = fmt(n)
            amount = str([0, MAX, rng.randrange(MAX)][j % 3])
            lines.append([v, amount] if kind == "scores" else [v])
            rows.append({"address": v, "value": amount} if kind == "scores" else v)

        def quote(field):
            return f'"{field}"' if rng.randrange(2) else field

        newline = "\r\n" if i % 2 else "\n"
        text = newline.join(",".join(map(quote, row)) for row in lines)
        raw = (text + (newline if i % 5 else "")).encode()
        yield (
            "import-" + str(i),
            ["csv", kind, domain, raw],
            {**data(raw), "rows": rows},
        )

    for name, count in [
        ("festival", 2),
        ("native-claim", 2),
        ("external-claim", 2),
        ("repeat-phases", 4),
    ]:
        p = plan(name)
        for j in range(count + 1):
            stem = f"{name}-{j}"
            doc = read(stem + ".journal.json")
            receipt = json.loads(read(stem + ".receipt.json"))
            yield stem, ["claims", p, doc], receipt
            yield stem + "-yes", ["verify-claims", p, doc, encode(receipt)], True
            wrong = {**receipt, "journalHash": "0" * 64}
            yield stem + "-no", ["verify-claims", p, doc, encode(wrong)], False
            if j:
                old = read(f"{name}-{j - 1}.journal.json")
                yield stem + "-append", ["extend-claims", p, old, doc], receipt
                yield stem + "-undo", ["extend-claims", p, doc, old], error("PREFIX")
    for name in ("first", "last"):
        label = "extra-" + name
        raw = read(label + ".csv")
        rows = json.loads(plan(label))["inputs"][2]["rows"]
        yield (
            label,
            ["check-csv", plan(label), "visits", raw],
            {**data(raw), "rows": rows, "planHash": digest(json.loads(plan(label))), "id": "visits"},
        )
    for time in (0, 41, 42, 49, 50, 51, 99, 100, 101, MAX):
        first = json.loads(read("festival-1.journal.json"))
        first["claims"][0]["at"] = str(time)
        want = error("CLAIM")
        if 50 <= time < 100:
            want = json.loads(read("festival-1.receipt.json"))
            want["journalHash"] = digest(first)
            want["routes"][0]["at"] = str(time)
        yield f"window-{time}", ["claims", sample, encode(first)], want
        yield (
            f"append-window-{time}",
            ["extend-claims", sample, read("festival-0.journal.json"), encode(first)],
            want,
        )
    doc = json.loads(read("festival-2.journal.json"))
    row, other = doc["claims"]
    for name, change, code in [
        ("version", {"janus": "2.0-wd3"}, "VERSION"),
        ("hash", {"planHash": "0" * 64}, "LINK"),
        ("result", {"resultHash": "0" * 64}, "LINK"),
        ("extra", {"user": "synthetic"}, "SCHEMA"),
        ("grant", {"claims": [row | {"amount": "1"}]}, "SCHEMA"),
        ("duplicate", {"claims": [row, row | {"evidence": "f" * 64}]}, "DUPLICATE"),
        (
            "reuse",
            {"claims": [row, other | {"evidence": row["evidence"]}]},
            "DUPLICATE",
        ),
        ("late", {"claims": [row | {"at": "100"}]}, "CLAIM"),
        ("subject", {"claims": [row | {"subject": who(2)}]}, "CLAIM"),
        ("wrong-phase", {"claims": [row | {"phase": "unknown"}]}, "CLAIM"),
        ("chronology", {"claims": [other, row]}, "CLAIM"),
        ("target", {"claims": [row | {"address": a}]}, "SCHEMA"),
        ("domain", {"claims": [row | {"subject": evm(1)}]}, "SCHEMA"),
        ("range", {"claims": [row | {"at": str(MAX + 1)}]}, "SCHEMA"),
        ("shape", {"claims": {}}, "SCHEMA"),
    ]:
        yield "journal-" + name, ["claims", sample, encode(doc | change)], error(code)
    yield "no-policy", ["claims", plan("external-no-route"), b"{}"], error("REF")
    yield "duplicate-member", ["claims", sample, b'{"id":"a","id":"b"}'], error("JSON")
    yield "candidate-first", ["extend-claims", sample, b"{}", b"["], error("JSON")
    first = read("festival-1.journal.json")
    yield "no-op", ["extend-claims", sample, first, first], error("PREFIX")
    old = doc | {"claims": [row | {"address": evm(3)}]}
    yield (
        "reroute",
        ["extend-claims", sample, encode(old), encode(doc)],
        error("PREFIX"),
    )
    # Simultaneous proposals can each extend the opening. They cannot
    # both extend the same accepted claim for a given phase and subject.
    opening = read("festival-0.journal.json")
    for i in range(1, 36):
        claim = row | {
            "address": evm(i),
            "at": str(50 + i),
            "evidence": digest(["decision", str(i)]),
        }
        branch = doc | {"claims": [claim]}
        receipt = json.loads(read("festival-1.receipt.json"))
        receipt.update(journalHash=digest(branch), routes=[claim | {"amount": "2"}])
        yield f"branch-{i}", ["extend-claims", sample, opening, encode(branch)], receipt
        yield (
            f"stale-{i}",
            ["extend-claims", sample, first, encode(branch)],
            error("PREFIX"),
        )

    # Larger journal. Compare every route to the constructed population.
    p = json.loads(sample)
    people = [who(i + 1) for i in range(1000)]
    p.update(
        id="audience",
        inputs=[
            {
                "id": "members",
                "kind": "list",
                "source": "Synthetic issued aliases",
                "rows": people,
            }
        ],
        budget="2000",
        steps=[
            {
                "op": "grant",
                "id": "tickets",
                "from": "members",
                "amount": "2",
                "cap": "2000",
                "phase": "early",
            }
        ],
    )
    result = evaluate(encode(p))
    assert result["allocations"] == [
        {"phase": "early", "recipient": v, "amount": "2"} for v in people
    ]
    rows = [
        {
            "phase": "early",
            "subject": v,
            "address": evm(i // 2 + 1),
            "at": str(50 + i // 20),
            "evidence": digest([v]),
        }
        for i, v in enumerate(people[::2])
    ]
    pins = {"janus": VERSION, "planHash": digest(p), "resultHash": digest(result)}
    doc = pins | {"claims": rows}
    receipt = pins | {
        "journalHash": digest(doc),
        "routes": [r | {"amount": "2"} for r in rows],
        "unclaimed": result["allocations"][1::2],
    }
    yield "big-journal", ["claims", encode(p), encode(doc)], receipt


def check(args):
    name, *params = args
    if name == "verify-claims":
        return verify_claims(*params)["ok"]
    if name == "csv":
        r = import_csv(*params)
    if name == "check-csv":
        r = verify_csv(*params)
    if name == "claims":
        r = claims(*params)
    if name == "extend-claims":
        r = claims(params[0], params[2], params[1])
    (IMPORT if "csv" in name else CLAIMS).validate(r)
    return r


if __name__ == "__main__":
    seen = set()
    for name, args, want in probes():
        assert name not in seen
        seen.add(name)
        actual = check(args)
        assert actual == want, (name, str(actual)[:150])
    print(len(seen), "CSV, evidence and claim checks passed")

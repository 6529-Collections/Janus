"""Compile the model in isolation, audit dependencies and compare WD23 fixtures."""
import argparse
import random
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT))
import external
import inventory
import replay
import independent_bridge
from bridge import prepare
from cases import generate, rejections


def lean(folder, *args, data=""):
    result = subprocess.run(["lean", "-DwarningAsError=true", *args], cwd=folder,
                            env=dict(os.environ, LEAN_PATH=str(folder)), input=data,
                            encoding="utf8", stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                            timeout=240)
    if result.returncode:
        raise RuntimeError(result.stdout[-2500:])
    return result.stdout


def build(d):
    for src in (HERE / "lean").glob("*.lean"):
        shutil.copy(src, d)
    shutil.copy(HERE / "lean-toolchain", d)
    pin = (d / "lean-toolchain").read_text().strip().split(":v")[1]
    version = lean(d, "--version").strip()
    if f"version {pin}," not in version:
        raise RuntimeError(version)
    print(version, flush=True)
    for name in ("Core", "Ledger", "Distribution", "Matching", "Selection", "Order", "Settlement", "Engine", "Inventory", "Preparation", "Trace", "Origin", "Output", "Coverage", "Policy"):
        lean(d, "-o", name + ".olean", name + ".lean")
    coverage = lean(d, "--run", "MatchingChecks.lean").strip()
    expected = 2 * sum(2 ** (n * m) for n in range(5) for m in range(5))
    if coverage != f"{expected} certified seat graphs":
        raise RuntimeError(coverage)
    print(coverage, flush=True)
    check_policy(d)
    report = lean(d, "Proofs.lean")
    names = re.findall(r"\bJanus\.\w+", (d / "Proofs.lean").read_text(encoding="utf8"))
    if not names or len(names) != len(set(names)):
        raise ValueError("Missing or repeated declarations in Proofs.lean")
    for name in names:
        if f"'{name}'" not in report:
            raise ValueError(report)
    for line in re.findall(r"\[([^\]]+)\]", report):
        if set(line.split(", ")) - {"propext", "Classical.choice", "Quot.sound"}:
            raise ValueError(report)
    guide = (HERE / "README.md").read_text(encoding="utf8")
    if f"of {len(names)} declarations." not in guide:
        raise ValueError("Check the declaration count in the formal guide")
    print(len(names), "declarations audited", flush=True)


def check_policy(folder):
    sys.path.insert(0, str(ROOT / "tests"))
    from policy_cases import schools

    certs = []
    for _ in schools(random.Random(6529), 1000, certs):
        pass
    data = "".join(" ".join(map(str, row)) + "\n" for row in certs)
    report = lean(folder, "--run", "PolicyChecks.lean", data=data).strip()
    if not certs or report != f"{len(certs)} rejected preference certificates":
        raise ValueError(report)
    for bad in ("1 2\n", "1 2 3\n"):
        try:
            lean(folder, "--run", "PolicyChecks.lean", data=bad)
        except RuntimeError as exc:
            if "blocking pair" not in str(exc):
                raise
        else:
            raise ValueError("Lean accepted a blocking pair")
    print(report, flush=True)


class AdapterMismatch(ValueError):
    pass


def checked_input(name, raw, count=128):
    """Require the same observations or preflight rejection before running Lean."""
    try:
        primary = prepare(raw, count)
    except replay.Reject as exc:
        primary = {"error": str(exc)}
    try:
        second = independent_bridge.prepare(raw, count)
    except independent_bridge.Reject as exc:
        second = {"error": str(exc)}
    if primary != second:
        key = next(k for k in sorted(primary.keys() | second.keys()) if primary.get(k) != second.get(k))
        raise AdapterMismatch((str(name)[:120], key, str(primary.get(key))[:250], str(second.get(key))[:250]))
    return primary


def check_adapters():
    # A shared dependency would hide these errors in both observations.
    for name, helper, empty in (("group-list", "group_map", {}),
                                ("wd11-bound-transfer", "historical_rows", [])):
        raw = (ROOT / "vectors" / (name + ".plan.json")).read_bytes()
        if "error" in checked_input(name, raw):
            raise ValueError(f"Invalid adapter control: {name}")
        with patch.object(replay, helper, return_value=empty):
            try:
                checked_input(name, raw)
            except AdapterMismatch:
                continue
            raise ValueError(f"Undetected adapter fault: {helper}")
    print("Grouping and calendar adapter faults detected", flush=True)


def cap_checks(d):
    # An empty award could pass with a silent default of zero.
    p = checked_input("empty", (ROOT / "vectors/two-scores.plan.json").read_bytes())
    p["tables"] = []
    p["steps"][0]["cap"] = "0"
    controls = [p]
    for cap in (None, "00", "-1", "a", str(2**256), 0):
        bad = json.loads(json.dumps(p))
        if cap is None:
            del bad["steps"][0]["cap"]
        else:
            bad["steps"][0]["cap"] = cap
        controls.append(bad)
    data = "".join(json.dumps(plan) + "\n" for plan in controls)
    outputs = lean(d, "--run", "Main.lean", "plan", data=data).splitlines()
    equal("prepared cap controls", [json.loads(row).get("error") for row in outputs],
          [None] + ["invalid award"] * 6)
    print("6 invalid prepared caps detected", flush=True)


def calendar_checks(d):
    raw = (ROOT / "vectors" / "new-entries-at-event.plan.json").read_bytes()
    original = checked_input("calendar", raw)
    cases = []
    fields = ("calendar", "changesByWallet", "position", "bindings")
    for mask in range(1, (1 << len(fields)) - 1):
        plan = json.loads(json.dumps(original))
        table = next(t for t in plan["tables"] if "calendar" in t)
        for bit, field in enumerate(fields):
            if mask & (1 << bit):
                del table[field]
        cases.append(plan)
    for field in ("calendar", "changesByWallet"):
        plan = json.loads(json.dumps(original))
        table = next(t for t in plan["tables"] if "calendar" in t)
        del table[field][table["entrants"][0]]
        cases.append(plan)
    plan = json.loads(json.dumps(original))
    table = next(t for t in plan["tables"] if "calendar" in t)
    table["calendar"][table["entrants"][0]] = "wrong"
    cases.append(plan)
    plan = json.loads(json.dumps(original))
    table = next(t for t in plan["tables"] if "calendar" in t and t["awards"])
    table["entrants"].remove(table["awards"][0]["recipient"])
    cases.append(plan)
    data = "".join(json.dumps(p) + "\n" for p in cases)
    outputs = lean(d, "--run", "Main.lean", "plan", data=data).splitlines()
    equal("calendar projection controls", [json.loads(r) for r in outputs],
          [{"error": "adapter calendar mismatch"}] * len(cases))
    print(len(cases), "incorrect calendar projections detected", flush=True)


def run(d, plans):
    actual, pending, ops = {}, {}, set()
    for name, raw in plans.items():
        prepared = checked_input(name, raw)
        if "error" in prepared:
            actual[name] = prepared
        else:
            pending[name] = prepared
            ops.update(s["op"] for s in prepared["steps"])
    print(len(plans), "adapter comparisons passed", flush=True)
    print(len(actual), "preflight errors,", len(pending), "Lean inputs,", len(ops), "operations", flush=True)
    count = 128
    while pending:
        lines = "".join(json.dumps(p, ensure_ascii=False) + "\n" for p in pending.values())
        answers = lean(d, "--run", "Main.lean", "plan", data=lines).splitlines()
        retry = {}
        count *= 2
        for name, line in zip(pending, answers, strict=True):
            result = json.loads(line)
            if result == {"error": "more samples required"}:
                if count > 8192:
                    raise RuntimeError(f"Sample limit reached in {name!r}")
                retry[name] = checked_input(name, plans[name], count)
            else:
                actual[name] = result
        pending = retry
    return actual


def equal(name, got, expected):
    if got != expected:
        raise ValueError((name, str(got)[:400], str(expected)[:400]))


def compare(d, reader, plans, actual):
    if not reader:
        return
    with tempfile.TemporaryDirectory(dir=d) as tmp:
        lines = []
        for i, raw in enumerate(plans.values()):
            path = Path(tmp) / f"{i}.json"
            path.write_bytes(raw)
            lines.append(json.dumps(["plan", str(path)]) + "\n")
        runtime = ["node"] if reader.suffix in (".js", ".cjs", ".mjs") else [sys.executable, "-B"]
        child = subprocess.run([*runtime, reader, "batch"], input="".join(lines),
                               encoding="utf8", stdout=subprocess.PIPE, check=True, timeout=240)
    for k, line in zip(plans, child.stdout.splitlines(), strict=True):
        equal(k, actual[k], json.loads(line))
    print(len(plans), "additional reader comparisons passed", flush=True)


def stock_checks(d):
    """Reconcile prepared rows with Lean and exercise amounts around each cutoff."""
    probes = []

    def probe(cap, committed, awards, debits, expected):
        doc = dict(capacity=str(cap), committed=str(committed),
                   evidence=[dict(award=str(a), released=str(b)) for a, b in awards],
                   entries=[dict(awarded=str(n)) for n in debits])
        probes.append((doc, expected))

    for path in sorted((ROOT / "books").glob("*.book.json")):
        receipt = json.loads(path.with_name(path.name.replace(".book.", ".receipt.")).read_bytes())
        if "error" in receipt:
            continue
        book = json.loads(path.read_bytes())
        released = {(r["planHash"], r["phase"], r["recipient"]): int(r["amount"])
                    for r in book.get("releases", [])}
        for stock in receipt["balances"]:
            def same(p):
                return p["chain"] == stock["chain"] and p["unit"] == stock["unit"]

            awards = []
            for p in filter(same, book["evidence"]):
                output = replay.evaluate(json.dumps(p).encode())
                for row in output["allocations"]:
                    k = output["planHash"], row["phase"], row["recipient"]
                    awards.append((int(row["amount"]), released.get(k, 0)))
            debits = [int(r["awarded"]) for p, r in zip(book["plans"], receipt["entries"], strict=True) if same(p)]
            probe(stock["capacity"], stock["committed"], awards, debits, stock["remaining"])
    print(len(probes), "fixture stock rows", flush=True)

    for gross in range(4):
        for released in range(5):
            for opening in range(5):
                for cap in range(6):
                    for debit in range(4):
                        if opening > cap:
                            expected = {"error": "E_STOCK"}
                        elif released > gross or gross - released > opening:
                            expected = {"error": "E_COMMITTED"}
                        elif debit + opening > cap:
                            expected = {"error": "E_INVENTORY"}
                        else:
                            expected = str(cap - opening - debit)
                        probe(cap, opening, [(gross, released)], [debit], expected)

    for bad in ("", "01", "unreadable", "2.3", 7, "-1", str(2**256), None):
        for key in ("capacity", "committed", "award", "released", "awarded"):
            data = dict(capacity="5", committed="0", evidence=[dict(award="0", released="0")],
                        entries=[dict(awarded="3")])
            row = data if key in data else data["entries" if key == "awarded" else "evidence"][0]
            if bad is None:
                del row[key]
            else:
                row[key] = bad
            code = "E_STOCK" if key in data and bad == str(2**256) else "E_SCHEMA"
            probes.append((data, {"error": code}))
    sys.path.insert(0, str(ROOT / "tests"))
    from wd19 import boundaries
    for capacity, committed, expected in boundaries():
        probes.append((dict(capacity=capacity, committed=committed, evidence=[],
                            entries=[dict(awarded="60"), dict(awarded="30")]), expected))
    probes.append((dict(capacity=None, committed="0", evidence=[], entries=[]), {"error": "E_SCHEMA"}))
    limits = []
    for field in ("budget", "perRecipient"):
        for malformed in ("", "01", "unreadable", "2.3", 7, "-1", str(2**256)):
            limits.append(({field: malformed}, {"error": "E_SCHEMA"}))
    for mode, cases in (("stock", probes), ("plan", limits)):
        lines = "".join(json.dumps(doc) + "\n" for doc, _ in cases)
        results = lean(d, "--run", "Main.lean", mode, data=lines).splitlines()
        for (doc, expected), line in zip(cases, results, strict=True):
            equal(doc, json.loads(line), expected)
    print(len(probes) + len(limits), "stock and limit comparisons passed", flush=True)


def fixtures(d, reader):
    plans, expected = {}, {}
    for f in sorted((ROOT / "vectors").glob("*.plan.json")):
        plans[f.name] = f.read_bytes()
        expected[f.name] = json.loads(f.with_name(f.name.replace(".plan.", ".result.")).read_bytes())
    equal("plan count", len(plans), 361)
    actual = run(d, plans)
    for key, raw in plans.items():
        equal(key, actual[key], expected[key])
        equal(key, actual[key], replay.evaluate(raw))
    print(len(plans), "plan fixtures matched", flush=True)
    compare(d, reader, plans, actual)
    hashes = {v["planHash"]: k for k, v in actual.items() if "planHash" in v}
    journals = sorted((ROOT / "external").glob("*.journal.json"))
    equal("journal count", len(journals), 14)
    for f in journals:
        raw = f.read_bytes()
        key = hashes[json.loads(raw)["planHash"]]
        with patch.object(external, "evaluate", return_value=actual[key]):
            receipt = external.claims(plans[key], raw)
        equal(f.name, receipt, json.loads(f.with_name(f.name.replace(".journal.", ".receipt.")).read_bytes()))
    print(len(journals), "claim receipts matched")
    books = sorted((ROOT / "books").glob("*.book.json"))
    equal("book count", len(books), 104)
    embedded = {}
    for f in books:
        try:
            book = replay.parse(f.read_bytes())
        except replay.Reject:
            continue
        for k in ("plans", "evidence"):
            for p in book.get(k, []):
                raw = json.dumps(p, ensure_ascii=False).encode()
                embedded[raw] = raw
    results = run(d, embedded)
    for raw in embedded:
        equal("embedded plan", results[raw], replay.evaluate(raw))
    compare(d, reader, embedded, results)
    with patch.object(inventory, "evaluate", side_effect=results.__getitem__):
        for f in books:
            receipt = inventory.check(f.read_bytes())
            equal(f.name, receipt, json.loads(f.with_name(f.name.replace(".book.", ".receipt.")).read_bytes()))
    print(len(books), "book receipts matched")
    return len(plans) + len(embedded)


def stress(d, reader):
    plans = {k: json.dumps(p).encode() for k, p in generate()}
    equal("stress count", len(plans), 982)
    failures = {}
    for k, p, error in rejections():
        plans[k] = json.dumps(p).encode()
        failures[k] = error
    equal("expected rejection count", len(failures), 48)
    actual = run(d, plans)
    for k, raw in plans.items():
        equal(k, actual[k].get("error"), failures.get(k))
        equal(k, actual[k], replay.evaluate(raw))
    print(len(plans), "generated plans matched", flush=True)
    compare(d, reader, plans, actual)
    return len(plans)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--reader", type=Path, help="additional Python or Node.js reader with batch plan support")
    args = parser.parse_args()
    check_adapters()
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)
        build(folder)
        calendar_checks(folder)
        cap_checks(folder)
        stock_checks(folder)
        count = fixtures(folder, args.reader) + stress(folder, args.reader)
        guide = (HERE / "README.md").read_text(encoding="utf8")
        if f"all {count:,} plan comparisons" not in guide:
            raise ValueError("Check the comparison count in the formal guide")

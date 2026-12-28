"""WD22 cross-reader cases. Expected failure labels are independent of reader output."""
from copy import deepcopy
from itertools import combinations, permutations
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import inventory
import replay


def load(name):
    return json.loads((ROOT / name).read_bytes())


def encoded(x):
    return json.dumps(x, separators=(",", ":")).encode()


def runtime_errors():
    # Each pair runs in both orders. Within a step the earlier check wins.
    wallet = "0x" + "1" * 40
    def scores(name, rows):
        return dict(id=name, kind="scores", source="Trial", method="Register", rows=rows)

    tables = [dict(id="queue", kind="list", source="Trial", rows=[wallet]),
              scores("absent", []), scores("zero", [dict(address=wallet, value="0")])]
    steps = {
        "MISSING": dict(op="rank", by=[dict(input="absent", direction="desc")]),
        "WEIGHT": dict(op="draw", weights="zero", count="1", seed="1"*64),
        "DOMAIN": dict(op="calc", fn="div", args=[dict(constant="1"), dict(constant="0")]),
        "OVERFLOW": dict(op="calc", fn="mul", args=[dict(constant=str(2**256-1)), dict(constant="2")]),
        "CAP": dict(op="grant", phase="early", cap="1", amount="2"),
    }
    for order in [*((f,) for f in steps), *permutations(steps, 2)]:
        ops = [dict(steps[f], id=f.lower(), **{"from": "queue"}) for f in order]
        ops.append({"id": "issue", "from": "queue", "op": "grant", "phase": "late", "cap": "1", "amount": "1"})
        p = dict(janus=replay.VERSION, id="step", chain="1", inputs=tables,
                 unit=dict(kind="spot", id="trial"), steps=ops)
        yield "step-" + "-".join(order), p, order[0]


def book_errors():
    # One mutation per pass. Later mutations use disjoint fields.
    order = "VERSION SCHEMA STOCK DUPLICATE ASSET PLAN REPEAT LINK BINDING RECORD COMMITTED UNLISTED INVENTORY".split()
    for faults in [*((f,) for f in order), *combinations(order, 2)]:
        b = load("books/linked-release.book.json")
        stock = b["inventory"][0]
        child = b["plans"][0]
        if "VERSION" in faults:
            b["janus"] = "2.0-wd21"
        if "SCHEMA" in faults:
            b["surplus"] = True
        if "STOCK" in faults:
            stock["committed"] = "9"
        if "DUPLICATE" in faults:
            b["inventory"].append(deepcopy(stock))
        if "ASSET" in faults:
            b["inventory"].extend(load("books/mixed-contract.book.json")["inventory"])
        if "REPEAT" in faults:
            b["plans"].append(deepcopy(b["evidence"][0]))
        if "BINDING" in faults:
            b["plans"].extend(load("books/same-view-membership.book.json")["plans"])
        if "RECORD" in faults:
            conflict = load("books/one-round-two-owners.book.json")
            b["evidence"].extend(conflict["evidence"])
            b["plans"].extend(conflict["plans"])
        if "PLAN" in faults:
            child["surplus"] = True
        if "LINK" in faults:
            next(t for t in child["inputs"] if t["kind"] == "record")["expectedUnit"]["id"] = "wrong"
        if "COMMITTED" in faults:
            b["releases"][0]["amount"] = "3"
        if "UNLISTED" in faults:
            child["unit"]["id"] = "other"
        if "INVENTORY" in faults:
            stock["capacity"] = "3"
        yield "book-" + "-".join(faults), b, "DUPLICATE" if faults[0] == "REPEAT" else faults[0]


def requests(directory):
    for mode, cases, check in (("plan", runtime_errors(), replay.evaluate), ("book", book_errors(), inventory.check)):
        for label, value, first in cases:
            raw = encoded(value)
            expected = {"error": "E_" + first}
            actual = check(raw)
            assert actual == expected, (label, actual)
            p = directory / (label + ".json")
            p.write_bytes(raw)
            yield label, [mode, str(p)], expected

    def save(name, x):
        path = directory / (name + ".json")
        path.write_bytes(encoded(x))
        return str(path)

    # A replacement can reduce an obligation. An append cannot rewrite a release.
    old = load("books/linked-release.book.json")
    old["inventory"][0]["capacity"] = "8"
    candidate = deepcopy(old)
    candidate["plans"].append(dict(candidate["plans"][0], id="another"))
    for changed in (False, True):
        if changed:
            candidate["releases"][0]["evidence"] = "b"*64
        name = "extend-release-" + str(changed)
        got = inventory.check(encoded(candidate), encoded(old))
        assert got.get("error") == ("E_PREFIX" if changed else None)
        yield name, ["extend", save("accepted", old), save(name, candidate)], got

    for n, stamp, expected in (("claim-at", "5", None), ("claim-before", "6", "E_SCHEMA")):
        p = load("vectors/holder-roster.plan.json")
        p.pop("decision")
        p["claim"] = dict(chain="1", opens="5", until="8", method="Issuer")
        p["inputs"][0]["snapshot"]["blockTime"] = stamp
        got = replay.evaluate(encoded(p))
        assert got.get("error") == expected, got
        yield n, ["plan", save(n, p)], got

    # A supplied malformed parent has its own error, distinct from a bad embedded result.
    parent = load("vectors/holder-roster.plan.json")
    parent["extra"] = True
    child = load("vectors/consolation.plan.json")
    record = child["inputs"][0]
    record["result"]["planHash"] = replay.digest(parent)
    record["resultHash"] = replay.digest(record["result"])
    cp, pp = save("child", child), save("bad-parent", parent)
    got = replay.report_plan(cp, parents=[pp])
    assert got["failedLink"] == dict(id="past", planHash=replay.digest(child),
                                     parentHash=replay.digest(parent), reason="rejected")
    yield "rejected-parent", ["verify", cp, "--links", pp], got

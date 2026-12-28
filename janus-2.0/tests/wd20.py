"""Checks for Janus WD21 preparation, priority, commitments and handovers."""
from copy import deepcopy
from hashlib import sha256
import json
from unittest.mock import patch

import external
import replay
from wd15 import encoded, load


def priority():
    def check(expected):
        details = {}
        result = replay.evaluate(encoded(plan), diagnostics=details)
        assert result == replay.evaluate(encoded(plan)) and "error" not in result
        assert details.get("addressOrder", []) == expected, details
        return {r["recipient"][-2:] for r in result["allocations"] if r["phase"] == "early"}

    plan = load("vectors/linked-selection.plan.json")
    assert check([]) == {"01", "03"}
    for kind in ("list", "set"):
        for source in ("grant", "split", "union"):
            plan = load("vectors/linked-selection.plan.json")
            plan["inputs"][0]["kind"] = kind
            if source == "union":
                first = dict(id="prior", op="union", sources=["candidates", "candidates"])
            else:
                first = {"id": "prior", "op": source, "from": "candidates", "phase": "first", "cap": "3"}
                if source == "grant":
                    first.update(amount="1")
                else:
                    plan.update(budget="10", unit=load("vectors/equal-split.plan.json")["unit"])
                    first.update(weights="points")
                    plan["inputs"].append(dict(id="points", kind="scores", method="Equal", source="Example",
                                               rows=[dict(address=a, value="1") for a in plan["inputs"][0]["rows"]]))
            plan["steps"][0]["from"] = "prior"
            plan["steps"].insert(0, first)
            check(["top"] if kind == "set" else [])
    people = plan["inputs"][0]["rows"]
    plan["inputs"].append(dict(plan["inputs"][0], id="late", rows=people[-1:]))
    plan["inputs"][0]["rows"] = people[:2]
    plan["steps"][0]["sources"][1] = "late"
    check([])


def diagnostics():
    plan = load("vectors/three-sources.plan.json")
    rep = plan["inputs"][1]
    rep["rows"] = [r for r in rep["rows"] if r["address"] != "1" * 64]
    details = {}
    assert replay.evaluate(encoded(plan), diagnostics=details) == {"error": "E_MISSING"}
    assert details["diagnostic"]["step"] == "qualified" and details["diagnostic"]["table"] == "rep"
    assert details["diagnostic"]["recipient"] == "1" * 64
    plans = [load("vectors/holder-roster.plan.json") for _ in range(40)]
    for i, p in enumerate(plans):
        p["inputs"][0]["snapshot"]["number"] = str(i + 1)
    plans[-1]["inputs"][0]["snapshot"].update(number="38", blockTime="2")
    details = {}
    try:
        replay.check_views(plans, details)
    except replay.Reject as exc:
        assert str(exc) == "E_BINDING"
    assert details["diagnostic"]["plans"] == [
        dict(planHash=replay.digest(plans[i]), inputs=["coin"]) for i in (37, 39)]
    with patch.object(external, "_main", side_effect=ValueError("internal")):
        try:
            external.main(["verify-claims", "plan", "journal", "receipt"])
        except ValueError as exc:
            assert str(exc) == "internal"
        else:
            raise AssertionError("internal exception hidden as usage")


def seed_diagnostics():
    dated = encoded(load("vectors/dated-draw.plan.json"))
    undated = encoded(load("vectors/computed-weight.plan.json"))
    plain = encoded(load("vectors/holder-roster.plan.json"))
    pin = replay.commit_seeds(dated)["commitment"]
    reasons = set()
    for raw, commitment, at in ((plain, pin, None), (dated, "0" * 64, None),
                                (undated, replay.commit_seeds(undated)["commitment"], "1"),
                                (dated, pin, "01"), (dated, pin, "6")):
        details = {}
        assert replay.check_seeds(raw, commitment, at, diagnostics=details) == {"error": "E_SEED"}
        reasons.add(details["reason"])
    assert len(reasons) == 5


def requests(directory, reference):
    seed_diagnostics()
    priority()
    diagnostics()
    serial = 0

    def issue(mode, *values):
        nonlocal serial
        args = [mode]
        for value in values:
            serial += 1
            path = directory / f"wd20-{serial}.json"
            path.write_bytes(value if isinstance(value, bytes) else encoded(value))
            args.append(str(path))
        outcome = reference(args)
        if mode in ("carry", "commit-seeds", "digest"):
            replay.validator(mode).validate(outcome)
        return f"wd20-{serial}", args, outcome

    for mode in ("digest", "commit-seeds"):
        for args in ([], ["--links"], ["missing", "extra"]):
            cmd = [mode, *args]
            result = reference(cmd)
            assert result == dict(ok=False, status="usage")
            yield mode, cmd, result
        for raw in (b"{", b'{"x":true,"x":true}', b"false false", bytes([255])):
            case = issue(mode, raw)
            assert case[2] == {"error": "E_JSON"}
            yield case
    for raw in (None, 0, 1.5, [False, 0], dict(items=[None]), dict(a={"b": 1})):
        case = issue("digest", raw)
        assert case[2] == {"error": "E_DIGEST"}
        yield case
    for value in (False, True, "", "a", [], {}, ["x", False], {"\ue000": "y", "😀": "z"}):
        ordered = {"😀": "z", "\ue000": "y"} if isinstance(value, dict) and value else value
        canonical = json.dumps(ordered, ensure_ascii=False, separators=(",", ":")).encode()
        case = issue("digest", value)
        assert case[2] == {"digest": sha256(canonical).hexdigest()}
        yield case
    for filename in ("holder-roster", "dated-draw", "computed-weight", "wrong-unit", "three-sources"):
        plan = load(f"vectors/{filename}.plan.json")
        case = issue("commit-seeds", plan)
        if filename in ("holder-roster", "three-sources"):
            assert case[2] == {"error": "E_SEED"}
        yield case
    plan = load("vectors/dated-draw.plan.json")
    plan["steps"].insert(1, dict(load("vectors/holder-roster.plan.json")["steps"][1], tieSeed="f"*64))
    plan["steps"][2]["from"] = "leaders"
    for cap in ("0", "2"):
        plan["steps"][-1]["cap"] = cap
        projection = deepcopy(plan)
        projection["steps"][1]["tieSeed"] = projection["steps"][2]["seed"] = "0" * 64
        for i in range(32):
            plan["steps"][2]["seed"] = f"{i:064x}"
            plan["steps"][1]["tieSeed"] = f"{31-i:064x}"
            case = issue("commit-seeds", plan)
            assert case[2] == dict(janus=replay.VERSION, steps=["leaders", "invited"], projection=projection,
                                   commitment=replay.digest(projection))
            yield case
        yield issue("digest", projection)
    for key, value, expected in (("janus", "old", "E_VERSION"), ("steps", {}, "E_SCHEMA")):
        case = issue("commit-seeds", dict(plan, **{key: value}))
        assert case[2] == dict(error=expected)
        yield case
    plan["steps"][2]["from"] = "unknown"
    case = issue("commit-seeds", plan)
    assert case[2] == {"error": "E_REF"}
    yield case
    original = load("vectors/festival.plan.json")
    head = load("external/festival-1.journal.json")
    for n in (0, 1, 2):
        book = load("books/linked-release.book.json")
        book["inventory"][0].update(capacity="6", committed=str(4-n))
        if n:
            book["releases"][0]["amount"] = str(n)
        else:
            del book["releases"]
        case = issue("carry", book, original, head)
        report = case[2]
        assert report["bookHash"] == replay.digest(book)
        assert report["receipt"] == load("external/festival-1.receipt.json")
        assert report["outstanding"] == [dict(report["receipt"]["unclaimed"][0], released=str(n),
                                              remaining=str(2-n), blockedByRelease="1" if n == 1 else "0")]
        yield case
        receipt = issue("book", book)[2]
        case = issue("verify-book", book, receipt)
        assert case[2]["ok"] and case[2]["continuity"] == "unchecked"
        yield case

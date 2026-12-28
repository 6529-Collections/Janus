"""Draw notices, chronology, assignment priority and inventory evidence."""
from copy import deepcopy
import json
import subprocess
import sys

from wd15 import ROOT, load, encoded
import replay


def check_cli(path, expected, key, value):
    for argv in (["replay.py", path], ["portable.py", "plan", path]):
        r = subprocess.run([sys.executable, "-B", *argv], cwd=ROOT, capture_output=True,
                           stdin=subprocess.DEVNULL, check=True, timeout=30)
        assert json.loads(r.stdout) == expected
        assert json.loads(r.stderr)[key] == value, (argv, key)


def requests(directory, reference):
    def store(name, doc):
        path = directory / ("wd28-" + name)
        path.write_bytes(encoded(doc))
        return str(path)

    projection = "vectors/dated-draw.projection.json"
    original = load("vectors/dated-draw.commitment.json")
    assert load(projection) == original["projection"]
    assert original["commitment"] in (ROOT.parent / "EXAMPLES.md").read_text(encoding="utf8")
    yield "projection", ["digest", str(ROOT / projection)], {"digest": original["commitment"]}

    plan = load("vectors/dated-draw.plan.json")
    plan["steps"].insert(1, dict(plan["steps"][1], id="earlier", seed="3" * 64))
    details = {}
    committed = reference(["commit-seeds", store("mixed", plan)], notices=details)
    assert details["classifySeeds"] == ["earlier", "invited"]
    for value in ("3", "4"):
        plan["steps"][1]["seed"] = value * 64
        path = store("fixed" + value, plan)
        yield "same-projection-" + value, ["commit-seeds", path], committed
        cmd = ["check-seeds", path, committed["commitment"], "4"]
        result = reference(cmd, notices=details)
        assert result["steps"] == ["earlier", "invited"] and details["classifySeeds"] == result["steps"]
        yield "verify-mixed-" + value, cmd, result

    # A later change need not affect the earlier decision.
    parent = load("books/consistent-branches.book.json")["evidence"][1]
    parent["inputs"][0]["rows"][0]["changes"][0]["at"] = "90"
    details = {}
    result = replay.evaluate(encoded(parent), diagnostics=details)
    assert details["laterBindings"] == ["owners"]
    check_cli(store("later-cli", parent), result, "laterBindings", ["owners"])
    yield "later-binding", ["plan", store("later", parent)], result

    p = load("vectors/linked-selection.plan.json")
    p["decision"] = dict(at="1", index="0", population="top")
    p["steps"][1]["from"] = "one"
    p["steps"].insert(1, dict(id="one", op="take", count="1", **{"from": "top"}))
    details = {}
    result = replay.evaluate(encoded(p), diagnostics=details)
    assert details["selectedPopulation"] == ["top"] and "winnersOnly" not in details
    check_cli(store("selected-cli", p), result, "selectedPopulation", ["top"])
    yield "selected-population", ["plan", store("selected", p)], result
    p["inputs"][0]["kind"] = "set"
    p["steps"][0] = dict(op="match", id="top", groups=[dict(input="candidates", seats="3")])
    details = {}
    result = replay.evaluate(encoded(p), diagnostics=details)
    assert "matches" in result and "matchPriority" not in details and details["matchOrder"] == ["top"]
    check_cli(store("order-cli", p), result, "matchOrder", ["top"])
    yield "same-assignments", ["plan", store("assignments", p)], result

    first = load("vectors/dated-draw.plan.json")
    second = deepcopy(first)
    second["id"] = "revision"
    second["decision"].update(at="6")
    second["inputs"][0]["rows"][0]["value"] = "200000000"
    book = dict(janus=first["janus"], id="revision", source="Same block",
                inventory=[dict(chain="1", unit=first["unit"], capacity="4", committed="0")],
                evidence=[], plans=[first, second])
    for plan in book["plans"]:
        assert "allocations" in replay.evaluate(encoded(plan))
    yield "conflicting-revision", ["book", store("revision", book)], {"error": "E_BINDING"}

    old = str(ROOT / "books/festival.book.json")
    new = str(ROOT / "books/partial-release.book.json")
    journal = str(ROOT / "external/festival-0.journal.json")
    receipt = reference(["replace", old, new, journal])
    args = [old, new, store("receipt", receipt), journal]
    for tool in ("inventory.py", "portable.py", "independent/reader.py"):
        mode = ("--" if tool == "inventory.py" else "") + "verify-replacement"
        r = subprocess.run([sys.executable, "-B", tool, mode, *args], cwd=ROOT, capture_output=True,
                           stdin=subprocess.DEVNULL, check=True, timeout=30)
        assert json.loads(r.stderr)["blockedByRelease"] is True
    cmd = ["verify-replacement", *args]
    yield "blocked-report", cmd, reference(cmd)
    reasons = set()
    for tail in ([], [new], [str(ROOT / "external/festival-1.journal.json")]):
        details = {}
        assert reference(["replace", old, new, *tail], notices=details) == {"error": "E_CLOSING"}
        reasons.add(details["diagnostic"]["reason"])
    assert len(reasons) == 3

    grouped = str(ROOT / "vectors/internal-transfer.plan.json")
    check_cli(grouped, reference(["plan", grouped]), "staticGroups", ["ownership"])
    path = str(ROOT / "vectors/dated-draw.plan.json")
    for tool in ("replay.py", "independent/reader.py", "portable.py"):
        mode = ("--" if tool == "replay.py" else "") + "check-seeds"
        r = subprocess.run([sys.executable, "-B", tool, mode, path, original["commitment"], "5"],
                           stdin=subprocess.DEVNULL, cwd=ROOT, capture_output=True, check=True, timeout=30)
        assert json.loads(r.stdout)["eventAt"] == "5"
        assert json.loads(r.stderr)["eventSharesDecisionSecond"] is True

"""Local issuer notices and the limits of partial readers."""
from copy import deepcopy
import json
from pathlib import Path
import subprocess
import sys

import replay
from wd15 import load, encoded

ROOT = Path(__file__).resolve().parents[1]


def cli(mode, args, key, expected, exit_code=0):
    native = "inventory.py" if mode == "extend" else "replay.py"
    for tool in (native, "portable.py", "independent/reader.py"):
        flag = "--" + mode if tool == native else mode
        r = subprocess.run([sys.executable, "-B", tool, flag, *args], cwd=ROOT, stdin=subprocess.DEVNULL,
                           capture_output=True, timeout=30)
        assert r.returncode == exit_code, (tool, r.stderr[:240])
        assert json.loads(r.stderr)[key] == expected


def requests(directory, reference):
    def store(name, doc):
        path = directory / ("wd27-" + name)
        path.write_bytes(encoded(doc))
        return str(path)

    draw = load("vectors/dated-draw.plan.json")
    for variant in ("same", "missing", "zero"):
        p = deepcopy(draw)
        if variant == "missing":
            del p["inputs"][0]["snapshot"]["blockTime"]
        if variant == "zero":
            p["steps"][1]["seed"] = "0" * 64
        path = store(variant, p)
        pin = reference(["commit-seeds", path])["commitment"]
        args = [path, pin, "0" if variant == "missing" else "4"]
        out = reference(["check-seeds", *args])
        assert out["eventAt"] == args[-1]
        key, expected = {"same": ("eventSharesInputSecond", True), "missing": ("untimedInputs", ["coin"]),
                         "zero": ("zeroSeed", ["invited"])}[variant]
        cli("check-seeds", args, key, expected)
        yield variant, ["check-seeds", *args], out

    new = load("books/full.book.json")
    new["plans"][0]["decision"]["at"] = "2"
    old = dict(new, plans=new["plans"][:1])
    args = [store("old", old), store("new", new)]
    cli("extend", args, "earlierDecisions", [new["plans"][1]["id"]])
    yield "append", ["extend", *args], reference(["extend", *args])

    p = load("vectors/negative-weight.plan.json")
    grant = p["steps"][-1]
    del grant["amount"]
    grant.update({"from": "nic", "quantities": "nic", "rounds": True})
    p["steps"] = [grant]
    yield "negative-rounds", ["plan", store("rounds", p)], {"error": "E_DOMAIN"}

    p = load("vectors/csv-rows-same.plan.json")
    p["inputs"][1]["snapshot"] = deepcopy(p["inputs"][0]["snapshot"])
    info = {}
    result = replay.evaluate(encoded(p), diagnostics=info)
    assert "allocations" in result and info["csvConflicts"] == [p["inputs"][0]["snapshot"]["evidence"]]
    yield "csv-headers", ["plan", store("cross-header", p)], result

    # The child uses the core only. Its parent requires asset support.
    parent = load("vectors/holder-roster.plan.json")
    parent["unit"] = dict(kind="erc20", contract="0x" + "1" * 40, decimals="0")
    parent["budget"] = "2"
    result = replay.evaluate(encoded(parent))
    assert "allocations" in result
    child = load("vectors/consolation.plan.json")
    child["inputs"][0].update(result=result, resultHash=replay.digest(result))
    child["inputs"][0].pop("expectedUnit", None)
    a, b = store("asset", parent), store("core", child)
    for path, parents in ((a, []), (b, [a])):
        limited = replay.report_plan(path, parents=parents, profiles=set())
        assert limited["status"] == "unsupported" and limited["profiles"] == ["asset"], limited
        assert replay.report_plan(path, parents=parents)["ok"]

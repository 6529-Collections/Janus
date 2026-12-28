"""Check allowed draw changes separately from event and approval evidence."""
from copy import deepcopy
import json
import subprocess
import sys

import compare_draw
import replay
from wd15 import ROOT, load, encoded


def checks(directory):
    from wd27 import cli
    pin = replay.commit_seeds(encoded(load("vectors/dated-draw.plan.json")))["commitment"]
    cli("check-seeds", ["vectors/dated-draw.plan.json", pin, "6"], "reason",
        "The supplied event second exceeds the decision second. After the evidence cutoff, verify every source. An unresolved source takes precedence over cancellation.", 1)
    old = load("vectors/festival.plan.json")
    old["steps"][0]["tieSeed"] = "0" * 64
    early = deepcopy(old)
    early["claim"]["opens"] = "47"
    early_path = directory / "early-window"
    early_path.write_bytes(encoded(early))
    cli("commit-seeds", [str(early_path)], "claimOpensTooEarly", True)
    new = deepcopy(old)
    new["decision"]["at"] = "50"
    new["claim"].update(opens="55", until="105")
    new["decision"]["index"] = "7"
    report = compare_draw.compare(encoded(old), encoded(new))
    assert report == {"shiftSeconds": "5", "positions": [old["decision"], new["decision"]],
                      "commitments": [replay.digest(old), replay.digest(new)]}
    for p in (old, new):
        p["decision"]["population"] = "students"
    populated = compare_draw.compare(encoded(old), encoded(new))
    assert populated["positions"] == report["positions"]
    for p in (old, new):
        del p["decision"]["population"]
    later = deepcopy(old)
    later["decision"]["index"] = "1"
    assert "difference" in compare_draw.compare(encoded(old), encoded(later))
    for shift in (1, 2, 3):
        proposal = deepcopy(old)
        proposal["decision"]["at"] = str(45 + shift)
        proposal["claim"].update(opens=str(50 + shift), until=str(100 + shift))
        assert ("difference" in compare_draw.compare(encoded(old), encoded(proposal))) == (shift < 3)
    for field, key, value in (("claim", "opens", "56"), ("claim", "until", "106"),
                              ("decision", "population", "students"), ("claim", "method", "Other method")):
        changed = deepcopy(new)
        changed[field][key] = value
        assert "difference" in compare_draw.compare(encoded(old), encoded(changed))
    removed = deepcopy(new)
    del removed["claim"]
    changed = deepcopy(new)
    changed["steps"][0]["tieSeed"] = "1" * 64
    for a, b in ((new, old), (old, old), (old, removed), (removed, new), (old, changed)):
        assert "difference" in compare_draw.compare(encoded(a), encoded(b))

    a = directory / "wd31-earlier"
    b = directory / "wd31-later"
    a.write_bytes(encoded(old))
    for candidate, ok in ((new, True), (old, False), (changed, False)):
        b.write_bytes(encoded(candidate))
        run = subprocess.run([sys.executable, "-B", "compare_draw.py", a, b], cwd=ROOT,
                             stdin=subprocess.DEVNULL, capture_output=True, timeout=30)
        assert run.returncode == int(not ok)
        result = json.loads(run.stdout)
        assert result["projectionMatches"] == ok
        assert all(result[k] == "unchecked" for k in ("approval", "eventEvidence", "fixedSeeds", "schedule"))

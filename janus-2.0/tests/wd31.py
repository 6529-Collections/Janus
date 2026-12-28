"""Check allowed draw changes separately from event and approval evidence."""
from copy import deepcopy
import json
import subprocess
import sys

import compare_draw
from wd15 import ROOT, load, encoded


def checks(directory):
    old = load("vectors/festival.plan.json")
    old["steps"][0]["tieSeed"] = "0" * 64
    new = deepcopy(old)
    new["decision"]["at"] = "50"
    new["claim"].update(opens="55", until="105")
    assert compare_draw.compare(encoded(old), encoded(new)) == {"shiftSeconds": "5"}
    later = deepcopy(old)
    later["decision"]["index"] = "1"
    assert compare_draw.compare(encoded(old), encoded(later)) == {"shiftSeconds": "0"}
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
        assert result["approval"] == result["eventEvidence"] == "unchecked"

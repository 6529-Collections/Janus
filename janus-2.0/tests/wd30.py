"""Calendar observations and limits of a draw projection."""
from copy import deepcopy
import compare_draw
from wd15 import load, encoded
from wd27 import cli


def requests(directory, reference):
    parent = load("books/consistent-branches.book.json")["evidence"][1]
    parent["inputs"][0]["rows"][0]["changes"][0]["at"] = "50"
    parent["steps"][0]["from"] = "random"
    parent["steps"].insert(0, {"id": "random", "op": "draw", "from": "lottery", "count": "1", "seed": "1" * 64})
    path = directory / "wd30-calendar"
    path.write_bytes(encoded(parent))
    pin = reference(["commit-seeds", str(path)])["commitment"]
    for event in ("49", "50", "51"):
        args = [str(path), pin, event]
        info = {}
        result = reference(["check-seeds", *args], notices=info)
        assert result["eventAt"] == event and "untimedInputs" not in info
        assert info.get("eventBeforeInputs", False) == (event == "49")
        assert info.get("eventSharesInputSecond", False) == (event == "50")
        if event != "51":
            cli("check-seeds", args, "eventBeforeInputs" if event == "49" else "eventSharesInputSecond", True)
        yield "calendar-" + event, ["check-seeds", *args], result

    plan = load("vectors/dated-draw.plan.json")
    projected = load("vectors/dated-draw.projection.json")
    for changes in (False, True):
        proposal = deepcopy(plan)
        proposal["decision"]["at"] = "10"
        if changes:
            proposal["steps"][0]["min"] = "100000001"
        path = directory / ("wd30-replacement-" + str(changes))
        path.write_bytes(encoded(proposal))
        cmd = ["commit-seeds", str(path)]
        result = reference(cmd)
        normalized = deepcopy(result["projection"])
        normalized["decision"]["at"] = projected["decision"]["at"]
        assert (normalized != projected) == changes
        audit = compare_draw.compare(encoded(projected), encoded(result["projection"]))
        assert ("difference" in audit) == changes
        yield "changed-eligibility-" + str(changes), cmd, result

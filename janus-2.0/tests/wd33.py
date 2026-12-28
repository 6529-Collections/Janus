"""Distinguish a seed affecting awards from an unused draw."""
from wd15 import encoded, load


def requests(directory, reference):
    for unused in (False, True):
        commitments = set()
        for digit in ("2", "3", "4"):
            plan = load("vectors/dated-draw.plan.json")
            if unused:
                plan["steps"].insert(2, dict(plan["steps"][1], id="audit"))
            plan["steps"][2 if unused else 1]["seed"] = digit * 64
            name = f"seed-effect-{unused}-{digit}"
            path = directory / name
            path.write_bytes(encoded(plan))
            commitments.add(reference(["commit-seeds", str(path)])["commitment"])
            cmd = ["plan", str(path)]
            result = reference(cmd)
            winners = "12" if unused else {"2": "12", "3": "13", "4": "23"}[digit]
            assert result["allocations"] == [
                {"phase": "early", "recipient": "0x" + key * 40, "amount": "1"} for key in winners]
            yield name, cmd, result
        assert len(commitments) == 1

"""Local WD31 projection comparison. This command cannot approve a draw."""
import json
import sys

import replay


def compare(first, second):
    plans = []
    for side, raw in (("original", first), ("replacement", second)):
        checked = replay.commit_seeds(raw)
        if "error" in checked:
            return {"difference": checked["error"], "file": side}
        plan = checked["projection"]
        if plan != replay.parse(raw):
            return {"difference": "Expected zero-seed projection", "file": side}
        if "decision" not in plan:
            return {"difference": "Missing decision", "file": side}
        plans.append(plan)

    old, new = plans

    def position(plan):
        decision = plan["decision"]
        return int(decision["at"]), int(decision["index"])

    if position(new) <= position(old):
        return {"difference": "Decision did not advance"}
    delta = position(new)[0] - position(old)[0]
    if "claim" in old and "claim" in new:
        for field in ("opens", "until"):
            if int(new["claim"][field]) - int(old["claim"][field]) != delta:
                return {"difference": "Incorrect shift of claim." + field}
            new["claim"][field] = old["claim"][field]
    for field in ("at", "index"):
        new["decision"][field] = old["decision"][field]
    if old != new:
        return {"difference": "Changed projection", "fields": sorted(
            k for k in old.keys() | new.keys() if k not in new or k not in old or old[k] != new[k])}
    return {"shiftSeconds": str(delta)}


def main(paths):
    if len(paths) != 2 or any(path.startswith("--") for path in paths):
        print("Usage: python compare_draw.py ORIGINAL_PROJECTION NEW_PROJECTION", file=sys.stderr)
        return 2
    try:
        report = compare(*(replay.read_document(path) for path in paths))
    except OSError:
        report = {"difference": "Cannot read projection"}
    except (RecursionError, MemoryError):
        report = {"difference": "Local resource limit"}
    report.update(projectionMatches="difference" not in report, approval="unchecked", eventEvidence="unchecked")
    print(json.dumps(report))
    return int(not report["projectionMatches"])


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

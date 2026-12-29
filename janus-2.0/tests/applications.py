"""Replay the public examples and their stated counterfactuals on every core reader."""
from copy import deepcopy
import json
from pathlib import Path
import tempfile

from interop import ROOT, batch, canonical, unique


EXAMPLES = ROOT.parent / "applications"
READERS = ("portable.py", "independent/reader.py", "trials/wd23/reader.cjs")
EXPECTED = {"admissions": {"a": 1, "b": 1}, "research": {"a": 1, "c": 1},
            "workshop": {"a": 3, "b": 2, "c": 2}}


def awards(report, expected):
    rows = [(row["recipient"], row["amount"]) for row in report["allocations"]]
    assert rows == [("x:" + alias*64, str(n)) for alias, n in expected.items()], rows


def check(reader, folder):
    requests, results = [], {}
    for name in EXPECTED:
        path = EXAMPLES / f"{name}.plan.json"
        published = EXAMPLES / f"{name}.result.json"
        results[name] = json.loads(published.read_bytes(), object_pairs_hook=unique)
        changed = deepcopy(results[name])
        changed["allocations"][0]["amount"] = "2"
        wrong = folder / f"{name}.result.json"
        wrong.write_text(json.dumps(changed), encoding="utf8")
        requests.extend([["plan", str(path)], ["verify", str(path), str(published)],
                         ["verify", str(path), str(wrong)]])

    research = json.loads((EXAMPLES / "research.plan.json").read_bytes())
    feasibility = next(x["rows"] for x in research["inputs"] if x["id"] == "feasibility")
    b = next(r for r in feasibility if r["address"] == "x:" + "b"*64)
    assert b["value"] == "85"
    b["value"] = "95"
    workshop = json.loads((EXAMPLES / "workshop.plan.json").read_bytes())
    # An exact grant over all three requests would exceed the cap. Separate
    # one-person rounds let the last request take just the remaining hour.
    exact = deepcopy(workshop)
    assert exact["steps"][0].pop("rounds") is True
    queue, = workshop["inputs"]
    grant, = workshop["steps"]
    workshop["inputs"] = [dict(queue, id=f"queue{i}", rows=[a]) for i, a in enumerate(queue["rows"])]
    workshop["steps"] = [dict(grant, id=f"hours{i}", **{"from": row["id"]})
                         for i, row in enumerate(workshop["inputs"])]
    for name, variant in (("research", research), ("exact", exact), ("workshop", workshop)):
        path = folder / f"{name}.plan.json"
        path.write_text(json.dumps(variant), encoding="utf8")
        requests.append(["plan", str(path)])

    reports = batch(ROOT / reader, requests)
    assert len(reports) == len(requests)
    for index, (name, expected) in enumerate(EXPECTED.items()):
        result, accepted, altered = reports[index*3:index*3+3]
        assert canonical(result) == canonical(results[name]), (reader, name)
        awards(result, expected)
        assert accepted["status"] == "matched" and accepted["ok"] is True
        assert altered["status"] == "disagreement" and altered["ok"] is False
    assert reports[0]["matches"] == [{"id": "assignment", "rows": [
        {"group": "open", "recipient": "x:" + "b"*64},
        {"group": "regional", "recipient": "x:" + "a"*64},
    ]}]
    assert reports[-2] == {"error": "E_CAP"}, reports[-2]
    awards(reports[-3], {"a": 1, "b": 1})
    awards(reports[-1], {"a": 3, "b": 3, "c": 1})
    print(reader, "verified three examples, three changed awards and three alternative plans")


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run with Python assertions enabled")
    for suffix in ("plan", "result"):
        assert {p.name for p in EXAMPLES.glob(f"*.{suffix}.json")} == {
            f"{name}.{suffix}.json" for name in EXPECTED}
    with tempfile.TemporaryDirectory() as tmp:
        for implementation in READERS:
            check(implementation, Path(tmp))

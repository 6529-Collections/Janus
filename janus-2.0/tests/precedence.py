"""Generate pairs of independent failures in the order specified by Standard section 7."""
from itertools import combinations
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import replay


def fixture(name):
    return json.loads((ROOT / "vectors" / (name + ".plan.json")).read_bytes())


# One mutation per static pass. Then failures of one exact grant, then delivery.
ORDER = "JSON VERSION SCHEMA ID REF DUPLICATE MAP TIMELINE BINDING GROUP RECORD PORTFOLIO OVERFLOW CAP BUDGET LIMIT DELIVERY".split()


def document(faults, reverse=False):
    people = ["0x" + c * 40 for c in "12"]
    grant = {"op": "grant", "id": "pay", "phase": "main", "from": "people", "amount": "2", "cap": "4"}
    tables = [dict(id="people", kind="list", source="Roster", rows=people)]
    plan = dict(janus=replay.VERSION, chain="1", id="order", inputs=tables, steps=[grant],
                unit=dict(kind="spot", id="admit"))
    if "VERSION" in faults:
        plan["janus"] = "2.0-wd13"
    if "SCHEMA" in faults:
        plan["extra"] = "invalid"
    if "ID" in faults:
        tables.append(dict(id="pay", kind="set", source="Extra", rows=[]))
    if "REF" in faults:
        grant["from"] = "unknown"
    if "DUPLICATE" in faults:
        tables.append(dict(id="repeated", kind="list", source="Extra", rows=people * 2))
    if "MAP" in faults:
        tables.extend(fixture("reject-map")["inputs"])
    if "TIMELINE" in faults:
        history, calendar = fixture("wd11-bound-transfer")["inputs"]
        calendar["rows"] = calendar["rows"][:1]
        tables.extend([history, calendar])
    if "BINDING" in faults:
        a = fixture("holder-roster")["inputs"][0]
        tables.extend([dict(a, id="left"), dict(a, id="right", snapshot=dict(a["snapshot"], hash="0x" + "b"*64))])
    if "GROUP" in faults:
        tables.append(dict(id="loop", kind="groups", source="Mapping", method="Lookup",
                           rows=[dict(address=people[0], representative=people[0])]))
    if "RECORD" in faults:
        prior = fixture("consolation")["inputs"][0]
        prior["resultHash"] = "0"*64
        tables.append(prior)
    if "PORTFOLIO" in faults:
        bad = fixture("reject-repeat-asset")
        tables.extend(bad["inputs"])
        plan["steps"].insert(0, bad["steps"][0])
    if "OVERFLOW" in faults:
        a, b = ("0x" + c * 40 for c in "ef")
        tables.append(dict(id="pair", kind="groups", source="Mapping", method="Lookup",
                           rows=[dict(address=a, representative=b)]))
        tables.append(dict(id="amounts", kind="scores", source="Scores", method="Register",
                           rows=[dict(address=a, value=str(2**256 - 1)), dict(address=b, value="1")]))
        plan["groups"] = "pair"
    if "CAP" in faults:
        grant["cap"] = "3"
    if "BUDGET" in faults:
        plan["budget"] = "3"
    if "LIMIT" in faults:
        plan["perRecipient"] = "1"
    if "DELIVERY" in faults:
        plan["delivery"] = []
    if reverse:
        tables.reverse()
    raw = json.dumps(plan).encode()
    return raw[:-1] if "JSON" in faults else raw


def requests(directory):
    # Validate each fault alone first. Reverse the table order for each distinct pair.
    pairs = list(combinations(ORDER, 2))
    cases = [(code,) for code in ORDER] + pairs
    for faults in cases:
        for reverse in (False, True):
            raw = document(faults, reverse)
            if reverse and (len(faults) == 1 or raw == document(faults)):
                continue
            label = "-".join(faults) + ("-reverse" if reverse else "")
            expected = {"error": "E_" + faults[0]}
            actual = replay.evaluate(raw)
            assert actual == expected, (label, expected, actual)
            path = directory / ("order-" + label + ".json")
            path.write_bytes(raw)
            yield label, ["plan", str(path)], expected


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Enable assertions")
    with TemporaryDirectory() as temp:
        assert "error" not in replay.evaluate(document(()))
        print(len(list(requests(Path(temp)))), "error precedence checks passed")

"""Small WD23 plans for cross-reader comparison. Include positive and negative cases."""
from itertools import product
import json
from pathlib import Path

VECTORS = Path(__file__).resolve().parents[1] / "vectors"


def load(name):
    return json.loads((VECTORS / (name + ".plan.json")).read_bytes())


def output_cases():
    crossed = load("shared-delegate")
    second = crossed["delivery"][1]
    second["wallet"] = "0x" + "02".zfill(40)
    crossed["delivery"].append(dict(subject="3" * 64, wallet="0x" + "03".zfill(40)))
    crossed["inputs"][0]["rows"].append("3" * 64)
    crossed["steps"].insert(0, {"op": "take", "id": "picked", "from": "voters", "count": "2"})
    crossed["steps"][1]["from"] = "picked"
    yield "crossed-wallets", crossed
    paired = load("overlap-match")
    paired["steps"].insert(1, dict(op="match", id="again", groups=[dict(input="new", seats="1")]))
    yield "two-matches", paired


def generate():
    yield from output_cases()
    # Every nonempty subset of the same three people at each of three seats.
    people = [f"0x{i:040x}" for i in range(1, 4)]
    for masks in product(range(1, 8), repeat=3):
        p = load("overlap-match")
        p["inputs"] = [
            dict(id=k, kind="list", source="Synthetic participants",
                 rows=[a for i, a in enumerate(people) if m & (1 << i)])
            for k, m in zip(("art", "new", "both"), masks)
        ]
        p["steps"][0]["groups"].append(dict(input="both", seats="1"))
        yield f"match-{masks}", p

    for cap in (0, 1, 2, 4, 5, 7, 9, 19):
        for weights in product((1, 2, 17), repeat=3):
            p = load("redistribute")
            p.update(perRecipient="5", budget=str(cap))
            p["steps"][0]["cap"] = str(cap)
            for r, n in zip(p["inputs"][0]["rows"], weights):
                r["value"] = str(n)
            yield f"split-{cap}-{weights}", p

        for demand in product((0, 2, 9), repeat=3):
            p = load("fair-rounds")
            p["budget"] = str(cap)
            for r, n in zip(p["inputs"][1]["rows"], demand):
                r["value"] = str(n)
            # Both repeated phases and a later phase share personal room.
            for k in ("early", "late"):
                p["steps"].append(dict(p["steps"][0], id=k, phase=k))
            yield f"rounds-{cap}-{demand}", p

    for i in range(64):
        p = load("draw-retry")
        p["steps"][0].update(seed=f"{i:064x}", count=str(1 + i % 3))
        yield f"draw-{i}", p

    for second, index, metric in product((0, 1, 43, 44, 45, 99), (2, 3, 4),
                                         ("duration", "continuous", "min", "average", "max")):
        p = load("wd11-bound-transfer")
        recipient = p["inputs"][1]["rows"][1]
        recipient["changes"] = [dict(at=str(second), index=str(index), subject=people[1])]
        p["steps"][0]["metric"] = metric
        if metric in ("duration", "continuous"):
            p["steps"][0]["threshold"] = "1"
        yield f"calendar-{second}-{index}-{metric}", p

    for left, right, metric in product((2, 3, 4), (2, 3, 4), ("wins", "entries", "losses")):
        p = load("two-historical-groups")
        for group, target in zip(p["inputs"][2:], (left, right)):
            group["rows"][0]["representative"] = f"0x{target:040x}"
        p["steps"][1]["metric"] = metric
        p["steps"][-1]["cap"] = "4"
        yield f"credit-{left}-{right}-{metric}", p

    # A scores input is unsigned. Subtraction creates a signed column.
    for n, direction in product(range(12), ("asc", "desc")):
        p = load("redistribute")
        p["steps"] = [
            {"id": "signed", "op": "calc", "from": "weights", "fn": "sub",
             "args": [{"input": "weights"}, {"constant": str(n)}]},
            {"id": "ordered", "op": "rank", "from": "signed", "tieSeed": f"{n:064x}",
             "by": [{"input": "signed", "direction": direction}]},
            {"id": "best", "op": "take", "from": "ordered", "count": "1"},
            {"id": "give", "op": "grant", "from": "best", "phase": "final", "amount": "1", "cap": "1"},
        ]
        yield f"signed-{n}-{direction}", p


def rejections():
    for n in range(2, 14):
        p = load("redistribute")
        p["inputs"][0]["rows"][1]["value"] = "0"
        p["steps"][0]["cap"] = str(n)
        yield f"weight-{n}", p, "E_WEIGHT"
        p = load("fair-rounds")
        p["steps"][0].update(rounds=False, cap=str(n-1))
        p["inputs"][1]["rows"][0]["value"] = str(n)
        yield f"cap-{n}", p, "E_CAP"
        p = load("two-historical-groups")
        p["inputs"][1]["historicalGroups"] = f"unknown{n}"
        yield f"ref-{n}", p, "E_REF"
        p = load("redistribute")
        p["steps"] = [
            {"id": "signed", "op": "calc", "from": "weights", "fn": "sub",
             "args": [{"input": "weights"}, {"constant": str(n)}]},
            {"id": "pay", "op": "grant", "from": "signed", "phase": "final",
             "quantities": "signed", "cap": "100"},
        ]
        yield f"negative-{n}", p, "E_DOMAIN"

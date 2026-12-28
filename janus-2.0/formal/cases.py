"""Small WD11 plans for cross-reader comparison. All are expected to succeed."""
from itertools import product
import json
from pathlib import Path

VECTORS = Path(__file__).resolve().parents[1] / "vectors"


def load(name):
    return json.loads((VECTORS / (name + ".plan.json")).read_bytes())


def generate():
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

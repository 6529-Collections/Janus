"""Additional WD23 checks. Run python tests/stress.py from any directory (no network)."""

import json
import random
import sys
from collections import Counter
from fractions import Fraction
from hashlib import sha256
from itertools import product
from pathlib import Path

if not __debug__:
    raise SystemExit("Run without -O. Assertions are part of this test.")
HOME = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HOME))
from replay import (
    MAX,
    RESULT,
    calculate,
    evaluate,
    fair_rounds,
    match,
    proportional,
    temporal,
    verify_links,
)

rng = random.Random(6529)
counts = Counter()


def vector(name):
    return json.loads((HOME / "vectors" / (name + ".plan.json")).read_bytes())


def run(plan):
    r = evaluate(json.dumps(plan).encode())
    RESULT.validate(r)
    return r


def amounts(result):
    return [(r["recipient"], int(r["amount"])) for r in result["allocations"]]


def check_assignment(members, seats):
    groups = {str(j): row for j, row in enumerate(members)}
    step = {"groups": [{"input": k, "seats": str(seats[int(k)])} for k in groups]}
    rows = match(step, groups)
    got = Counter(r["group"] for r in rows)
    assert all(got[k] <= seats[int(k)] for k in groups)
    assert len({r["recipient"] for r in rows}) == len(rows)
    assert all(r["recipient"] in groups[r["group"]] for r in rows)
    # Enumerate every feasible occupied set without using augmenting paths.
    reachable = {frozenset()}
    filled = 0
    for j, (row, n) in enumerate(zip(members, seats)):
        for _ in range(n):
            reachable |= {
                used | {v} for used in reachable for v in row if v not in used
            }
        filled += got[str(j)]
        assert filled == max(map(len, reachable)), (members, seats, j, rows)
    assert len(rows) == max(map(len, reachable)), (members, seats, rows)
    counts["quota matching"] += 1


def oracle(weights, room, budget):
    # Compute a rational water line using sorted breakpoints, then round once.
    limit = min(budget, sum(room.values()))
    debt = limit
    active = sum(weights.values())
    ideal = {}
    for k in sorted(weights, key=lambda k: Fraction(room[k], weights[k])):
        share = min(Fraction(room[k]), Fraction(debt * weights[k], active))
        ideal[k] = share
        debt -= share
        active -= weights[k]
    assert debt == 0
    whole = {k: int(x) for k, x in ideal.items()}
    leftover = limit - sum(whole.values())
    for k in sorted(weights, key=lambda k: (whole[k] - ideal[k], k))[:leftover]:
        whole[k] += 1
    return whole


def stress():
    # Every three-group membership relation with three candidates, two seat settings.
    choices = [[j for j in range(3) if mask & (1 << j)] for mask in range(8)]
    for groups in product(choices, repeat=3):
        check_assignment(groups, (1, 1, 1))
        check_assignment(groups, (2, 0, 2))
    for _ in range(200):
        check_assignment(
            [rng.sample(range(6), rng.randrange(7)) for _ in range(5)],
            [rng.randrange(4) for _ in range(5)],
        )
    for _ in range(2000):
        n = rng.randrange(1, 11)
        people = rng.sample(range(n), n)
        room = {v: rng.randrange(21) for v in people}
        w = {v: rng.randrange(1, 101) for v in people}
        cap = rng.randrange(120)
        assert proportional(people, w, cap, room) == oracle(w, room, cap)
        counts["bounded splits"] += 1
        left = cap
        expected = dict.fromkeys(people, 0)
        for _ in range(max(room.values())):
            for v in people:
                if left and expected[v] < room[v]:
                    left -= 1
                    expected[v] += 1
        assert fair_rounds(people, room, cap) == expected
        counts["fair rounds"] += 1
    people = ["a", "b", "c"]
    assert sum(fair_rounds(people, dict.fromkeys(people, MAX), MAX).values()) == MAX
    assert proportional(
        people, dict.fromkeys(people, 1), MAX, dict.fromkeys(people, MAX)
    ) == dict.fromkeys(people, MAX // 3)
    counts["wide arithmetic"] += 2
    for _ in range(250):
        streams = [[rng.randrange(6) for t in range(10)] for j in range(3)]
        rows = [
            (
                "p",
                {
                    "opening": str(series[0]),
                    "changes": [
                        {"at": str(t), "index": "0", "value": str(series[t])}
                        for t in range(1, 10)
                    ],
                },
            )
            for series in streams
        ]
        combined = list(map(sum, zip(*streams)))
        threshold = rng.randrange(1, 10)
        tail = 0
        for v in reversed(combined):
            if v < threshold:
                break
            tail += 1
        expected = {
            "min": min(combined),
            "max": max(combined),
            "average": sum(combined) // len(combined),
            "duration": sum(v >= threshold for v in combined),
            "continuous": tail,
        }
        for metric, want in expected.items():
            got = temporal(
                {"metric": metric, "threshold": str(threshold)},
                rows,
                {"start": "0", "end": "10"},
            )
            assert got == {"p": want}, (got, expected)
            counts["history measures"] += 1
    for _ in range(200):
        a = {v: rng.randrange(-5, 6) for v in range(rng.randrange(1, 25))}
        got = calculate(
            {"fn": "percentile", "args": [{"input": "a"}]}, list(a), {"a": a}
        )
        for v, val in a.items():
            ranks = [i for i, x in enumerate(sorted(a.values())) if x == val]
            want = (
                10000
                if len(a) == 1
                else sum(ranks) * 10000 // (len(ranks) * (len(a) - 1))
            )
            assert got[v] == want
        counts["tied percentiles"] += 1

    plan = vector("last-three-of-fifty")
    rows = plan["inputs"][0]["rows"]
    original = run(plan)
    assert len(original["allocations"]) == 50
    for _ in range(20):
        rng.shuffle(rows)
        next_result = run(plan)
        assert original["allocations"] == next_result["allocations"]
        assert next_result["planHash"] != original["planHash"]
        counts["tie reorderings"] += 1

    for k in range(20):
        rows.append({"address": "0x" + format(k + 68, "040x"), "value": "1"})
        assert run(plan)["allocations"] == original["allocations"]
        counts["lower-ranked additions"] += 1

    # Representatives from the sample cases. Replaying candidate sources is a separate check.
    roots = {}
    for f in (HOME / "vectors").glob("*.result.json"):
        r = json.loads(f.read_bytes())
        if "planHash" in r:
            roots[r["planHash"]] = r
    for name in (
        "loyal-entrant",
        "win-counts",
        "entry-counts",
        "linked-coins",
        "linked-edition",
        "linked-serial-1",
        "linked-serial-2",
    ):
        for item in vector(name)["inputs"]:
            if item["kind"] == "record":
                r = item["result"]
                assert (
                    roots[r["planHash"]] == r
                    and item["resultHash"]
                    == sha256(
                        json.dumps(r, sort_keys=True, separators=(",", ":")).encode()
                    ).hexdigest()
                )
                counts["receipt links"] += 1
    # A consistent digest alone cannot prove the parent emitted this claim.
    import tempfile

    p = HOME / "vectors"
    assert (
        verify_links(
            p / "loyal-entrant.plan.json",
            [p / f"roster-{i}.plan.json" for i in range(1, 5)],
        )
        == 4
    )
    counts["parent verification"] += 1
    try:
        verify_links(p / "linked-coins.plan.json", [])
    except ValueError as err:
        assert "Missing source plan" in str(err)
    else:
        raise AssertionError("missing parent accepted")
    counts["parent verification"] += 1
    with tempfile.TemporaryDirectory() as tmp:
        claim = vector("linked-coins")
        record = claim["inputs"][0]
        record["result"]["allocations"][1]["recipient"] = "0x" + "0" * 39 + "2"
        record["resultHash"] = sha256(
            json.dumps(record["result"], sort_keys=True, separators=(",", ":")).encode()
        ).hexdigest()
        assert "error" not in run(claim)
        path = Path(tmp) / "claim.json"
        path.write_bytes(json.dumps(claim).encode())
        try:
            verify_links(path, [p / "linked-selection.plan.json"])
        except ValueError as err:
            assert "Linked result mismatch" in str(err)
        else:
            raise AssertionError("changed winners accepted")
        counts["parent verification"] += 1
    print(json.dumps(dict(counts), sort_keys=True))
    print("Passed", sum(counts.values()), "checks")


if __name__ == "__main__":
    stress()

"""Independent oracles for timed identities and inventory. Offline only."""

import json
import sys
from collections import Counter, defaultdict
from pathlib import Path
from random import Random
from time import perf_counter

if not __debug__:
    raise SystemExit("Assertions required")
HOME = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HOME))
from inventory import RECEIPT, check
from replay import evaluate, historical_rows, temporal

rng = Random(6529)
counts = Counter()


def read(path):
    return json.loads((HOME / path).read_bytes())


def bytes_of(x):
    return json.dumps(x).encode("utf8")


def sample(stem):
    return read("books/" + stem + ".book.json")


def wallet(i):
    return "0x" + format(i + 1, "040x")


def principal(i):
    return format(i + 1, "064x")


def book_tests():
    fixtures = read("books/index.json")
    assert len(fixtures) == len(list((HOME / "books").glob("*.book.json")))
    for name, status in fixtures:
        actual = check((HOME / "books" / (name + ".book.json")).read_bytes())
        RECEIPT.validate(actual)
        assert actual == read("books/" + name + ".receipt.json"), name
        assert actual.get("error", "OK") == status
        counts["book fixtures"] += 1
    old = sample("opening")
    new = sample("full")
    assert check(bytes_of(new), bytes_of(old)) == read("books/full.receipt.json")
    counts["append"] += 1
    for action in (
        "new-capacity",
        "change-award",
        "delete",
        "no-op",
        "new-source",
        "swap",
        "new-name",
    ):
        candidate = sample("full")
        if action == "new-capacity":
            candidate["inventory"][0]["capacity"] = "101"
        if action == "change-award":
            candidate["plans"][0]["steps"][0]["amount"] = "59"
        if action == "delete":
            candidate["plans"].pop(0)
        if action == "no-op":
            candidate = old
        if action == "new-source":
            candidate["source"] = "different"
        if action == "swap":
            candidate["plans"].reverse()
        if action == "new-name":
            candidate["id"] = "renamed"
        assert "entries" in check(bytes_of(candidate))
        assert check(bytes_of(candidate), bytes_of(old)) == {"error": "E_PREFIX"}, (
            action
        )
        counts["append"] += 1
    # Two competing proposals fit the same head. One serial acceptance is required.
    other = sample("full")
    other["plans"][1]["id"] = "alternative"
    assert "entries" in check(bytes_of(other), bytes_of(old))
    assert check(bytes_of(other), bytes_of(new)) == {"error": "E_PREFIX"}
    other["plans"].insert(1, new["plans"][1])
    assert check(bytes_of(other), bytes_of(new)) == {"error": "E_INVENTORY"}
    counts["concurrent proposals"] += 3
    for j in range(60):
        amounts = [rng.randint(1, 500) for _ in range(rng.randint(1, 5))]
        opening = rng.randint(0, 100)
        total = sum(amounts)
        capacity = total + opening + [-1, 0, 1][j % 3]
        book = sample("opening")
        book["inventory"][0].update(capacity=str(capacity), committed=str(opening))
        seed = book["plans"].pop()
        for n, value in enumerate(amounts):
            p = json.loads(bytes_of(seed))
            p.update(id="part-" + str(n), budget="1000")
            p["steps"][0].update(amount=str(value), cap="1000")
            book["plans"].append(p)
        rng.shuffle(book["plans"])
        actual = check(bytes_of(book))
        if total + opening > capacity:
            assert actual == {"error": "E_INVENTORY"}
        else:
            assert int(actual["balances"][0]["awarded"]) == total
            assert int(actual["balances"][0]["remaining"]) == capacity - total - opening
        counts["independent inventory sums"] += 1


def binding_tests():
    # Dense snapshots at each second compared with the sparse event algorithm.
    people = ["unbound", principal(0), principal(1), principal(2)]
    for _ in range(300):
        owners = {}
        rows = []
        whole = defaultdict(lambda: [0] * 13)
        for j in range(4):
            account = wallet(j)
            holders = [rng.choice(people) for _ in range(13)]
            units = [rng.randrange(21) for _ in range(13)]
            for k, (v, n) in enumerate(zip(holders, units)):
                if v != "unbound":
                    whole[v][k] += n
            owners[account] = {
                "openingSubject": holders[0],
                "changes": [
                    {"at": str(k), "index": "0", "subject": holders[k]}
                    for k in range(1, 13)
                    if holders[k] != holders[k - 1]
                ],
            }
            rows.append(
                {
                    "address": account,
                    "opening": str(units[0]),
                    "changes": [
                        {"at": str(k), "index": "0", "value": str(units[k])}
                        for k in range(1, 13)
                        if units[k] != units[k - 1]
                    ],
                }
            )
        x = {"start": "0", "end": "13", "rows": rows}
        converted = historical_rows(x, owners)
        thr = rng.randrange(1, 20)
        expected = {k: {} for k in ("min", "max", "average", "duration", "continuous")}
        for v, series in whole.items():
            expected["min"][v] = min(series)
            expected["max"][v] = max(series)
            expected["average"][v] = sum(series) // 13
            expected["duration"][v] = sum(n >= thr for n in series)
            tail = 0
            for value in reversed(series):
                if value < thr:
                    break
                tail += 1
            expected["continuous"][v] = tail
        for metric, want in expected.items():
            got = temporal({"metric": metric, "threshold": str(thr)}, converted, x)
            assert got == want, (metric, got, want)
            counts["timed measures"] += 1


def scale_tests():
    t = perf_counter()
    h = read("vectors/new-day-45.plan.json")
    b, y = h["inputs"]
    b["rows"] = []
    y["rows"] = []
    for n in range(1000):
        b["rows"].append(
            {
                "address": wallet(n),
                "openingSubject": principal(n),
                "changes": [
                    {
                        "at": str(45 * 86400),
                        "index": "0",
                        "subject": principal((n + 1) % 1000),
                    }
                ],
            }
        )
        y["rows"].append({"address": wallet(n), "opening": "1", "changes": []})
    h["steps"][-1]["cap"] = "1000"
    r = evaluate(bytes_of(h))
    assert {row["recipient"] for row in r["allocations"]} == {
        principal(n) for n in range(1000)
    }
    print(
        "1,000 simultaneous wallet changes, 1,000 uninterrupted holders",
        round(perf_counter() - t, 3),
        "s",
    )
    t = perf_counter()
    book = sample("opening")
    book["inventory"][0].update(capacity="6010")
    seed = book["plans"].pop()
    book["plans"] = [seed | {"id": "p" + str(i)} for i in range(100)]
    r = check(bytes_of(book))
    assert r["balances"][0]["remaining"] == "0" and len(r["entries"]) == 100
    print(
        "100 plans draw 6,000 units with 10 previously committed",
        round(perf_counter() - t, 3),
        "s",
    )


if __name__ == "__main__":
    book_tests()
    binding_tests()
    print(dict(counts), "checks", sum(counts.values()))
    scale_tests()

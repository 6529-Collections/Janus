"""Larger synthetic plans. Each expected result is known before replay."""

import json
import sys
from pathlib import Path
from time import perf_counter

if not __debug__:
    raise SystemExit("Assertions required")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from replay import RESULT, VERSION, evaluate, verify_links, digest
from tempfile import TemporaryDirectory


def who(n):
    return "0x" + format(1 + n, "040x")


def test(name, inputs, steps, expected):
    p = {
        "janus": VERSION,
        "id": name,
        "chain": "1",
        "unit": {"id": "mint", "kind": "spot"},
        "inputs": inputs,
        "steps": steps,
    }
    raw = json.dumps(p, separators=(",", ":")).encode()
    start = perf_counter()
    r = evaluate(raw)
    RESULT.validate(r)
    got = {z["recipient"]: int(z["amount"]) for z in r["allocations"]}
    assert expected == got and len(got) == len(r["allocations"])
    print(
        name,
        len(raw),
        "bytes",
        len(got),
        "winners",
        round(perf_counter() - start, 3),
        "s",
    )


def grant(src, n):
    return {
        "id": "award",
        "op": "grant",
        "from": src,
        "cap": str(n),
        "amount": "1",
        "phase": "early",
    }


def ancestry():
    with TemporaryDirectory() as temp:
        files = []
        for i in range(100):
            if i == 0:
                source = dict(kind="list", id="people", rows=[who(0)], source="Synthetic")
            else:
                source = dict(kind="record", id="people", at=str(i), source="Synthetic",
                              method="Last winner", result=last, resultHash=digest(last))
            p = dict(janus=VERSION, id="chain", chain="1", unit=dict(kind="spot", id="mint"),
                     inputs=[source], steps=[grant("people", 1)])
            path = Path(temp) / f"{i}.json"
            path.write_bytes(json.dumps(p).encode())
            last = evaluate(path.read_bytes())
            assert last["allocations"] == [dict(phase="early", recipient=who(0), amount="1")]
            files.append(path)
        assert verify_links(files[-1], files[:-1]) == 99
        print("100 plans in one chain")


def main():
    ancestry()
    addresses = [who(j) for j in range(10000)]
    test("ten-thousand", [dict(kind="list", id="line", source="Synthetic", rows=addresses)],
         [grant("line", len(addresses))], dict.fromkeys(addresses, 1))
    # Each collector j supports exactly (j modulo 100) + 1 distinct artists.
    ins = [
        {
            "kind": "set",
            "id": "a" + str(i),
            "source": "Fictional artist " + str(i),
            "rows": [who(j) for j in range(400) if j % 100 >= i],
        }
        for i in range(100)
    ]
    test(
        "artist-100",
        ins,
        [
            {"id": "n", "op": "breadth", "sources": [x["id"] for x in ins]},
            {"id": "fans", "op": "filter", "from": "n", "input": "n", "min": "50"},
            grant("fans", 400),
        ],
        {who(j): 1 for j in range(400) if j % 100 >= 49},
    )

    # 1,000 eligible accounts. Every tenth sells and re-enters before the last day.
    span = 90 * 86400
    rows = [
        {
            "address": who(j),
            "opening": "1",
            "changes": (
                [
                    {"at": "3500000", "index": "0", "value": "0"},
                    {"at": "3500001", "index": "0", "value": "1"},
                ]
                if j % 10 == 0
                else []
            ),
        }
        for j in range(1000)
    ]
    test(
        "ninety-days",
        [
            {
                "id": "ledger",
                "kind": "history",
                "source": "Synthetic activity",
                "method": "Post-event balances",
                "start": "0",
                "end": str(span),
                "rows": rows,
            }
        ],
        [
            {"id": "n", "op": "time", "history": "ledger", "metric": "min"},
            {"id": "steady", "op": "filter", "from": "n", "input": "n", "min": "1"},
            grant("steady", 1000),
        ],
        {who(j): 1 for j in range(1000) if j % 10},
    )

    # 5,000 candidates, top 50 and next 200 by distinct score, disjoint.
    x = {
        "id": "points",
        "kind": "scores",
        "method": "Descending by score",
        "source": "Synthetic",
        "rows": [{"address": who(j), "value": str(j)} for j in range(5000)],
    }
    p = [
        {
            "id": "all",
            "op": "rank",
            "from": "points",
            "by": [{"input": "points", "direction": "desc"}],
        },
        {"id": "p1", "op": "take", "from": "all", "count": "50"},
        grant("p1", 50),
        {"id": "rest", "op": "exclude", "from": "all", "remove": ["award"]},
        {"id": "p2", "op": "take", "from": "rest", "count": "200"},
        grant("p2", 200) | {"id": "later", "phase": "second"},
    ]
    test("five-thousand", [x], p, {who(j): 1 for j in range(4750, 5000)})


if __name__ == "__main__":
    main()

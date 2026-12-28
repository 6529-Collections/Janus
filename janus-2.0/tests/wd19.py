"""The full ERC-20 book awards 60 and 30 units from the same stock."""
from itertools import product

from copy import deepcopy

import replay
from wd15 import encoded, load


def boundaries():
    limit = 2**256 - 1
    cases = ("01", 7, "0", "10", "100", str(limit), str(limit + 1), "9" * 100)
    for cap, used in product(cases, repeat=2):
        if any(x in ("01", 7) for x in (cap, used)):
            expected = {"error": "E_SCHEMA"}
        elif not int(used) <= int(cap) <= limit:
            expected = {"error": "E_STOCK"}
        elif int(used) + 90 > int(cap):
            expected = {"error": "E_INVENTORY"}
        else:
            expected = str(int(cap) - int(used) - 90)
        yield cap, used, expected


def diagnostics():
    plan = load("vectors/holder-roster.plan.json")

    def review(key=None):
        details = {}
        result = replay.evaluate(encoded(plan), diagnostics=details)
        assert result == replay.evaluate(encoded(plan)) and "error" not in result
        fields = {k: v for k, v in details.items() if k in ("addressTies", "addressOrder")}
        assert fields == ({} if key is None else {key: ["invited"]}), details

    review("addressTies")
    rank, take = plan["steps"][1:3]
    rank["tieSeed"] = "a" * 64
    review()
    del rank["tieSeed"]
    take["count"] = "1"
    review()
    take["from"] = "eligible"
    review("addressOrder")
    take["count"] = "3"
    plan["steps"][-1]["cap"] = "3"
    review()
    other = deepcopy(plan)
    other["inputs"][0]["snapshot"]["blockTime"] = "3"
    details = {}
    try:
        replay.check_views([plan, other], details)
    except replay.Reject as e:
        assert str(e) == "E_BINDING"
    assert details["diagnostic"]["plans"] == [
        dict(planHash=replay.digest(p), inputs=["coin"]) for p in (plan, other)]


def requests(directory, reference):
    diagnostics()
    missing = str(directory / "missing.json")
    for cmd in (["book"], ["book", missing, missing], ["extend", missing],
                ["extend", missing, "--links"], ["verify-book"], ["verify-book", missing, "--links"]):
        expected = reference(cmd)
        assert expected["status"] == "usage" and not expected["ok"]
        yield "usage-" + cmd[0], cmd, expected
    for i, (cap, used, expected) in enumerate(boundaries()):
        book = load("books/full.book.json")
        book["inventory"][0].update(capacity=cap, committed=used)
        path = directory / f"wd19-stock-{i}.json"
        path.write_bytes(encoded(book))
        cmd = ["book", str(path)]
        response = reference(cmd)
        actual = response if "error" in response else response["balances"][0]["remaining"]
        assert actual == expected, (i, expected, actual)
        yield path.name, cmd, response

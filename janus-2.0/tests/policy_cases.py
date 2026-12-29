"""Independent bounded oracles, counterexamples and cross-reader policy checks."""
from collections import Counter
from copy import deepcopy
from fractions import Fraction
from itertools import combinations, product
import argparse
import json
from pathlib import Path
import random
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import policy

V = "2.0-wd42"
EXAMPLES = ROOT / "policy-examples"


def resource(name, capacity, limit, kind="right"):
    return dict(id=name, capacity=str(capacity), limit=str(limit), precision="0", kind=kind)


def plan(people, resources, *steps):
    return dict(janus=V, id="trial", round="5", people=[dict(id=p, groups=[]) for p in people],
                resources=resources, history=[], groups=[], steps=list(steps))


def offer(person, score, money, hours=0, low=None):
    items = [dict(resource="money", amount=str(money))]
    if hours:
        items.append(dict(resource="hours", amount=str(hours)))
    return dict(person=person, score=str(score), min=str(money if low is None else low), items=items)


def fund(rows, mode="score", order="listed"):
    return dict(id="grants", op="fund", resource="money", rows=rows, mode=mode, order=order, quotas=[])


def share(weight, low, high, cap, method="hamilton", kind="right"):
    names = [f"p{i}" for i in range(len(weight))]
    rows = [dict(person=p, weight=str(w), min=str(a), max=str(b))
            for p, w, a, b in zip(names, weight, low, high, strict=True)]
    step = dict(id="awards", op="share", cap=str(cap), resource="unit", rows=rows,
                method=method, order="listed", carry="none")
    return plan(names, [resource("unit", cap, cap, kind)], step)


def matching(choices, priorities, caps, mode="deferred"):
    step = dict(id="admit", op="match", mode=mode,
                rows=[dict(person=p, choices=list(cs)) for p, cs in choices.items()],
                places=[dict(resource=r, priority=list(ps)) for r, ps in priorities.items()])
    return plan(choices, [resource(r, n, 1, "seat") for r, n in caps.items()], step)


def event(t, person, action):
    return dict(at=str(t), person=person, action=action)


def queue(until=9):
    pools = [dict(id="local", seats="1", first=["a", "b"], fallback=["d", "e"], release="4",
                  order="listed", conditional="yes"),
             dict(id="open", seats="1", first=["b", "c"], fallback=["d", "e"], release="4",
                  order="listed", conditional="no")]
    events = [event(1, "a", "qualify"), event(1, "a", "accept"), event(2, "b", "decline"),
              event(3, "a", "withdraw"), event(5, "d", "qualify"), event(5, "d", "accept"),
              event(6, "e", "accept")]
    step = dict(id="offers", op="queue", resource="place", start="0", until=str(until),
                ttl="4", pools=pools, events=[e for e in events if int(e["at"]) <= until])
    return plan("abcde", [resource("place", 2, 1, "seat")], step)


def examples():
    p = share([2, 1], [1, 1], [5, 5], 7)
    yield "hours", p
    p = share([60, 25, 15], [0]*3, [7]*3, 7, "webster", "seat")
    yield "delegates", p
    p = share([1, 1, 1], [0]*3, [1, 1, 1], 2, kind="duty")
    p["steps"][0].update(order="rotation")
    p["history"] = [dict(person="p0", resource="unit", round="4", received="1", used="1")]
    yield "rotation", p
    p = matching(dict(a="xy", b="x", c="y"), dict(x="ba", y="ac"), dict(x=1, y=1))
    yield "schools", p
    p = deepcopy(p)
    p["steps"][0]["mode"] = "serial"
    yield "serial", p
    rows = [offer("a", 98, 700, 4), offer("b", 95, 500, 3),
            offer("c", 93, 400, 2), offer("d", 89, 100, 1)]
    p = plan("abcd", [resource("money", 1000, 1000), resource("hours", 6, 6)], fund(rows))
    p["groups"] = [dict(id="region", parents=[]), dict(id="campus", parents=["region"]),
                   dict(id="lab", parents=["region"]), dict(id="house", parents=[])]
    for person, groups in zip(p["people"], [["campus", "house"], ["lab", "house"],
                                            ["campus", "lab"], []], strict=True):
        person["groups"] = groups
    p["steps"][0]["quotas"] = [
        dict(group="region", measure="people", min="2", max="2"),
        dict(group="house", measure="people", min="0", max="1"),
        dict(group="campus", measure="units", min="0", max="750")]
    yield "research", p
    yield "opening", queue(3)
    yield "promotions", queue()


def totals(report, resource_id):
    return [sum(int(a["amount"]) for a in row["awards"] if a["resource"] == resource_id)
            for row in report["decisions"]]


def exact_shares(weights, floors, ceilings, cap, method):
    # Use a literal water level or award one seat at a time by exact quotients.
    amounts = list(floors)
    if sum(amounts) > cap:
        return None
    while sum(amounts) < cap:
        free = [i for i, n in enumerate(amounts) if n < ceilings[i]]
        if not free:
            break
        if method != "hamilton":
            i = max(free, key=lambda j: Fraction(weights[j], 1 + amounts[j] *
                                                 (1 if method == "dhondt" else 2)))
            amounts[i] += 1
            continue
        level = Fraction(cap - sum(amounts), sum(weights[i] for i in free))
        shares = {i: level * weights[i] for i in free}
        hit = [i for i in free if amounts[i] + shares[i] >= ceilings[i]]
        if hit:
            for i in hit:
                amounts[i] = ceilings[i]
            continue
        for i in free:
            amounts[i] += int(shares[i])
        residual = sorted(free, key=lambda i: shares[i] % 1, reverse=True)
        for i in residual[:cap-sum(amounts)]:
            amounts[i] += 1
        break
    return amounts


def shares(rng, count):
    for i in range(count):
        n = rng.randrange(1, 9)
        weights = [rng.randrange(1, 20 if i % 2 else 10**18) for _ in range(n)]
        low = [rng.randrange(3) for _ in range(n)]
        high = [x + rng.randrange(12) for x in low]
        cap = rng.randrange(56)
        method = ("hamilton", "dhondt", "webster")[i % 3]
        p = share(weights, low, high, cap, method, ("seat", "duty", "right")[i // 3 % 3])
        expected = exact_shares(weights, low, high, cap, method)
        result = policy.request(["run", p])
        if expected is None:
            assert result == {"error": "E_INFEASIBLE"}
        else:
            assert totals(result, "unit") == expected
        yield ["run", p]


def funding(rng, count):
    for test in range(count):
        n = rng.randrange(1, 8)
        people = "abcdefg"[:n]
        bids = [(rng.randrange(7), rng.randrange(1, 8), rng.randrange(1, 6)) for _ in people]
        mode = ("priority", "count", "score")[test % 3]
        step = fund([offer(p, *bid) for p, bid in zip(people, bids)], mode)
        budget, hours = rng.randrange(17), rng.randrange(13)
        p = plan(people, [resource("money", budget, 6), resource("hours", hours, 4)], step)
        p["groups"] = [dict(id="country", parents=[]), dict(id="city", parents=["country"])]
        low, high = rng.randrange(3), rng.randrange(2, 5)
        step["quotas"] = [dict(group="country", measure="people", min=str(low), max=str(high)),
                          dict(group="city", measure="units", min="0", max="5")]
        for i, row in enumerate(p["people"]):
            row["groups"] = [["city", "country"][i % 2]] if i % 3 != 2 else []
        # Exhaustive combinations, independent of the reader's incremental search.
        best = None
        for k in range(n+1):
            for subset in combinations(range(n), k):
                if any(bids[i][1] > 6 or bids[i][2] > 4 for i in subset):
                    continue
                if sum(bids[i][1] for i in subset) > budget or sum(bids[i][2] for i in subset) > hours:
                    continue
                if not low <= sum(i % 3 != 2 for i in subset) <= high:
                    continue
                if sum(bids[i][1] for i in subset if i % 3 != 2 and i % 2 == 0) > 5:
                    continue
                score = {"priority": 0, "count": k, "score": sum(bids[i][0] for i in subset)}[mode]
                key = score, tuple(i in subset for i in range(n))
                best = max(best, key) if best else key
        result = policy.request(["run", p])
        if best is None:
            assert result == {"error": "E_INFEASIBLE"}
        else:
            for index, name in enumerate(("money", "hours"), 1):
                assert totals(result, name) == [bids[i][index] * best[1][i] for i in range(n)]
        yield ["run", p]


def schools(rng, count, certificates=None):
    for _ in range(count):
        people = "abcdef"[:rng.randrange(1, 7)]
        places = "xyz"
        prefs = {p: rng.sample(places, rng.randrange(4)) for p in people}
        order = {r: rng.sample(people, rng.randrange(len(people)+1)) for r in places}
        caps = {r: rng.randrange(3) for r in places}
        p = matching(prefs, order, caps)
        result = policy.request(["run", p])
        occupants = {r: [] for r in places}
        assigned = {}
        for row in result["decisions"]:
            name = row["person"]
            assert len(row["awards"]) <= 1
            for a in row["awards"]:
                r = a["resource"]
                assert name in order[r] and r in prefs[name] and a["amount"] == "1"
                occupants[r].append(name)
                assigned[name] = r
        for r in places:
            assert len(occupants[r]) <= caps[r]
        for name in people:
            for r in prefs[name]:
                if r == assigned.get(name):
                    break
                if name in order[r]:
                    ranks = [order[r].index(x) for x in occupants[r]]
                    candidate = order[r].index(name)
                    assert len(ranks) == caps[r] and all(x < candidate for x in ranks)
                    if certificates is not None:
                        certificates.append([caps[r], candidate, *ranks])
        yield ["run", p]

def histories():
    for order in policy.ORDERS:
        p = share([1]*4, [0]*4, [2]*4, 3)
        step = p["steps"][0]
        step.update(order=order, carry="unused", guarantee="2")
        p["history"] = [dict(person="p"+i, resource="unit", round=t, received=r, used=u)
                        for i, t, r, u in [("0","1","5","1"), ("1","2","1","1"), ("2","1","0","0"),
                                           ("3","3","0","0"), ("3","4","0","0")]]
        result = policy.request(["run", p])
        ranks = [row["rank"] for row in result["decisions"]]
        expected = {"listed": "1234", "least": "4312", "rotation": "3412",
                    "waiting": "3412", "losses": "3421", "credit": "1234"}
        assert "".join(ranks) == expected[order], (order, ranks)
        assert totals(result, "unit")[3] > 0
        yield ["run", p]
        more = deepcopy(p)
        more["steps"][0]["cap"] = more["resources"][0]["capacity"] = more["resources"][0]["limit"] = "20"
        assert totals(policy.request(["run", more]), "unit") == [6, 2, 2, 2]
        yield ["run", more]
        step["cap"] = "0"
        assert policy.request(["run", p]) == {"error": "E_INFEASIBLE"}
        yield ["run", p]


def queues():
    # Enumerate all two-event journals for one seat. A literal clock is the oracle.
    for entries in product(product(range(4), "ab", ("qualify", "accept", "decline", "withdraw")), repeat=2):
        if entries[0][0] > entries[1][0]:
            continue
        p = queue()
        s = p["steps"][0]
        s.update(pools=s["pools"][:1], until="3", ttl="2", events=[event(*e) for e in entries])
        states = {}
        deadlines = {}
        invalid = False

        def refill():
            if not any(x in ("pending", "ready", "accepted") for x in states.values()):
                for name in "ab":
                    if name not in states:
                        states[name] = "pending"
                        deadlines[name] = t+2
                        break

        for t in range(4):
            for name in list(states):
                if states[name] in ("pending", "ready") and deadlines[name] == t:
                    states[name] = "expired"
            refill()
            for at, name, action in entries:
                if t != at:
                    continue
                prev = states.get(name)
                if prev == "pending" and action == "qualify":
                    states[name] = "ready"
                elif prev in ("pending", "ready") and action == "decline":
                    states[name] = "declined"
                elif prev == "ready" and action == "accept":
                    states[name] = "accepted"
                elif prev == "accepted" and action == "withdraw":
                    states[name] = "withdrawn"
                else:
                    invalid = True
                refill()
        actual = policy.request(["run", p])
        if invalid:
            assert actual == {"error": "E_EVENT"}
        else:
            assert [r["reason"] for r in actual["decisions"][:2]] == [states.get(k, "waiting") for k in "ab"]
        yield ["run", p]


def scenarios():
    samples = dict(examples())
    for name, p in samples.items():
        r = policy.request(["run", p])
        assert "error" not in r, (name, r)
        assert p == json.loads((EXAMPLES / (name+".json")).read_bytes())
        assert r == json.loads((EXAMPLES / (name+".result.json")).read_bytes())
        yield ["run", p]
        yield ["verify", p, r]
        yield ["verify", p, dict(r, extra="bad")]
        yield ["explain", p, p["people"][0]["id"]]
        yield ["explain", p, "nobody"]
    text = (ROOT / "POLICY.md").read_text(encoding="utf8")
    example = json.loads(re.search(r"```json\n(.*?)\n```", text, re.S)[1])
    assert totals(policy.request(example), "hour") == [4,3]
    yield example
    p, q = samples["schools"], samples["serial"]
    approved = "3cd91643d4b67ac50567e87bebc81b4b0ab381dd2bb2e388598e3e7b4d4f0b37"
    assert approved in (ROOT / "README.md").read_text(encoding="utf8")
    for proposal, authorized in [(p, True), (q, False)]:
        receipt = policy.request(["run", proposal])
        assert policy.request(["verify", proposal, receipt]) == {"status": "matched"}
        assert (receipt["planHash"] == approved) == authorized
    diff = ["compare", p, q]
    assert len(policy.request(diff)["changes"]) == 4
    yield diff
    yield ["compare", q, p]
    yield ["compare", p, dict(q, round="6")]
    old, new = samples["opening"], samples["promotions"]
    assert policy.request(["extend", old, new]) == policy.request(["run", new])
    assert [x["reason"] for x in policy.request(["run", new])["decisions"]] == [
        "withdrawn", "declined", "expired", "accepted", "accepted"]
    yield ["extend", old, new]
    yield ["extend", new, old]
    yield ["extend", old, dict(new, id="changed")]
    yield ["extend", queue(0), queue(1)]
    for t in range(10):
        yield ["run", queue(t)]
        yield ["compare", queue(t), new]
        yield ["explain", queue(t), "d"]
    p = samples["research"]
    assert totals(policy.request(["run", p]), "money") == [0, 500, 400, 100]
    for n in (0, 1, 2, 5, 6, 7, 10, 100):
        q = deepcopy(p)
        q["resources"][1]["capacity"] = str(n)
        yield ["compare", p, q]
    for order in ("listed","ratio","score"):
        rows = [offer("a", 90, 7, low=5), offer("b", 91, 5, low=2), offer("c", 60, 1)]
        step = fund(rows, "greedy", order)
        p = plan("abc", [resource("money", 10, 10)], step)
        if order == "listed":
            assert totals(policy.request(["run", p]), "money") == [7, 3, 0]
        yield ["run", p]
    for case in ([], ["bad"], ["run"], ["verify", {}], ["explain", {}, 1],
                 ["run", {}], ["run", {"janus": "2.0-wd23"}]):
        yield case


def malformed():
    def paths(x):
        if isinstance(x, (list, dict)):
            for k in (range(len(x)) if isinstance(x, list) else x):
                yield (k,)
                for rest in paths(x[k]):
                    yield (k, *rest)
    for name, p in examples():
        if name in ("serial", "opening"):
            continue
        for path in paths(p):
            for value in [None, {}, [], False, 1, "!", "01"]:
                q = deepcopy(p)
                obj = q
                for k in path[:-1]:
                    obj = obj[k]
                obj[path[-1]] = value
                yield ["run", q]


def bounds():
    p = share([10**18-1, 10**18-2], [0,0], [10**18-1]*2, 10**18-1)
    assert totals(policy.request(["run", p]), "unit") == [500000000000000000,499999999999999999]
    yield ["run", p]
    for n in (16,17):
        names = list("abcdefghijklmnopq"[:n])
        p = plan(names, [resource("money", 16, 1)], fund([offer(x,1,1) for x in names]))
        assert ("error" not in policy.request(["run", p])) == (n == 16)
        yield ["run", p]
    for n in (100000, 100001):
        p = share([1, 2], [0,0], [1,1], n, "dhondt")
        assert ("error" not in policy.request(["run", p])) == (n == 100000)
        yield ["run", p]


def extra_seat():
    for method in ("hamilton", "dhondt", "webster"):
        plans = []
        for cap in (4, 5):
            p = share([5, 3, 1], [0]*3, [9]*3, cap, method, "seat")
            p["resources"][0]["limit"] = "9"
            plans.append(p)
            awards = totals(policy.request(["run", p]), "unit")
            first = [2, 1, 1] if method == "hamilton" else [3, 1, 0]
            assert awards == (first if cap == 4 else [3, 2, 0])
            yield ["run", p]
        req = ["compare", *plans]
        changes = policy.request(req)["changes"]
        losses = [c for c in changes if int(c["before"]) > int(c["after"])]
        expected = dict(person="p2", resource="unit", before="1", after="0")
        assert losses == ([expected] if method == "hamilton" else [])
        yield req


def credit_rounds():
    # Record gross awards, distinguish closure from consumption, and carry
    # only the still-open balance. The engine cannot audit the issuer's ledger.
    def entry(who, at, gross, used):
        return dict(person=who, resource="unit", round=str(at), received=str(gross), used=str(used))

    original = entry("p0", 1, 5, 2)
    second = share([1], [0], [5], 8)
    second.update(round="2", history=[original])
    second["steps"][0]["carry"] = "unused"
    assert totals(policy.request(["run", second]), "unit") == [8]
    yield ["run", second]

    third = share([3, 1], [0, 0], [5, 5], 8)
    third.update(round="3", history=[entry("p0", 1, 5, 5), entry("p0", 2, 8, 8)])
    third["steps"][0]["carry"] = "unused"
    stale = deepcopy(third)
    stale["history"][0] = original
    for p, expected in [(third, [5, 3]), (stale, [6, 2])]:
        result = policy.request(["run", p])
        assert totals(result, "unit") == expected
        assert policy.request(["verify", p, result]) == {"status": "matched"}
        yield ["run", p]
        yield ["verify", p, result]
    actual = policy.request(["run", third])
    assert policy.request(["verify", stale, actual]) == {"status": "disagreement"}
    yield ["verify", stale, actual]

    # A full or clipped second award can leave new credit. The old balance
    # closes on activation even when the second award is zero.
    for grant, consumed in [(8, 6), (6, 5), (4, 4), (0, 0)]:
        limited = deepcopy(second)
        limited["steps"][0]["cap"] = str(grant)
        assert totals(policy.request(["run", limited]), "unit") == [grant]
        yield ["run", limited]
        next_plan = share([1], [0], [0], 8)
        next_plan.update(round="3", history=[entry("p0", 1, 5, 5), entry("p0", 2, grant, consumed)])
        next_plan["steps"][0]["carry"] = "unused"
        assert totals(policy.request(["run", next_plan]), "unit") == [grant-consumed]
        yield ["run", next_plan]

    # Gross ranking counts 5 + 8 even after retirement. Ranking by credit
    # uses the outstanding amount and leaves the source rows untouched.
    rank = share([1, 1], [0, 0], [1, 1], 1)
    rank.update(round="3", history=third["history"] + [entry("p1", 2, 11, 10)])
    for order in ("least", "credit"):
        rank["steps"][0]["order"] = order
        assert totals(policy.request(["run", rank]), "unit") == [0, 1]
        yield ["run", deepcopy(rank)]
    rank["history"][0] = original
    assert totals(policy.request(["run", rank]), "unit") == [1, 0]
    yield ["run", rank]

    # A guaranteed atom still has to fit both the total and the row ceiling.
    for high, capacity in [([1, 1, 1], 2), ([0], 1)]:
        n = len(high)
        p = share([1]*n, [0]*n, high, capacity)
        p["history"] = [entry(f"p{i}", 4, 0, 0) for i in range(n)]
        p["steps"][0]["guarantee"] = "1"
        assert policy.request(["run", p]) == {"error": "E_INFEASIBLE"}
        yield ["run", p]


def policy_boundaries():
    # Share adjustments read the frozen history in every step. They do not
    # retire a credit or a guarantee when another step sees the same rows.
    p = share([1], [0], [1], 10)
    p["history"] = [dict(person="p0", resource="unit", round="4", received="2", used="0")]
    step = p["steps"][0]
    step["carry"] = "unused"
    p["steps"].append(dict(step, id="next"))
    assert totals(policy.request(["run", p]), "unit") == [3, 3]
    yield ["run", deepcopy(p)]
    p["steps"][1]["carry"] = "none"
    assert totals(policy.request(["run", p]), "unit") == [3, 1]
    yield ["run", deepcopy(p)]
    p["history"][0]["received"] = "0"
    p["resources"][0]["limit"] = "1"
    for item in p["steps"]:
        item.update(guarantee="1", carry="none")
    assert policy.request(["run", p]) == {"error": "E_INFEASIBLE"}
    yield ["run", deepcopy(p)]
    del p["steps"][1]["guarantee"]
    assert totals(policy.request(["run", p]), "unit") == [1, 0]
    yield ["run", p]

    # The applicant is first on both lists. A vacancy at x cannot displace
    # the assignment to y if x has no personal room for that applicant.
    for mode in ("deferred", "serial"):
        p = matching({"a": "xy"}, {"x": "a", "y": "a"}, {"x": 1, "y": 1}, mode)
        p["resources"][0]["limit"] = "0"
        result = policy.request(["run", p])
        assert result["decisions"][0]["awards"] == [{"resource": "y", "amount": "1"}]
        assert result["balances"][0]["unused"] == "1"
        yield ["run", deepcopy(p)]
        p["resources"][0].update(limit="1", capacity="2")
        prior = dict(share([1], [1], [1], 1)["steps"][0], resource="x")
        prior["rows"][0]["person"] = "a"
        p["steps"].insert(0, prior)
        result = policy.request(["run", p])
        assert totals(result, "x") == [1, 0] and totals(result, "y") == [0, 1]
        assert result["balances"][0]["unused"] == "1"
        yield ["run", p]

    late = queue()
    late["steps"][0]["events"].append(event(6, "c", "accept"))
    assert policy.request(["extend", queue(3), late]) == {"error": "E_EVENT"}
    yield ["extend", queue(3), late]

    high = 10**18 - 1
    p = share([1], [0], [high], high)
    p["resources"][0]["precision"] = "18"
    assert totals(policy.request(["run", p]), "unit") == [high]
    yield ["run", deepcopy(p)]
    p["resources"][0]["capacity"] = str(high + 1)
    assert policy.request(["run", p]) == {"error": "E_SCHEMA"}
    yield ["run", p]


def mixed():
    # First allocate time, then require time and a seat together. Admissions
    # must see the remaining seats as well as each applicant's personal ceiling.
    p = share([1, 1, 1], [0]*3, [1]*3, 2)
    p["resources"][0].update(capacity="4", precision="2")
    p["resources"].append(resource("place", 2, 1, "seat"))
    p["steps"][0].update(order="least", guarantee="1", carry="unused")
    p["history"] = [
        dict(person="p0", resource="unit", round="4", received="1", used="0"),
        dict(person="p2", resource="unit", round="4", received="0", used="0")]
    bids = [dict(person=x, score="1", min="2", items=[
        dict(resource="unit", amount="2"), dict(resource="place", amount="1")])
        for x in ("p1", "p0")]
    p["steps"].append(dict(fund(bids, "greedy"), resource="unit"))
    names = ["p0", "p1", "p2"]
    p["steps"].extend(matching({x: ["place"] for x in names}, {"place": names}, {"place": 2})["steps"])
    snapshot = deepcopy(p)
    answer = policy.request(["run", p])
    assert p == snapshot
    assert totals(answer, "unit") == [0, 1, 1, 2, 0, 0, 0, 0]
    assert totals(answer, "place") == [0, 0, 0, 1, 0, 0, 1, 0]
    assert all(row["unused"] == "0" for row in answer["balances"])
    yield ["run", p]
    yield ["verify", p, answer]
    yield ["explain", p, "p0"]
    q = deepcopy(p)
    q["steps"][0]["cap"] = "4"
    assert totals(policy.request(["run", q]), "unit")[:3] == [2, 1, 1]
    yield ["compare", p, q]
    q["steps"][0]["cap"] = "0"
    assert policy.request(["run", q]) == {"error": "E_INFEASIBLE"}
    yield ["run", q]
    q["steps"][-1]["rows"][-1]["choices"] = ["missing"]
    assert policy.request(["run", q]) == {"error": "E_SCHEMA"}
    yield ["run", q]


def transport(reader):
    exe = command(reader)
    invalid = [b"", b"\xff", b"\xef\xbb\xbf[]", b"[]x", b"[NaN]", b"[01]", b'["\\uD800"]',
               b'{"a":1,"\\u0061":2}', b"{}\v", b'["run",{},]']
    data = b"\n".join(invalid + [b'["run",{}]\r', b'["run",{"janus":null}]'])
    out = subprocess.run([*exe, "batch"], input=data, capture_output=True, timeout=60, check=True)
    assert out.stdout.endswith(b"\n")
    assert [json.loads(x) for x in out.stdout.splitlines()] == (
        [{"error": "E_JSON"}]*len(invalid) + [{"error": "E_SCHEMA"}, {"error": "E_VERSION"}])
    p, r = EXAMPLES / "schools.json", EXAMPLES / "schools.result.json"
    missing = EXAMPLES / "missing.json"
    for argv, code, expected in [
            (["verify", p, r], 0, {"status": "matched"}),
            (["verify", p, p], 1, {"status": "disagreement"}),
            (["run", missing], 1, {"error": "E_IO"}),
            (["run", missing, p], 1, {"error": "E_USAGE"}),
            (["compare", ROOT / "POLICY.md", missing], 1, {"error": "E_JSON"}),
            (["explain", p, "a"], 0, policy.request(["explain", json.loads(p.read_bytes()), "a"]))]:
        out = subprocess.run([*exe, *argv], input=b"", capture_output=True, timeout=60)
        assert out.returncode == code and out.stdout.endswith(b"\n") and json.loads(out.stdout) == expected
    print("12 raw requests and 6 CLI cases passed")


def scale():
    rng = random.Random(6529)
    for _ in range(2200):
        p = share([1, 1, 1], [0]*3, [3]*3, 3)
        p["resources"][0].update(capacity=str(rng.randrange(1, 20)), limit=str(rng.randrange(1, 12)))
        p["resources"].append(resource("seat", rng.randrange(1, 5), 1, "seat"))
        names = ["p0", "p1", "p2"]
        for person in names:
            for at in range(1, 5):
                if rng.randrange(2):
                    n = rng.randrange(4)
                    p["history"].append(dict(person=person, resource="unit", round=str(at),
                                             received=str(n), used=str(rng.randrange(n+1))))
        template = p["steps"].pop()
        for j in range(rng.randrange(2, 9)):
            operation = rng.randrange(3)
            order = rng.choice(["listed", "least", "rotation", "waiting", "losses", "credit"])
            if operation == 0:
                step = dict(deepcopy(template), order=order, carry=rng.choice(["unused", "none"]),
                            method=rng.choice(["hamilton", "dhondt", "webster"]))
                if rng.randrange(4) == 0:
                    step.update(guarantee=str(rng.randrange(1, 6)))
            elif operation == 1:
                priorities = {"seat": rng.sample(names, rng.randrange(4))}
                step = matching({n: ["seat"] for n in names}, priorities, {"seat": 2},
                                rng.choice(["serial", "deferred"]))["steps"][0]
            else:
                bids = [dict(person=n, score=str(rng.randrange(10)), min="1",
                             items=[dict(resource=r, amount="1") for r in ("unit", "seat")])
                        for n in names]
                mode = rng.choice(["count", "priority", "greedy", "score"])
                step = dict(fund(bids, mode, order), resource="unit")
            step.update(id="s"+str(j))
            rng.shuffle(step["rows"])
            p["steps"].append(step)
        yield ["run", p]
        q = deepcopy(p)
        q["steps"].reverse()
        yield ["compare", p, q]
    for n in (9999, 10000, 10001):
        p = share(list(range(1, n+1)), [0]*n, [12]*n, 100000, "webster")
        result = policy.request(["run", p])
        if n > 10000:
            assert result == {"error": "E_SCHEMA"}
        else:
            assert sum(totals(result, "unit")) == 100000
        yield ["run", p]
    for n in (10, 11):
        p = share([2]*10000, [0]*10000, [20]*10000, 10000)
        p["steps"] = [dict(p["steps"][0], id="r"+str(i)) for i in range(n)]
        result = policy.request(["run", p])
        if n == 10:
            assert len(result["decisions"]) == 100000
            assert sum(totals(result, "unit")) == 10000
        else:
            assert result == {"error": "E_LIMIT"}
        yield ["run", p]


def requests(count):
    rng = random.Random(6529)
    yield from scenarios()
    yield from shares(rng, count)
    yield from funding(rng, count)
    yield from schools(rng, count)
    yield from queues()
    yield from histories()
    yield from malformed()
    yield from bounds()
    yield from mixed()
    yield from extra_seat()
    yield from policy_boundaries()
    yield from credit_rounds()
    yield from json.loads((ROOT / "trials/wd42/policy-requests.json").read_bytes())


def command(reader):
    exe = ["node"] if reader.suffix in (".cjs", ".js") else [sys.executable, "-B"]
    return [*exe, str(reader)]


def batch(reader, cases):
    data = b"".join(json.dumps(row, separators=(",", ":")).encode()+b"\n" for row in cases)
    output = subprocess.run([*command(reader), "batch"], input=data, stdout=subprocess.PIPE,
                            check=True, timeout=240).stdout
    return [json.loads(line) for line in output.splitlines()]


def check(reader, cases):
    observed = batch(reader, cases)
    for args, other in zip(cases, observed, strict=True):
        answer = policy.request(args)
        assert other == answer, (str(args)[:300], str(answer)[:180], str(other)[:180])


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--reader", type=Path, default=ROOT / "policy.py")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--stress", action="store_true")
    mode.add_argument("--scale", action="store_true")
    args = parser.parse_args()
    if not __debug__:
        raise SystemExit("Run without Python optimization")
    transport(args.reader)
    pending, total = [], 0
    cases = scale() if args.scale else requests(2000 if args.stress else 100)
    for request in cases:
        pending.append(deepcopy(request))
        total += 1
        if len(pending) == 200:
            check(args.reader, pending)
            pending.clear()
    if pending:
        check(args.reader, pending)
    print(total, "policy requests matched")

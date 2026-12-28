"""Independent expectations for publications, event cutoffs and shared clocks."""
from copy import deepcopy
from itertools import product
from hashlib import sha256

from replay import MAX, VERSION, digest, evaluate, validator
from wd15 import ROOT, encoded, load


def leaves(obj, path=()):
    if isinstance(obj, (dict, list)):
        for k, value in (obj.items() if isinstance(obj, dict) else enumerate(obj)):
            yield from leaves(value, (*path, k))
    else:
        yield path, obj


def publications(check):
    # Mutate every leaf, including fields inside arrays. Do not use host
    # equality to decide whether swapping a Boolean for a number is a change.
    examples = [
        ("verify", "vectors/holder-roster.result.json", ["vectors/holder-roster.plan.json"], []),
        ("verify-book", "books/linked-release.receipt.json", ["books/linked-release.book.json"], []),
        ("verify-claims", "external/festival-1.receipt.json",
         ["vectors/festival.plan.json", "external/festival-1.journal.json"], []),
        ("verify-replacement", "books/linked-release.replacement.json",
         ["books/festival.book.json", "books/linked-release.book.json"], ["external/festival-1.journal.json"]),
    ]
    count = 0
    for mode, publication, before, after in examples:
        base = load(publication)
        prefix = [mode, *(str(ROOT / p) for p in before)]
        suffix = [str(ROOT / p) for p in after]
        yield check("valid-" + mode, "matched", *prefix, base, *suffix)
        for path, prior in leaves(base):
            for changed in (0, 1, 777, 0.0, 1.0, None, True, False):
                if type(prior) is type(changed) and prior == changed:
                    continue
                value = deepcopy(base)
                row = value
                for part in path[:-1]:
                    row = row[part]
                row[path[-1]] = changed
                name = f"{mode}-{path}-{changed}"
                item = check(name, "disagreement", *prefix, value, *suffix)
                assert item[2]["comparison"] == "disagreement"
                if type(changed) is bool:
                    assert item[2]["suppliedHash"] == digest(value)
                else:
                    assert "suppliedHash" not in item[2]
                yield item
                count += 1
                if type(prior) is bool and type(changed) is not bool:
                    yield check("pinned-" + name, "integrity", *prefix, value, *suffix,
                                "--receipt-hash", digest(base))
    assert count == 580


def seed_times(check):
    # A commitment freezes all seeds together and every non-seed field.
    plan = load("vectors/tie-draw.plan.json")
    plan["steps"].insert(1, {"op": "draw", "from": "pick", "id": "lot", "count": "2", "seed": "0"*64})
    plan["steps"][2]["from"] = "lot"
    for decision in (None, 0, 8, MAX):
        projection = deepcopy(plan)
        if decision is not None:
            projection["decision"] = dict(at=str(decision), index="0")
        pin = digest(projection)
        final = deepcopy(projection)
        final["steps"][0]["tieSeed"] = "1"*64
        final["steps"][1]["seed"] = "2"*64
        want = dict(janus=VERSION, planHash=digest(final), commitment=pin, steps=["pick", "lot"])
        regular = check(f"projection-{decision}", "ok", "check-seeds", final, pin)
        assert regular[2] == want
        yield regular
        for event in (0, 7, 8, 9, MAX, MAX+1, "00", "", "-1", "+1", " 1", "1.0", "١", "9"*5000):
            valid = decision is not None and isinstance(event, int) and event <= decision
            case = check(f"event-{decision}-{str(event)[:12]}", "ok" if valid else "E_SEED",
                         "check-seeds", final, pin, str(event))
            validator("seeds").validate(case[2])
            if valid:
                assert case[2] == dict(want, eventAt=str(event))
            yield case
        if decision == 8:
            delayed = dict(final, decision=dict(at="9", index="0"))
            yield check("delay-with-old-pin", "E_SEED", "check-seeds", delayed, pin, "9")
            yield check("bad-plan-first", "E_SCHEMA", "check-seeds", dict(final, extra=True), pin, "00")
            yield check("event-option", "usage", "check-seeds", final, pin, "--event")
            yield check("two-events", "usage", "check-seeds", final, pin, "7", "8")


def record(plan, name, at):
    result = evaluate(encoded(plan))
    assert "allocations" in result, result
    return dict(id=name, kind="record", at=str(at), source="Earlier round", method="Published winners",
                result=result, resultHash=digest(result))


def clocks(check):
    # The time may come from the child, a sibling or a different height.
    # The graph may also contain a competing binding error.
    for native, supplier, at, dated in product((False, True), ("child", "sibling", "unused", "other"),
                                              (7, 8, 9), (False, True)):
        label = f"{native}-{supplier}-{at}-{dated}"
        parent = load("vectors/" + ("6529-rollup" if native else "holder-roster") + ".plan.json")
        parent.pop("decision", None)
        view = "state" if native else "snapshot"
        height = "height" if native else "number"
        for t in parent["inputs"]:
            t[view].pop("blockTime", None)
        if dated:
            parent["decision"] = dict(at=str(at), index="0")
        earlier = record(parent, "past", at)
        donor = deepcopy(parent)
        donor.update(id="parallel", decision=dict(at="8", index="1"))
        for table in donor["inputs"]:
            snap = table[view]
            snap["blockTime"] = "8"
            if supplier == "other":
                snap[height] = str(int(snap[height])+1)
                snap["root" if native else "hash"] = ("0x" if not native else "") + "e"*64
        child = dict(janus=VERSION, id="later", chain=parent["chain"], unit=parent["unit"],
                     decision=dict(at="10", index="0"), inputs=[earlier],
                     steps=[{"op": "grant", "from": "past", "id": "award", "phase": "next",
                             "amount": "1", "cap": "10"}])
        pool = [parent]
        active = [parent]
        if supplier == "child":
            child["inputs"].extend(donor["inputs"])
        else:
            pool.append(donor)
            if supplier != "unused":
                active.append(donor)
                later = record(donor, "branch", 8)
                later["index"] = "1"
                child["inputs"].append(later)
        early = at < 8 and supplier in ("child", "sibling")
        error = ("E_BINDING" if dated else "E_RECORD") if early else None
        result = evaluate(encoded(child))
        assert "allocations" in result, (label, result)
        for order in ([pool, pool[::-1]] if len(pool) > 1 else [pool]):
            link = check("links-" + label, "inconsistent" if error else "matched",
                         "verify", child, result, "--links", *order)
            assert link[2].get("error") == error
            yield link
        stock = dict(chain=parent["chain"], unit=parent["unit"], committed="0", capacity="100")
        book = dict(janus=VERSION, id="supply", inventory=[stock], plans=[*active, child],
                    evidence=[], source="Common stock")
        yield check("book-" + label, error or ("ok" if dated else "E_COMMITTED"), "book", book)
        if early and not dated:
            broken = deepcopy(book)
            for table in broken["plans"][1]["inputs"]:
                if view in table:
                    table[view]["root" if native else "hash"] = ("0x" if not native else "") + "f"*64
            if supplier == "sibling":
                fixed = record(broken["plans"][1], "branch", 8)
                fixed["index"] = "1"
                broken["plans"][-1]["inputs"][-1] = fixed
            yield check("binding-first-" + label, "E_BINDING", "book", broken)
            short = dict(book, inventory=[dict(stock, capacity="1")])
            yield check("time-before-stock-" + label, "E_RECORD", "book", short)


def accounting(check):
    # A phase is a reporting key. Each exact step has its own cap.
    # Cross those caps with both global constraints, including simultaneous errors.
    wallet = "0x" + "1"*40
    for same, cap, budget, ceiling in product((False, True), (1, 2, 3), (2, 3, 4), (2, 3, 4)):
        phase = "one" if same else "two"
        first = {"op": "grant", "id": "first", "phase": "one", "from": "people", "amount": "1", "cap": "1"}
        last = dict(first, id="second", phase=phase, amount="2", cap=str(cap))
        plan = dict(janus=VERSION, chain="1", id="two-grants", unit=dict(kind="spot", id="seat"),
                    inputs=[dict(id="people", kind="set", rows=[wallet], source="One entrant")],
                    steps=[first, last], budget=str(budget), perRecipient=str(ceiling))
        expected = ("E_CAP" if cap < 2 else "E_BUDGET" if budget < 3 else
                    "E_LIMIT" if ceiling < 3 else "ok")
        item = check(f"grants-{same}-{cap}-{budget}-{ceiling}", expected, "plan", plan)
        if expected == "ok":
            assert item[2]["grants"] == [dict(id="first", awarded="1", unused="0"),
                                          dict(id="second", awarded="2", unused=str(cap-2))]
            amounts = [("one", "3")] if same else [("one", "1"), ("two", "2")]
            assert item[2]["allocations"] == [dict(phase=p, recipient=wallet, amount=q) for p, q in amounts]
        yield item


def sources(check):
    plan = load("vectors/three-sources.plan.json")
    coin, rep, bank = plan["inputs"]
    data = (ROOT / "external/synthetic-register.txt").read_bytes()
    assert sha256(data).hexdigest() == bank["snapshot"]["evidence"]
    assert data.decode().splitlines() == bank["rows"]
    # A zero balance is invalid. A zero reputation fails the threshold.
    # Missing membership removes the principal before the numeric filters.
    for source in (coin, rep, bank):
        changed = deepcopy(plan)
        table = next(t for t in changed["inputs"] if t["id"] == source["id"])
        address = next(x for x in table["rows"] if
                       (x if isinstance(x, str) else x["address"]).endswith("1"*40))
        if source is not bank:
            address["value"] = "0"
            below = check("zero-" + source["id"], "E_SCHEMA" if source is coin else "ok", "plan", changed)
            if source is rep:
                assert below[2]["allocations"] == []
            yield below
        table["rows"].remove(address)
        if "mapping" in table:
            table["mapping"] = [m for m in table["mapping"] if m["recipient"] != "1"*64]
        if table["id"] == "register":
            raw = ("\n".join(table["rows"])+"\n").encode()
            table["snapshot"]["evidence"] = sha256(raw).hexdigest()
        expected = "E_MISSING" if source is rep else "ok"
        item = check("without-" + source["id"], expected, "plan", changed)
        if source is not rep:
            assert item[2]["allocations"] == []
        yield item


def requests(directory, reference, groups=(accounting, sources, seed_times, clocks, publications)):
    serial = 0

    def file(arg):
        nonlocal serial
        if isinstance(arg, str):
            return arg
        serial += 1
        path = directory / f"wd18-{serial}.json"
        path.write_bytes(encoded(arg))
        return str(path)

    def check(label, outcome, *args):
        cmd = list(map(file, args))
        response = reference(cmd)
        actual = response.get("status", response.get("error", "ok"))
        assert actual == outcome, (label, outcome, actual, response.get("error"))
        return label, cmd, response

    for group in groups:
        yield from group(check)

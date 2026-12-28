"""Cross-reader replacement checks, including cumulative releases and failed handovers."""
from copy import deepcopy
from itertools import product
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import inventory
import replay
from wd15 import encoded, load


def requests(directory):
    schema = replay.validator("replacement")
    serial = 0

    def save(doc):
        nonlocal serial
        serial += 1
        path = directory / ("handover-" + str(serial))
        path.write_bytes(doc if isinstance(doc, bytes) else encoded(doc))
        return str(path)

    first = load("books/festival.book.json")
    new = load("books/linked-release.book.json")
    empty, held, full = [load(f"external/festival-{i}.journal.json") for i in range(3)]
    assert new["evidence"] == first["plans"] == [load("vectors/festival.plan.json")]
    assert new["closing"] == [replay.digest(held)]

    def run(label, before, after, journals, outcome, **expected):
        paths = [save(x) for x in (before, after, *journals)]
        got = inventory.replace(*paths)
        schema.validate(got)
        assert got.get("status", got.get("error")) == outcome, (label, got)
        assert all(got[k] == v for k, v in expected.items()), (label, got)
        return label, ["replace", *paths], got

    baseline = run("handover", first, new, [held], "reconciled")
    assert baseline[2] == load("books/linked-release.replacement.json")
    yield baseline
    partial = load("books/partial-release.book.json")
    partial_case = run("two-partial-releases", first, partial, [empty], "reconciled")
    assert [r["carried"] for r in partial_case[2]["awards"]] == ["1", "1"]
    yield partial_case
    # Omitting journals is correct when no prior award has a claim policy.
    direct = deepcopy(first)
    original = direct["plans"][0]
    original.pop("claim")
    successor = deepcopy(new)
    successor.update(supersedes=replay.digest(direct), closing=[], evidence=[original])
    record = next(t for t in successor["plans"][0]["inputs"] if t["kind"] == "record")
    record["result"] = replay.evaluate(encoded(original))
    record["resultHash"] = replay.digest(record["result"])
    successor["releases"][0]["planHash"] = replay.digest(original)
    yield run("no-claims", direct, successor, [], "reconciled")

    # Separately valid appends must leave both handover fields untouched.
    start = deepcopy(new)
    start["inventory"][0]["capacity"] = "6"
    for field, value in (("supersedes", "c"*64), ("closing", [])):
        end = deepcopy(start)
        end["plans"].append(dict(end["plans"][0], id="again"))
        end[field] = value
        assert "balances" in inventory.check(encoded(end))
        error = {"error": "E_PREFIX"}
        assert inventory.check(encoded(end), encoded(start)) == error
        yield field + "-append", ["extend", save(start), save(end)], error
    yield run("unbound", first, dict(new, supersedes="0"*64), [held], "E_REPLACE")
    yield run("unpaired", first, dict(new, closing=None), [held], "E_SCHEMA")
    yield run("precedence", b"{", dict(new, janus="earlier"), [], "E_VERSION")
    yield run("invalid-prior", b"{", new, [], "E_JSON")
    yield run("absent", first, new, [], "E_CLOSING")
    yield run("duplicated", first, new, [held, held], "E_CLOSING")
    yield run("malformed", first, new, [b"{"], "E_CLOSING")
    yield run("wrong-head", first, new, [empty], "E_CLOSING")
    late = deepcopy(held)
    late["claims"][0]["at"] = "61"
    yield run("late", first, dict(new, closing=[replay.digest(late)]), [late], "E_CLOSING")
    clipped = load("books/waitlist-approved.book.json")
    clipped.update(supersedes=new["supersedes"], closing=new["closing"], opening=new["opening"])
    clipped["plans"][0]["decision"] = new["plans"][0]["decision"]
    missing = run("dropped", first, clipped, [held], "disagreement", lineage=False)
    assert [r["state"] for r in missing[2]["awards"]] == ["missing", "missing"]
    yield missing
    reserved = deepcopy(first)
    reserved["inventory"][0].update(committed="1", capacity="5")
    yield run("unattributed", reserved, dict(new, supersedes=replay.digest(reserved)),
              [held], "disagreement", reserves=False)
    extended = deepcopy(first)
    extended["inventory"].append(dict(extended["inventory"][0], unit=dict(kind="right", id="other")))
    yield run("scope", extended, dict(new, supersedes=replay.digest(extended)), [held], "E_REPLACE")

    # All possible releases of two pairs under each of three closing heads.
    people = [r["subject"] for r in full["claims"]]
    for routed, journal in enumerate((empty, held, full)):
        for x, y in product(range(3), repeat=2):
            candidate = deepcopy(new)
            candidate["closing"] = [replay.digest(journal)]
            stock = candidate["inventory"][0]
            stock.update(committed=str(4 - x - y), capacity="6")
            rows = [dict(new["releases"][0], recipient=k, amount=str(v))
                    for k, v in zip(people, (x, y)) if v]
            if rows:
                candidate["releases"] = rows
            else:
                del candidate["releases"]
            expected = ["routedConflict" if n and i < routed else "released" if n else "carried"
                        for i, n in enumerate((x, y))]
            outcome = "disagreement" if "routedConflict" in expected else "reconciled"
            case = run(f"pairs-{routed}-{x}-{y}", first, candidate, [journal], outcome)
            awards = case[2]["awards"]
            assert [r["state"] for r in awards] == expected
            assert [r["blockedByRelease"] for r in awards] == [
                "1" if n == 1 and i >= routed else "0" for i, n in enumerate((x, y))
            ]
            assert [r["carried"] for r in awards] == [str(2 - x), str(2 - y)]
            assert [r["routed"] for r in awards] == [i < routed for i in range(2)]
            yield case

    # A later correction carries the first promotion too. No new steps cite it.
    second = deepcopy(new)
    second["inventory"][0].update(committed="3", capacity="5")
    second["releases"][0]["amount"] = "1"
    yield run("partial", first, second, [held], "reconciled")
    prior = second["plans"][0]
    published = replay.evaluate(encoded(prior))
    last = dict(janus=replay.VERSION, planHash=replay.digest(prior),
                resultHash=replay.digest(published), claims=[])
    third = deepcopy(second)
    third.update(supersedes=replay.digest(second), closing=[replay.digest(held), replay.digest(last)],
                 opening=dict(at="200", index="0"), evidence=second["evidence"] + [prior])
    active = third["plans"][0]
    active.update(id="later", decision=dict(at="201", index="0"))
    active.pop("claim")
    active["steps"][-1].update(amount="1", cap="1")
    third["inventory"][0].update(committed="4", capacity="5")
    third["releases"][0].update(amount="2", evidence="b"*64)
    case = run("cumulative", second, third, [held, last], "reconciled")
    assert [(r["before"], r["after"], r["carried"]) for r in case[2]["awards"]] == [
        ("0", "0", "2"), ("1", "2", "0"), ("0", "0", "2")]
    yield case
    wrong = dict(third, closing=[replay.digest(empty), replay.digest(last)])
    yield run("rewrite-closure", second, wrong, [empty, last], "E_CLOSING")
    for amount, evidence in ((0, ""), (1, "b"), (2, "a"), (1, "a")):
        b = deepcopy(third)
        b["inventory"][0].update(committed=str(6 - amount), capacity=str(7 - amount))
        if amount:
            b["releases"][0].update(amount=str(amount), evidence=evidence*64)
        else:
            del b["releases"]
        valid = amount == 1 and evidence == "a"
        case = run(f"revision-{amount}-{evidence}", second, b, [held, last],
                   "reconciled" if valid else "disagreement")
        assert case[2]["awards"][1]["state"] == ("released" if valid else "revisionConflict")
        yield case

    for low, high in (("concealed-awards", "parent-debited"), ("waitlist-gross", "waitlist-full")):
        bad, control = [load(f"books/{name}.book.json") for name in (low, high)]
        assert bad["inventory"][0]["committed"] != control["inventory"][0]["committed"]
        bad["inventory"][0]["committed"] = control["inventory"][0]["committed"]
        assert bad == control
        if high == "waitlist-full":
            control["inventory"][0]["capacity"] = "6"
        result = inventory.check(encoded(control))
        assert "balances" in result
        yield high + "-funded", ["book", save(control)], result
    # The standing threshold admits scores above five, even when wallet
    # grouping is what allowed the winning principal to qualify.
    for score in ("4", "5", "6"):
        plan = load("vectors/6529-rollup.plan.json")
        nic = next(t for t in plan["inputs"] if t["id"] == "nic")
        nic["rows"][0]["value"] = score
        result = replay.evaluate(encoded(plan))
        assert len(result["allocations"]) == int(int(score) >= 5)
        yield "nic-" + score, ["plan", save(plan)], result

    mapped = load("vectors/reject-sso-wallet.plan.json")
    mapped["inputs"][1]["snapshot"]["kind"] = "register"
    outcome = replay.evaluate(encoded(mapped))
    assert "allocations" in outcome, outcome
    yield "wallet-register", ["plan", save(mapped)], outcome

    # A timestamp supplied only by another plan still constrains this decision.
    for opening in (True, False):
        for reverse in (True, False):
            p = load("vectors/holder-roster.plan.json")
            q = deepcopy(p)
            del q["inputs"][0]["snapshot"]["blockTime"]
            p["inputs"][0]["snapshot"]["blockTime"] = "5"
            q.update(id="earlier", decision=dict(at="4", index="0"))
            if opening:
                q.pop("decision")
                q.update(claim=dict(chain="1", opens="4", until="7", method="Test"))
            b = dict(janus=replay.VERSION, id="clock", source="Trial", evidence=[],
                     plans=[p, q] if reverse else [q, p],
                     inventory=[dict(chain=p["chain"], unit=p["unit"], committed="0", capacity="6")])
            assert inventory.check(encoded(b)) == {"error": "E_BINDING"}
            yield "inherited-clock", ["book", save(b)], {"error": "E_BINDING"}

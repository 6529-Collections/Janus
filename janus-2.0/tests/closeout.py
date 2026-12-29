"""Executable issuer example. Models serialized decisions without any external writes."""

import json
import sys
from copy import deepcopy
from itertools import permutations
from pathlib import Path

if not __debug__:
    raise SystemExit("Enable assertions")

D = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(D))
from external import claims
from inventory import check, reconcile
from replay import digest, evaluate


def encode(x):
    return json.dumps(x, sort_keys=True, separators=(",", ":")).encode()


def load(f):
    return json.loads((D / f).read_bytes())


old = load("books/festival.book.json")
new = load("books/linked-release.book.json")
plan = old["plans"][0]
initial = load("external/festival-1.journal.json")
offer = load("external/festival-2.journal.json")
replacement = new["plans"][0]


def entitlement(r):
    return (r["phase"], r.get("subject", r.get("recipient")))


def amount(rows):
    return sum(int(row["amount"]) for row in rows)


def route(journal, prior):
    return claims(encode(plan), encode(journal), encode(prior))


def review_membership():
    # A candidate receives this confirmation privately, tied to a frozen revision.
    name1, name2, name3 = sorted(plan["inputs"][1]["rows"])
    assignments = {"first": name1, "second": name2, "third": name3}
    frozen = digest([digest(plan), assignments])

    def confirmed(lookup, participant, alias, active):
        if digest([digest(plan), lookup]) != frozen:
            return "dispute"
        if not active:
            return "recovery"
        if lookup.get(participant) != alias or alias not in plan["inputs"][1]["rows"]:
            return "dispute"
        return "confirmed"

    assert confirmed(assignments, "first", name1, True) == "confirmed"
    assert confirmed(assignments, "second", name2, False) == "recovery"
    assert confirmed(assignments, "second", name1, True) == "dispute"
    swapped = {**assignments, "first": name2, "second": name1}
    assert confirmed(swapped, "first", name2, True) == "dispute"
    assert (
        confirmed({"first": name1, "third": name3}, "second", name2, True) == "dispute"
    )
    public = load("vectors/four-communities.plan.json")
    holders, members = public["inputs"][:2]
    # Estimate exactly what can be linked by an observer of the two public tables.
    linked = {
        r["address"] for r in holders["mapping"] if r["recipient"] in members["rows"]
    }
    assert len(linked) == 20
    assert ("0x" + format(31, "040x")) in linked
    # An arbitrary one-to-one relabeling of every alias leaves that overlap intact.
    labels = {
        x: digest(["fictional", x])
        for x in set(members["rows"]) | {r["recipient"] for r in holders["mapping"]}
    }
    private = [labels[v] for v in members["rows"]]
    assert {
        r["address"] for r in holders["mapping"] if labels[r["recipient"]] in private
    } == linked


def exercise(actions, permitted=True):
    # The opening two tickets are already routed. A and B compete for the other pair.
    # A serial transaction reads the revision and checks the actual journal head.
    active = True
    accepted = initial
    events = []
    closing = None
    for action in actions:
        if action == "close":
            active = False
            closing = digest(accepted)
            events.append([action, "retired", closing])
            continue
        # Both proposals refer to the same closing head of the preceding round.
        candidate = deepcopy(offer)
        last = candidate["claims"][-1]
        last.update(
            at="60", address="0x" + action * 40, evidence=digest(["synthetic", action])
        )
        assert "error" not in route(candidate, initial)
        if not active:
            status = "retired"
        elif digest(accepted) != digest(initial):
            status = "stale"
        else:
            assert "error" not in route(candidate, accepted)
            accepted = candidate
            status = "routed"
        events.append([action, status, digest(accepted)])
    assert not active and closing == digest(accepted)
    routed = claims(encode(plan), encode(accepted))
    held = amount(routed["routes"])
    unclaimed = amount(routed["unclaimed"])
    assert held + unclaimed == 4
    assert held == (2 if actions[0] == "close" else 4)
    # An unanswered or disputed award stays charged until an authorized release.
    release = unclaimed if permitted else 0
    committed = 4 - release
    replacement_book = deepcopy(new)
    replacement_book["inventory"][0]["committed"] = str(committed)
    replacement_book["closing"] = [digest(accepted)]
    if release == 0:
        del replacement_book["releases"]
    decision = check(encode(replacement_book))
    handover = reconcile(encode(old), encode(replacement_book), [encode(accepted)])
    if release == 2:
        assert handover["status"] == "reconciled"
        assert [row["state"] for row in handover["awards"]] == ["carried", "released"]
        assert decision["balances"][0]["remaining"] == "0"
        assert held == 2 and committed == 2
        # Retrying a carried award under the new plan cannot reuse the old grant.
        revised = evaluate(encode(replacement))
        assert not {entitlement(r) for r in routed["routes"]} & {
            entitlement(r) for r in revised["allocations"]
        }
        assert claims(encode(replacement), encode(accepted)) == {"error": "E_LINK"}
        assert amount(revised["allocations"]) + committed == 4
        # A successor grant gets a fresh authorization. It cannot take an old route.
        plan_pin = digest(replacement)
        entry = revised["allocations"][0]
        journal = {
            "janus": revised["janus"],
            "planHash": plan_pin,
            "resultHash": digest(revised),
            "claims": [],
        }
        row = {
            "phase": entry["phase"],
            "subject": entry["recipient"],
            "address": "0x" + "3" * 40,
            "at": "101",
            "evidence": digest(["synthetic-successor", plan_pin, entry]),
        }
        proposed = {**journal, "claims": [row]}
        issued = claims(encode(replacement), encode(proposed), encode(journal))
        assert amount(issued["routes"]) == 2 and not issued["unclaimed"]
        assert claims(encode(replacement), encode(proposed), encode(proposed)) == {
            "error": "E_PREFIX"
        }
        assert claims(encode(plan), encode(proposed)) == {"error": "E_LINK"}
        assert amount(issued["routes"]) + held == 4
    else:
        assert decision == handover == {"error": "E_INVENTORY"}
    return {
        "actions": events,
        "releaseAuthorized": permitted,
        "routed": held,
        "committed": committed,
        "released": release,
        "successor": decision.get("error", "accepted"),
        "closingJournal": closing,
        "priorBook": digest(old),
        "successorBook": digest(replacement_book) if release else None,
    }


def review():
    assert digest(old) in new["source"]
    assert check(encode(old))["balances"][0]["remaining"] == "0"
    outcomes = [
        exercise(seq, approval)
        for seq in permutations(["1", "2", "close"])
        for approval in (False, True)
    ]
    assert sum(o["successor"] == "accepted" for o in outcomes) == 2
    assert sum(o["routed"] == 4 for o in outcomes) == 8
    return outcomes


def partial_release():
    # The successor still wants a pair. Releasing one unit leaves one short.
    for released in (0, 1, 2):
        proposal = deepcopy(new)
        proposal["source"] = "Synthetic successor with explicit release of " + str(released)
        proposal["inventory"][0]["committed"] = str(4 - released)
        if released:
            proposal["releases"][0]["amount"] = str(released)
        else:
            del proposal["releases"]
        outcome = reconcile(encode(old), encode(proposal), [encode(initial)])
        if released < 2:
            assert outcome == {"error": "E_INVENTORY"}
        else:
            assert outcome["status"] == "reconciled"


def cancel_without_reissue():
    """Release the pair without assigning the freed tickets."""
    proposal = deepcopy(new)
    proposal["plans"][0]["steps"][1]["remove"].append("students")
    result = reconcile(encode(old), encode(proposal), [encode(initial)])
    assert result["status"] == "reconciled"
    balance, = check(encode(proposal))["balances"]
    assert (balance["committed"], balance["awarded"], balance["remaining"]) == ("2", "0", "2")
    proposal["plans"].clear()
    assert check(encode(proposal)) == {"error": "E_SCHEMA"}


def pending_appeal():
    """Private issuer example. Receipt time never substitutes for decision time."""
    request = deepcopy(offer["claims"][-1])
    private = dict(planHash=digest(plan), alias=request["subject"], aliasRevision="1",
                   terms=digest(plan["claim"]), receivedAt="99", decisionAt="100",
                   priorJournal=digest(initial), status="disputed", released="0")
    assert int(private["receivedAt"]) < int(plan["claim"]["until"])
    request["at"] = private["decisionAt"]
    proposed = {**initial, "claims": [*initial["claims"], request]}
    assert route(proposed, initial) == {"error":"E_CLAIM"}
    current = claims(encode(plan), encode(initial))
    assert current["journalHash"] == private["priorJournal"]
    assert current["unclaimed"][0]["recipient"] == private["alias"]
    private["held"] = current["unclaimed"][0]["amount"]
    assert int(private["held"]) + amount(current["routes"]) == 4
    return private


if __name__ == "__main__":
    review_membership()
    rows = review()
    partial_release()
    cancel_without_reissue()
    appeal = pending_appeal()
    if "--appeal" in sys.argv:
        print(json.dumps(appeal, indent=2))
    elif "--json" in sys.argv:
        print(json.dumps(rows, indent=2))
    else:
        print(len(rows), "serialized histories. Two admissible successor books.")

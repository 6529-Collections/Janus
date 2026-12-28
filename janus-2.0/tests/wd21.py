"""WD23 cross-domain cases with independent expectations for each axis."""
from copy import deepcopy
from itertools import product

import replay
from wd15 import encoded, load

WALLET = "0x" + "1" * 40
DOMAINS = {"1": WALLET, "10": "0x" + "2" * 40,
           "6529:" + "a"*64: "1"*64, "external:" + "a"*64: "x:" + "1"*64}


def snapshots():
    asset = load("vectors/equal-split.plan.json")["unit"]
    template = load("vectors/two-scores.plan.json")
    for chain, kind, change in product(DOMAINS, ("balances", "scores", "set", "list"),
                                        ("same", "different", "height", "hash", "time", "omit", "declared")):
        if change == "declared" and kind == "balances":
            continue
        p = deepcopy(template)
        p["chain"] = chain
        for i, t in enumerate(p["inputs"]):
            t["kind"] = kind
            if kind == "balances":
                t["asset"] = asset
            if kind in ("set", "list"):
                t["rows"] = [WALLET]
            elif change == "same":
                t["rows"][0]["value"] = "1"
            if change == "declared":
                t["snapshot"] = dict(kind="csv", chain="1", at="4", evidence=str(i+1)*64)
            else:
                snap = t["snapshot"]
                snap["blockTime"] = "4"
                if i:
                    if change == "hash":
                        snap["hash"] = "0x" + "b"*64
                    if change == "height":
                        snap.update(number="101", hash="0x" + "b"*64)
                    if change == "time":
                        snap["blockTime"] = "5"
                    if change == "omit":
                        del snap["blockTime"]
            if chain != "1":
                t["mapping"] = [dict(address=WALLET, recipient=DOMAINS[chain])]
        conflict = change in ("hash", "time") or (kind == "balances" and change in ("different", "omit"))
        expected = "E_BINDING" if conflict else "OK"
        yield "plan", p, expected
        # Move the two observations into separate plans in a common inventory.
        p["decision"] = dict(at="6", index="0")
        a, b = p["inputs"]
        second = dict(p, id="second", inputs=[b], steps=[dict(p["steps"][0], **{"from": b["id"]})])
        stock = dict(chain=chain, unit=p["unit"], capacity="2", committed="0")
        book = dict(janus=replay.VERSION, id="show", source="Test", evidence=[],
                    plans=[dict(p, inputs=[a]), second], inventory=[stock])
        yield "book", book, expected


def histories():
    template = load("vectors/history-overlap.plan.json")
    calendar = load("vectors/external-timeline.plan.json")["inputs"][0]
    contract = "0x" + "9"*40
    assets = [None, template["inputs"][0]["asset"],
              dict(kind="erc721", contract=contract, tokenId="1"),
              dict(kind="erc1155", contract=contract, tokenId="1")]
    for chain, asset, bound, form in product(DOMAINS, assets, (True, False), ("wallet", "destination", "empty")):
        p = deepcopy(template)
        p.update(chain=chain, budget="10")
        h = p["inputs"][0]
        p["inputs"] = [h]
        if asset:
            h["asset"] = asset
        else:
            del h["asset"]
        dest = DOMAINS[chain]
        if bound:
            h["bindings"] = calendar["id"]
            p["inputs"].append(dict(calendar, rows=[dict(address=WALLET, openingSubject=dest, changes=[])]))
        address = WALLET if form == "wallet" else dest
        h["rows"] = [] if form == "empty" else [dict(address=address, opening="1", changes=[])]
        wallet = bound or bool(asset) or chain.isdigit()
        if h["rows"] and wallet != address.startswith("0x"):
            expected = "E_SCHEMA"
        elif bound and address != WALLET and h["rows"]:
            expected = "E_TIMELINE"
        elif not bound and chain != "1":
            expected = "E_TIMELINE"
        else:
            expected = "OK"
        yield "plan", p, expected


def notices():
    def check(field, step, active):
        details = {}
        raw = encoded(p)
        got = replay.evaluate(raw, diagnostics=details)
        assert "error" not in got and got == replay.evaluate(raw), got
        assert details.get(field, []) == ([step] if active else []), (field, details)

    for limited in (True, False):
        p = load("vectors/equal-split.plan.json")
        if limited:
            p["perRecipient"] = "5"
        check("splitPriority", "prize", True)
        p["steps"][0]["cap"] = "9"
        check("splitPriority", "prize", False)
    for kind in ("list", "set"):
        p = load("vectors/fair-rounds.plan.json")
        p["inputs"][0]["kind"] = kind
        p["budget"] = "1"
        check("roundPriority", "places", kind == "set")
        p["budget"] = "3"
        check("roundPriority", "places", False)
        p = load("vectors/linked-selection.plan.json")
        p["inputs"][0]["kind"] = kind
        p["steps"][0] = dict(op="match", id="top", groups=[dict(input="candidates", seats="1")])
        check("matchPriority", "top", kind == "set")


def requests(directory, reference):
    notices()
    serial = 0

    def issue(mode, *docs):
        nonlocal serial
        cmd = [mode]
        for doc in docs:
            serial += 1
            path = directory / f"wd21-{serial}.json"
            path.write_bytes(encoded(doc))
            cmd.append(str(path))
        return f"wd21-{serial}", cmd, reference(cmd)

    for mode, doc, wanted in (*snapshots(), *histories()):
        case = issue(mode, doc)
        assert case[2].get("error", "OK") == wanted, (case[0], wanted, case[2], str(doc)[:620])
        yield case

    old = load("books/festival.book.json")
    extra = dict(chain="1", unit=load("vectors/equal-split.plan.json")["unit"], capacity="9", committed="0")
    old["inventory"].append(extra)
    new = load("books/linked-release.book.json")
    new.update(supersedes=replay.digest(old))
    new["inventory"].append(dict(extra, capacity="5"))
    head = load("external/festival-1.journal.json")
    for dispute in (False, True):
        if dispute:
            old["inventory"][1]["committed"] = "1"
            new["supersedes"] = replay.digest(old)
        case = issue("replace", old, new, head)
        assert case[2].get("status") == ("disagreement" if dispute else "reconciled"), case[2]
        assert case[2]["capacities"] == [
            dict(chain=s["chain"], unit=s["unit"], capacityBefore=s["capacity"], capacityAfter=n)
            for s, n in zip(old["inventory"], ("4", "5"), strict=True)]
        yield case

    for capacity in ("4", "6"):
        old = load("books/festival.book.json")
        new = load("books/linked-release.book.json")
        head = load("external/festival-1.journal.json")
        new["inventory"][0]["capacity"] = capacity
        case = issue("replace", old, new, head)
        stock = old["inventory"][0]
        row = dict(chain=stock["chain"], unit=stock["unit"], capacityBefore="4", capacityAfter=capacity)
        assert case[2]["capacities"] == [row] and case[2]["status"] == "reconciled"
        yield case
        for mutated in ([], [dict(row, capacityBefore="7")], [dict(row, capacityAfter="7")], [row, row]):
            mismatch = issue("verify-replacement", old, new, dict(case[2], capacities=mutated), head)
            assert mismatch[2]["comparison"] == "disagreement"
            yield mismatch

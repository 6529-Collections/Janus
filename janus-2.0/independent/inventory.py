"""Shared inventory receipts, authority-independent extension checks and reports."""
from collections import Counter

from engine import Allocation, plan_warnings
from identity import bindings, decisions, entry_status, shared
from wire import (VERSION, address, b32, Reject, array, asset_key, digest, fields, ident,
                  position, records, require, text, uint, unique, unit,
                  unsigned, version)


def envelope(b):
    version(b)
    fields(b, "janus id source inventory evidence plans", "opening releases")
    ident(b["id"])
    text(b["source"])
    if "opening" in b:
        fields(b["opening"], "at index")
        uint(b["opening"]["at"])
        uint(b["opening"]["index"])
    if "releases" in b:
        for item in array(b["releases"]):
            fields(item, "planHash phase recipient amount evidence")
            b32(item["planHash"])
            ident(item["phase"])
            address(item["recipient"], None)
            uint(item["amount"], 1)
            b32(item["evidence"])
    for stock in array(b["inventory"]):
        fields(stock, "chain unit capacity committed")
        unit(stock["unit"], stock["chain"], envelope=True)
        unsigned(stock["capacity"])
        unsigned(stock["committed"])
    for p in array(b["evidence"], True) + array(b["plans"]):
        require(isinstance(p, dict))


def key(obj):
    return asset_key(obj["chain"], obj["unit"])


def check_family(families, obj):
    c, u = obj["chain"], obj["unit"]
    if "contract" in u:
        k = (c, u["contract"])
        mode = u["kind"]
    elif u["kind"] == "nft6529":
        k = (c, u["workId"], u["classIndex"])
        mode = u["serial"] == "0"
    else:
        return
    require(families.setdefault(k, mode) == mode, "E_ASSET")


def dependencies(evidence, active):
    # Earlier evidence dependencies form a DAG. Compute the latest active
    # position reachable before crossing the first active node on each path.
    e = {ctx.hash: i for i, ctx in enumerate(evidence)}
    a = {ctx.hash: i for i, ctx in enumerate(active)}
    plans = {ctx.hash: ctx for ctx in evidence + active}
    used = set()
    latest = {}
    for ctx in evidence + active:
        bound = -1
        for t in records(ctx.p):
            h = t["result"]["planHash"]
            require(h in plans and plans[h].matches_record(t), "E_LINK")
            if h in e:
                require(ctx.hash not in e or e[h] < e[ctx.hash], "E_LINK")
                used.add(h)
                bound = max(bound, latest[h])
            else:
                bound = max(bound, a[h])
        if ctx.hash in a:
            require(bound < a[ctx.hash], "E_LINK")
        latest[ctx.hash] = bound
    # In an acyclic graph of earlier evidence every unused branch has a
    # highest-index tip with no incoming edge.
    require(used == e.keys(), "E_LINK")
    return latest


class Book:
    def __init__(self, b):
        envelope(b)
        self.doc = b
        stocks = b["inventory"]
        try:
            for row in stocks:
                maximum = unit(row["unit"], row["chain"])
                uint(row["committed"], 0, uint(row["capacity"], 0, maximum))
        except Reject:
            raise Reject("E_STOCK") from None
        unique(map(key, stocks))
        stock_map = {key(row): row for row in stocks}
        families = {}
        for row in stocks:
            check_family(families, row)

        try:
            evidence = [Allocation(p) for p in b["evidence"]]
            active = [Allocation(p) for p in b["plans"]]
        except Reject:
            raise Reject("E_PLAN") from None
        contexts = self.contexts = evidence + active
        unique(ctx.hash for ctx in contexts)
        latest = dependencies(evidence, active)
        bindings([ctx.p for ctx in contexts])
        decisions(contexts, linked=True)

        self.unlisted = []
        self.charged = set()
        self.attributed = Counter()
        for ctx in evidence:
            check_family(families, ctx.p)
            k = key(ctx.p)
            if k in stock_map:
                require(stock_map[k]["unit"] == ctx.p["unit"], "E_ASSET")
                if ctx.total:
                    self.charged.add(ctx.hash)
                    self.attributed[k] += ctx.total
            elif ctx.total:
                self.unlisted.append({"planHash": ctx.hash, "awarded": str(ctx.total)})

        releases = {}
        for row in b.get("releases", []):
            ref = row["planHash"], row["phase"], row["recipient"]
            require(ref not in releases, "E_COMMITTED")
            releases[ref] = int(row["amount"])
        for ctx in evidence:
            if ctx.hash not in self.charged:
                continue
            require("decision" in ctx.p, "E_COMMITTED")
            for award in ctx.result["allocations"]:
                ref = ctx.hash, award["phase"], award["recipient"]
                amount = releases.pop(ref, 0)
                require(amount <= int(award["amount"]), "E_COMMITTED")
                self.attributed[key(ctx.p)] -= amount
        require(not releases, "E_COMMITTED")
        require(not self.charged or "opening" in b, "E_COMMITTED")
        if "opening" in b:
            cutoff = position(b["opening"])
            for ctx in evidence:
                if ctx.hash in self.charged:
                    require(latest[ctx.hash] == -1 and position(ctx.p["decision"]) <= cutoff, "E_COMMITTED")
            for row in stocks:
                require(self.attributed[key(row)] <= int(row["committed"]), "E_COMMITTED")
            for ctx in active:
                require("decision" in ctx.p and position(ctx.p["decision"]) > cutoff, "E_COMMITTED")

        entries = []
        debits = Counter()
        for ctx in active:
            k = key(ctx.p)
            check_family(families, ctx.p)
            require(k in stock_map, "E_UNLISTED")
            require(stock_map[k]["unit"] == ctx.p["unit"], "E_ASSET")
            debits[k] += ctx.total
            entries.append({"planHash": ctx.hash, "resultHash": ctx.result_hash, "awarded": str(ctx.total)})
        balances = []
        for row in stocks:
            total = debits[key(row)]
            remaining = int(row["capacity"]) - int(row["committed"]) - total
            require(remaining >= 0, "E_INVENTORY")
            balances.append(dict(row, awarded=str(total), remaining=str(remaining)))
        self.receipt = {"janus": VERSION, "bookHash": digest(b), "entries": entries, "balances": balances}

    def details(self):
        opening = []
        for row in self.doc["inventory"]:
            amount = self.attributed[key(row)]
            opening.append({"chain": row["chain"], "unit": row["unit"], "committed": row["committed"],
                            "attributed": str(amount), "unattributed": str(int(row["committed"]) - amount)})
        return {"entry": entry_status(self.contexts), "openingEvidence": opening,
                "planWarnings": plan_warnings(self.contexts),
                "unlistedEvidence": self.unlisted, "sharedPositions": shared(self.contexts)}

    def extend(self, old):
        for k in ("id", "source", "inventory", "opening", "releases"):
            require(old.doc.get(k) == self.doc.get(k), "E_PREFIX")
        for k in ("evidence", "plans"):
            prefix = old.doc[k]
            require(self.doc[k][:len(prefix)] == prefix, "E_PREFIX")
        require(len(self.doc["plans"]) > len(old.doc["plans"]) and self.charged == old.charged, "E_PREFIX")
        return self.receipt

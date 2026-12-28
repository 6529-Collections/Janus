"""Shared inventory receipts, authority-independent extension checks and reports."""
from collections import Counter

from external import claims

from engine import Allocation, plan_warnings
from identity import bindings, decisions, entry_status, shared
from wire import (read, parse, VERSION, address, b32, Reject, array, asset_key, digest, fields, ident,
                  position, records, require, text, uint, unique, unit,
                  unsigned, version)


def envelope(b):
    version(b)
    fields(b, "janus id source inventory evidence plans", "opening releases supersedes closing")
    require(("supersedes" in b) == ("closing" in b))
    if "supersedes" in b:
        b32(b["supersedes"])
        for pin in array(b["closing"], True):
            b32(pin)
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


def dependencies(evidence, active, carried_keys):
    # Earlier evidence dependencies form a DAG. Compute the latest active
    # position reachable before crossing the first active node on each path.
    e = {ctx.hash: i for i, ctx in enumerate(evidence)}
    a = {ctx.hash: i for i, ctx in enumerate(active)}
    plans = {ctx.hash: ctx for ctx in evidence + active}
    used = {ctx.hash for ctx in evidence if ctx.total and key(ctx.p) in carried_keys}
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
        latest = dependencies(evidence, active, stock_map if "supersedes" in b else set())
        bounds = bindings([ctx.p for ctx in contexts])
        decisions(contexts, bounds)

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
        require(all("decision" in ctx.p for ctx in active), "E_COMMITTED")
        if "opening" in b:
            cutoff = position(b["opening"])
            for ctx in evidence:
                if ctx.hash in self.charged:
                    require(latest[ctx.hash] == -1 and position(ctx.p["decision"]) <= cutoff, "E_COMMITTED")
            for row in stocks:
                require(self.attributed[key(row)] <= int(row["committed"]), "E_COMMITTED")
            for ctx in active:
                require(position(ctx.p["decision"]) > cutoff, "E_COMMITTED")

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
        for k in ("id", "source", "inventory", "opening", "releases", "supersedes", "closing"):
            require(old.doc.get(k) == self.doc.get(k), "E_PREFIX")
        for k in ("evidence", "plans"):
            prefix = old.doc[k]
            require(self.doc[k][:len(prefix)] == prefix, "E_PREFIX")
        require(len(self.doc["plans"]) > len(old.doc["plans"]) and self.charged == old.charged, "E_PREFIX")
        return self.receipt

    def prefix(self, journal):
        rows = journal["claims"]
        second = int(self.doc["opening"]["at"])
        n = next((i for i, row in enumerate(rows) if int(row["at"]) > second), len(rows))
        return digest({**journal, "claims": rows[:n]})

    def carry(self, plan, path):
        keys = [c.hash for c in self.contexts if c.hash in self.charged and "claim" in c.p]
        require("closing" in self.doc and "opening" in self.doc and plan.hash in keys, "E_REF")
        journal = parse(read(path))
        receipt = claims(plan, journal)
        pins = self.doc["closing"]
        require(len(pins) == len(keys) and pins[keys.index(plan.hash)] == self.prefix(journal), "E_CLOSING")
        used = {(r["phase"], r["subject"]) for r in receipt["routes"]}
        for r in self.doc.get("releases", []):
            if r["planHash"] == plan.hash:
                require((r["phase"], r["recipient"]) not in used, "E_RELEASED")
        releases = {(r["phase"], r["recipient"]): int(r["amount"])
                    for r in self.doc.get("releases", []) if r["planHash"] == plan.hash}
        rows = []
        for row in receipt["unclaimed"]:
            n = releases.get((row["phase"], row["recipient"]), 0)
            remaining = str(int(row["amount"]) - n)
            rows.append(dict(row, released=str(n), remaining=remaining, blockedByRelease=remaining if n else "0"))
        return dict(janus=self.doc["janus"], bookHash=self.receipt["bookHash"], receipt=receipt, outstanding=rows)

    def replace(self, old, paths):
        prior = old.receipt["bookHash"]
        require(self.doc.get("supersedes") == prior and "opening" in self.doc, "E_REPLACE")
        at = position(self.doc["opening"])
        if "opening" in old.doc:
            require(position(old.doc["opening"]) < at, "E_REPLACE")
        stocks = self.doc["inventory"]
        previous = old.doc["inventory"]
        require(len(stocks) == len(previous), "E_REPLACE")
        reserves = True
        capacities = []
        for s, p in zip(stocks, previous):
            require(key(p) == key(s) and p["unit"] == s["unit"], "E_REPLACE")
            capacities.append({"chain": p["chain"], "unit": p["unit"],
                               "capacityBefore": p["capacity"], "capacityAfter": s["capacity"]})
            if int(p["committed"]) - old.attributed[key(p)] > int(s["committed"]) - self.attributed[key(s)]:
                reserves = False

        history = [ctx for i, ctx in enumerate(old.contexts)
                   if ctx.hash in old.charged or (i >= len(old.doc["evidence"]) and ctx.total)]
        attached = [ctx.hash for ctx in self.contexts if ctx.hash in self.charged]
        lineage = attached == [ctx.hash for ctx in history]
        closing = self.doc["closing"]
        owners = [ctx for ctx in history if "claim" in ctx.p]
        require(len(owners) == len(closing) == len(paths), "E_CLOSING")
        retained = []
        routes = set()
        for ctx, path, pin in zip(owners, paths, closing):
            try:
                journal = parse(read(path))
                receipt = claims(ctx, journal)
                if ctx.hash in old.charged:
                    retained.append(journal)
            except Reject:
                raise Reject("E_CLOSING") from None
            require(receipt["journalHash"] == pin, "E_CLOSING")
            for item in receipt["routes"]:
                require(int(item["at"]) <= at[0], "E_CLOSING")
                routes.add((ctx.hash, item["phase"], item["subject"]))

        if "closing" in old.doc:
            require("opening" in old.doc and old.doc["closing"] == [old.prefix(j) for j in retained],
                    "E_CLOSING")

        def revisions(book):
            return {(r["planHash"], r["phase"], r["recipient"]): r for r in book.doc.get("releases", [])}

        earlier, later = revisions(old), revisions(self)
        valid = lineage and reserves
        rows = []
        for ctx in history:
            for r in ctx.result["allocations"]:
                ref = ctx.hash, r["phase"], r["recipient"]
                left, right = earlier.get(ref, {}), later.get(ref, {})
                a, b = left.get("amount", "0"), right.get("amount", "0")
                carried = int(r["amount"]) - int(b)
                if ctx.hash not in self.charged:
                    state, carried = "missing", 0
                elif ref in routes and (left or right):
                    state = "routedConflict"
                elif int(a) > int(b) or (a == b and left != right):
                    state = "revisionConflict"
                elif int(a) < int(b) and left.get("evidence") == right["evidence"]:
                    state = "revisionConflict"
                else:
                    state = "released" if right else "carried"
                valid &= state in ("released", "carried")
                rows.append(dict(r, planHash=ctx.hash, before=a, after=b, carried=str(carried),
                                 routed=ref in routes, state=state,
                                 blockedByRelease=str(carried if "claim" in ctx.p and state == "released" else 0)))
        return dict(janus=VERSION, previousHash=prior, bookHash=self.receipt["bookHash"],
                    status="reconciled" if valid else "disagreement", awards=rows,
                    lineage=lineage, reserves=reserves, capacities=capacities)

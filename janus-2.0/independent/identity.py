"""Facts shared between standalone execution, ancestry checks and books."""
from collections import Counter, defaultdict

from shape import chronology
from wire import (MAX, asset_key, currency, digest, domain, position, records,
                  require, unique, valid_address)


def assert_fact(index, key, value, code="E_BINDING"):
    require(index.setdefault(key, value) == value, code)


def dates(t):
    return int(t["start"]), int(t["end"])


def compare_windows(windows, unique_owner=False):
    """Sweep openings, closings and changes. Changes to one owner are atomic."""
    events = defaultdict(Counter)
    for start, end, owner, row, calendar in windows:
        value = row["openingSubject" if calendar else "opening"]
        events[start, -1][owner, value] += 1
        for e in row["changes"]:
            new = e["subject" if calendar else "value"]
            if new != value:
                events[position(e)][owner, value] -= 1
                events[position(e)][owner, new] += 1
                value = new
        events[end, -1][owner, value] -= 1

    # Simultaneous equal observations count once. Unequal observations of
    # one wallet, even for zero elapsed seconds, never agree.
    active = defaultdict(Counter)
    owners = set()
    for key in sorted(events):
        changed = set()
        for (a, val), delta in events[key].items():
            active[a][val] += delta
            if not active[a][val]:
                del active[a][val]
            changed.add(a)
        for a in changed:
            require(len(active[a]) <= 1, "E_BINDING")
            if unique_owner:
                if "1" in active[a]:
                    owners.add(a)
                else:
                    owners.discard(a)
        require(len(owners) <= 1, "E_BINDING")


def bindings(plans):
    facts = {}
    for plan in plans:
        for table in plan["inputs"]:
            snap = table.get("state", table.get("snapshot", {}))
            if "blockTime" in snap:
                height = snap.get("number", snap.get("height"))
                assert_fact(facts, ("time", snap["chain"], height), int(snap["blockTime"]))
    bounds = defaultdict(int)
    windows = defaultdict(list)
    unique_tokens = set()

    def scale(chain, u):
        if "decimals" in u:
            assert_fact(facts, ("scale", asset_key(chain, u)), u["decimals"])

    for dest_index, p in enumerate(plans):
        dest = p["chain"]
        scale(dest, p["unit"])
        for t in p["inputs"]:
            k = t["kind"]
            if k == "bindings" or (k == "history" and "asset" in t):
                if k == "bindings":
                    key = ("calendar", dest, t["network"])
                else:
                    scale(t["network"], t["asset"])
                    key = ("asset", asset_key(t["network"], t["asset"]))
                    if t["asset"]["kind"] == "erc721":
                        unique_tokens.add(key)
                for r in t["rows"]:
                    windows[key].append((*dates(t), r["address"], r, k == "bindings"))
                continue
            view = t.get("state", t.get("snapshot"))
            if not view:
                continue
            src = view["chain"]
            if "kind" in view:
                v = ("declared", src, view["at"])
                if view["kind"] == "csv":
                    assert_fact(facts, ("csv", view["evidence"], k, src), t["rows"])
            else:
                v = ("block", src, view.get("number", view.get("height")))
                assert_fact(facts, v, view.get("hash", view.get("root")))
                minimum = facts.get(("time", src, v[2]), 0)
                bounds[dest_index] = max(bounds[dest_index], minimum)
                if "decision" in p:
                    require(int(p["decision"]["at"]) >= minimum, "E_BINDING")
                if "claim" in p:
                    require(int(p["claim"]["opens"]) >= minimum, "E_BINDING")
            for pair in t.get("mapping", []):
                assert_fact(facts, ("map", v, dest, pair["address"]), pair["recipient"])

            if k in ("coin6529", "balances"):
                c, u = currency(t)
                scale(c, u)
                for row in t["rows"]:
                    assert_fact(facts, (k, v, asset_key(c, u), row["address"]), row["value"])
            elif k == "holdings":
                a = t["asset"]
                for row in t["rows"]:
                    key = (a["kind"], v, a["contract"], row["tokenId"])
                    if a["kind"] == "erc721":
                        assert_fact(facts, key, row["address"])
                    else:
                        assert_fact(facts, (*key, row["address"]), row["quantity"])
            elif k == "nft6529":
                key = (k, v, t["workId"], t["classIndex"])
                for row in t["rows"]:
                    pooled = row["serial"] == "0"
                    assert_fact(facts, key, pooled)
                    if pooled:
                        assert_fact(facts, (*key, row["address"]), row["quantity"])
                    else:
                        assert_fact(facts, (*key, row["serial"]), row["address"])
            elif k == "metric6529":
                if "tdhDay" in t:
                    assert_fact(facts, ("day", v), t["tdhDay"])
                for row in t["rows"]:
                    key = (k, v, t["metric"], t.get("category"), row["address"])
                    assert_fact(facts, key, row["value"])
    for key, intervals in windows.items():
        compare_windows(intervals, key in unique_tokens)
    return [bounds[i] for i in range(len(plans))]


def roster(result):
    return set(result.get("decision", {}).get("entered", [
        a["recipient"] for a in result["allocations"]]))


def committed(record):
    return "entered" in record["result"].get("decision", {})


def check_record(t, dest):
    result = t["result"]
    error = "E_RECORD"
    require("bindings" in t or result["chain"] == dest, error)
    require(digest(result) == t["resultHash"], error)
    rows = result["allocations"]
    keys = [(r["phase"], r["recipient"]) for r in rows]
    require(keys == sorted(set(keys)), error)
    winners = {r["recipient"] for r in rows}
    if "decision" in result:
        d = result["decision"]
        require(position(t) == position(d), error)
        if "entered" in d:
            require(d["entered"] == sorted(set(d["entered"])) and winners <= set(d["entered"]), error)
    if "deliveries" in result:
        require([r["subject"] for r in result["deliveries"]] == sorted(winners), error)
    grants = result["grants"]
    require(sum(int(r["amount"]) for r in rows) == sum(int(g["awarded"]) for g in grants) <= MAX, error)
    require(all(int(g["awarded"]) + int(g["unused"]) <= MAX for g in grants), error)
    unique((g["id"] for g in grants + result.get("matches", [])), error)
    for m in result.get("matches", []):
        unique((r["recipient"] for r in m["rows"]), error)
        require(all(valid_address(r["recipient"], result["chain"]) for r in m["rows"]), error)


def decisions(contexts, bounds=None):
    facts, positions = {}, {}
    for ctx in contexts:
        for t in records(ctx.p):
            key = t["result"]["planHash"]
            assert_fact(facts, key, (t["resultHash"], position(t), roster(t["result"])), "E_RECORD")
            assert_fact(facts, (key, ctx.p["chain"]), ctx.attribution[t["id"]], "E_RECORD")
            positions[key] = position(t)
    if bounds is not None:
        for ctx, minimum in zip(contexts, bounds, strict=True):
            if ctx.hash in positions and "decision" not in ctx.p:
                require(positions[ctx.hash][0] >= minimum and chronology(ctx.p, positions[ctx.hash]), "E_RECORD")
    return positions


def entry_status(contexts):
    flags = [committed(t) for ctx in contexts for t in records(ctx.p)]
    if not flags:
        return "none"
    if all(flags):
        return "committed"
    return "partial" if any(flags) else "uncommitted"


def shared(contexts):
    points = defaultdict(set)
    for ctx in contexts:
        if "decision" in ctx.p:
            points[position(ctx.p["decision"])].add(ctx.hash)
    return [{"at": str(at), "index": str(index), "planHashes": sorted(values)}
            for (at, index), values in sorted(points.items()) if len(values) > 1]


def subject_at(row, through):
    a = row["openingSubject"]
    for e in row["changes"]:
        if position(e) > through:
            break
        a = e["subject"]
    return a


class Context:
    def __init__(self, p):
        self.p = p
        self.inputs = {t["id"]: t for t in p["inputs"]}
        self.hash = digest(p)
        self.attribution = {}
        self.calendars = {}
        self.maps = {t["id"]: {r["address"]: r["recipient"] for r in t.get("mapping", [])}
                     for t in p["inputs"]}
        self.group = self.group_table(p.get("groups"))
        self.successor = self.group_table(p.get("successor"))
        self.current = set()

    def group_table(self, name):
        return {row["address"]: row["representative"] for row in self.inputs.get(name, {}).get("rows", [])}

    def recipient(self, name, a):
        mapped = self.maps[name].get(a, a)
        return self.group.get(mapped, mapped)

    def timeline(self):
        cals = [t for t in self.p["inputs"] if t["kind"] == "bindings"]
        unique((c["network"] for c in cals), "E_TIMELINE")
        for t in cals:
            self.calendars[t["id"]] = {r["address"]: r for r in t["rows"]}
        for t in self.p["inputs"]:
            if "bindings" not in t:
                if t["kind"] == "history" and "network" in t:
                    require(t["network"] == self.p["chain"], "E_TIMELINE")
                if t["kind"] == "record":
                    lookup = self.group_table(t.get("historicalGroups"))
                    self.attribution[t["id"]] = {a: lookup.get(a, a) for a in roster(t["result"])}
                continue
            cal = self.inputs[t["bindings"]]
            rows = self.calendars[cal["id"]]
            start, end = dates(cal)
            if t["kind"] == "record":
                require(domain(cal["network"]) == "evm" and cal["network"] == t["result"]["chain"]
                        and start <= int(t["at"]) < end, "E_TIMELINE")
                resolved = {}
                for a in roster(t["result"]):
                    require(a in rows, "E_TIMELINE")
                    sub = subject_at(rows[a], position(t))
                    require(sub != "unbound", "E_TIMELINE")
                    resolved[a] = sub
                self.attribution[t["id"]] = resolved
            else:
                lo, hi = dates(t)
                require(start <= lo and hi <= end and all(r["address"] in rows for r in t["rows"])
                        and t.get("network", cal["network"]) == cal["network"], "E_TIMELINE")

    def static(self):
        self.timeline()
        bindings([self.p])
        used_records = {t.get("bindings") for t in records(self.p)}
        used_history = {t.get("bindings") for t in self.p["inputs"] if t["kind"] == "history"}
        for t in self.p["inputs"]:
            if t["kind"] == "groups":
                groups = self.group_table(t["id"])
                require(groups.keys().isdisjoint(groups.values()), "E_GROUP")
            if t["kind"] == "metric6529":
                unique((self.recipient(t["id"], r["address"]) for r in t["rows"]), "E_GROUP")
            if t["kind"] == "bindings" and t["id"] not in used_records - used_history:
                for r in t["rows"]:
                    require(r["openingSubject"] not in self.group and
                            all(e["subject"] not in self.group for e in r["changes"]), "E_GROUP")
        for t in records(self.p):
            check_record(t, self.p["chain"])
        decisions([self])
        for s in self.p["steps"]:
            if s["op"] == "participation":
                rounds = [self.inputs[name] for name in s["records"]]
                unique((t["result"]["planHash"] for t in rounds), "E_RECORD")
                order = list(map(position, rounds))
                require(order == sorted(set(order)), "E_RECORD")
                require(s["metric"] == "wins" or all(map(committed, rounds)), "E_RECORD")
        for s in self.p["steps"]:
            if s["op"] == "portfolio":
                unique((asset_key(*currency(self.inputs[name])) for name in s["sources"]), "E_PORTFOLIO")


def time_values(ctx, t, metric, threshold):
    """Accumulate subject deltas before measuring any intermediate balance."""
    start, end = dates(t)
    initial = Counter()
    deltas = defaultdict(Counter)
    for r in t["rows"]:
        a = r["address"]
        events = {position(e): {"value": int(e["value"])} for e in r["changes"]}
        if "bindings" in t:
            cal = ctx.calendars[t["bindings"]][a]
            subject = subject_at(cal, (start, -1))
            for e in cal["changes"]:
                if start <= int(e["at"]) < end:
                    events.setdefault(position(e), {})["subject"] = e["subject"]
        else:
            subject = ctx.group.get(a, a)
        balance = int(r["opening"])
        initial[subject] += balance
        for key in sorted(events):
            deltas[subject][key] -= balance
            subject = events[key].get("subject", subject)
            balance = events[key].get("value", balance)
            deltas[subject][key] += balance
    values = {}
    for a in sorted((initial.keys() | deltas.keys()) - {"unbound"}):
        bal = minimum = maximum = initial[a]
        last = start
        area = duration = streak = 0
        for key in sorted(deltas[a]) + [(end, -1)]:
            elapsed = key[0] - last
            area += bal * elapsed
            if bal >= threshold:
                duration += elapsed
                streak += elapsed
            else:
                streak = 0
            bal += deltas[a][key]
            minimum, maximum = min(bal, minimum), max(bal, maximum)
            last = key[0]
        require(maximum <= MAX, "E_OVERFLOW")
        values[a] = {"min": minimum, "max": maximum, "duration": duration,
                     "continuous": streak, "average": area // (end - start)}[metric]
    return values

"""Pure offline allocation engine for Janus 2.0 WD20."""
from collections import Counter, defaultdict, deque
from hashlib import sha256
from math import isqrt, prod

from identity import Context, time_values
from shape import validate
from wire import MAX, VERSION, currency, digest, raw, require


def hash_int(message):
    return int.from_bytes(sha256(message.encode("ascii")).digest(), "big")


def draw(s, weights, count):
    # A Fenwick tree selects from the cumulative weights and removes one
    # full interval without changing the order of subsequent intervals.
    names = sorted(weights)
    n = len(names)
    tree = [0] * (n + 1)

    def add(i, delta):
        while i <= n:
            tree[i] += delta
            i += i & -i

    for i, a in enumerate(names, 1):
        add(i, weights[a])
    total = sum(weights.values())
    winners = []
    attempt = 0
    while len(winners) < count:
        x = hash_int(f"janus:2:draw:{s['seed']}:{s['id']}:{attempt}")
        attempt += 1
        if x >= (1 << 256) // total * total:
            continue
        ticket = x % total
        i = 0
        for bit in reversed(range(n.bit_length())):
            j = i + (1 << bit)
            if j <= n and tree[j] <= ticket:
                i = j
                ticket -= tree[j]
        a = names[i]
        winners.append(a)
        add(i + 1, -weights[a])
        total -= weights[a]
    return winners


def match(s, seq):
    owners = {}
    seats, assigned = [], []
    for group in s["groups"]:
        name = group["input"]
        for _ in range(min(int(group["seats"]), len(seq[name]))):
            new = len(seats)
            seats.append(name)
            q = deque([new])
            pred = {new: None}
            found = False
            while q and not found:
                seat = q.popleft()
                for a in seq[seats[seat]]:
                    if a not in owners:
                        found = True
                        break
                    prior = owners[a]
                    if prior not in pred:
                        pred[prior] = (seat, a)
                        q.append(prior)
            if not found:
                seats.pop()
                break
            assigned.append(None)
            while True:
                owners[a] = seat
                assigned[seat] = a
                if seat == new:
                    break
                seat, a = pred[seat]
    return assigned, [{"group": g, "recipient": a} for g, a in zip(seats, assigned)]


def score(fn, args):
    x = args[0]
    if fn == "sub":
        return x - args[1]
    if fn == "div":
        require(args[1] > 0, "E_DOMAIN")
        return x // args[1]
    if fn == "sqrt":
        require(x >= 0, "E_DOMAIN")
        return isqrt(x)
    if fn == "clamp":
        require(args[1] <= args[2], "E_DOMAIN")
        return max(args[1], min(x, args[2]))
    if fn == "percentile":
        return x
    return {"add": sum, "mul": prod, "min": min, "max": max}[fn](args)


def percentiles(values):
    n = len(values)
    lower = 0
    ranks = {}
    for v, ties in sorted(Counter(values.values()).items()):
        ranks[v] = 10000 if n == 1 else 5000 * (2*lower + ties - 1) // (n-1)
        lower += ties
    return {a: ranks[v] for a, v in values.items()}


def rounds(demand, cap):
    lo, hi = 0, max(demand.values(), default=0)
    while lo < hi:
        mid = (lo + hi + 1) // 2
        if sum(min(v, mid) for v in demand.values()) <= cap:
            lo = mid
        else:
            hi = mid - 1
    awards = {a: min(v, lo) for a, v in demand.items()}
    extra = cap - sum(awards.values())
    for a, v in demand.items():
        if extra and v > lo:
            awards[a] += 1
            extra -= 1
    return awards


def split(weights, cap, room):
    awards = {}
    total = sum(weights.values())
    if room is not None:
        while weights:
            capped = [a for a, w in weights.items() if cap*w >= room[a]*total]
            if not capped:
                break
            for a in capped:
                awards[a] = room[a]
                cap -= room[a]
                total -= weights.pop(a)
    if weights:
        residual = cap
        residues = []
        for a, w in weights.items():
            awards[a], r = divmod(cap*w, total)
            residual -= awards[a]
            residues.append((-r, a))
        for _, a in sorted(residues)[:residual]:
            awards[a] += 1
    return awards


def plan_warnings(contexts):
    rows = []
    for ctx in sorted(contexts, key=lambda c: c.hash):
        warnings = ctx.warnings()
        if warnings:
            rows.append(dict(planHash=ctx.hash, **warnings))
    return rows


class Inputs(Context):
    def __init__(self, p):
        validate(p)
        super().__init__(p)
        self.static()
        self.seq = {}
        self.num = {}
        self.holdings = {}
        self.entrants = {}
        for name, t in self.inputs.items():
            self.load(name, t)

    def numbers(self, name, values, ordered=False):
        require(all(abs(v) <= MAX for v in values.values()), "E_OVERFLOW")
        self.seq[name] = list(values) if ordered else sorted(values)
        self.num[name] = dict(values)

    def load(self, name, t):
        kind = t["kind"]
        if kind in ("groups", "history", "bindings"):
            return
        if kind == "record":
            final = {a: self.successor.get(sub, sub) for a, sub in self.attribution[name].items()}
            self.entrants[name] = set(final.values())
            sums = Counter()
            for r in t["result"]["allocations"]:
                sums[final[r["recipient"]]] += int(r["amount"])
            self.numbers(name, sums)
            return

        minimum = int(t.get("walletMin", "0"))
        amounts = Counter()
        held = defaultdict(Counter)
        members = {}
        for row in t["rows"]:
            if kind in ("balances", "coin6529") and int(row["value"]) < minimum:
                continue
            a = self.recipient(name, raw(row))
            self.current.add(a)
            if kind in ("holdings", "nft6529"):
                held[a][row.get("tokenId", row.get("serial"))] += int(row["quantity"])
            elif kind in ("set", "list"):
                members[a] = None
            else:
                amounts[a] += int(row["value"])
        if kind in ("set", "list"):
            self.seq[name] = list(members) if kind == "list" else sorted(members)
        elif kind in ("holdings", "nft6529"):
            self.holdings[name] = held
        else:
            self.numbers(name, amounts)


class Allocation(Inputs):
    def __init__(self, p):
        super().__init__(p)
        self.grants = []
        self.matches = []
        self.total = 0
        self.totals = Counter()
        self.allocations = Counter()
        self.budget = int(p.get("budget", MAX))
        self.ceiling = int(p["perRecipient"]) if "perRecipient" in p else None
        for s in p["steps"]:
            self.evaluate(s)
        self.result = self.finish()
        self.result_hash = digest(self.result)

    def matches_record(self, record):
        return (record["result"] == self.result
                and ("expectedUnit" not in record or record["expectedUnit"] == self.p["unit"]))

    def warnings(self):
        warnings = {}
        if self.total and "decision" not in self.p:
            warnings["undated"] = True
        ids = [t["id"] for t in self.p["inputs"] if t["kind"] == "record" and "expectedUnit" not in t]
        if ids:
            warnings["uncheckedUnits"] = sorted(ids)
        entered = self.result.get("decision", {}).get("entered")
        if entered and set(entered) == self.totals.keys():
            warnings["winnersOnly"] = True
        current = self.current.intersection(self.successor)
        if current:
            warnings["successorSources"] = sorted(current)
        unmerged = {a for entrants in self.entrants.values() for a in entrants if a in self.group}
        if unmerged:
            warnings["unmergedSubjects"] = sorted(unmerged)
        return warnings

    def covered(self, candidates, refs):
        for ref in refs:
            values = self.num[ref]
            require(all(a in values for a in candidates), "E_MISSING")

    def weights(self, s, candidates):
        if "weights" in s:
            ref = s["weights"]
            self.covered(candidates, [ref])
            result = {a: self.num[ref][a] for a in candidates}
        else:
            result = {a: 1 for a in candidates}
        require(all(v > 0 for v in result.values()), "E_WEIGHT")
        require(sum(result.values()) <= MAX, "E_OVERFLOW")
        return result

    def award(self, s, candidates):
        cap = int(s["cap"])
        room = None if self.ceiling is None else {a: self.ceiling-self.totals[a] for a in candidates}
        if s["op"] == "split":
            awards = split(self.weights(s, candidates), cap, room)
        else:
            if "amount" in s:
                awards = dict.fromkeys(candidates, int(s["amount"]))
            else:
                ref = s["quantities"]
                self.covered(candidates, [ref])
                awards = {a: self.num[ref][a] for a in candidates}
                require(all(v >= 0 for v in awards.values()), "E_DOMAIN")
            if s.get("rounds"):
                if room is not None:
                    awards = {a: min(v, room[a]) for a, v in awards.items()}
                awards = rounds(awards, min(cap, self.budget - self.total))
        spent = sum(awards.values())
        self.total += spent
        require(self.total <= MAX, "E_OVERFLOW")
        require(spent <= cap, "E_CAP")
        require(self.total <= self.budget, "E_BUDGET")
        if room is not None:
            require(all(v <= room[a] for a, v in awards.items()), "E_LIMIT")
        winners = [a for a in candidates if awards[a]]
        for a in winners:
            self.totals[a] += awards[a]
            self.allocations[s["phase"], a] += awards[a]
        self.grants.append({"id": s["id"], "awarded": str(spent), "unused": str(cap - spent)})
        return winners

    def measure(self, s):
        wanted = set(s.get("tokenIds", []))
        values = {}
        for a, holdings in self.holdings[s["from"]].items():
            tokens = wanted.intersection(holdings) if wanted else holdings.keys()
            if not tokens or ((s["metric"] == "sets" or s.get("requireAll")) and len(tokens) < len(wanted)):
                continue
            copies = (holdings[k] for k in tokens)
            if s["metric"] == "distinct":
                values[a] = len(tokens)
            elif s["metric"] == "sets":
                values[a] = min(copies)
            else:
                values[a] = sum(copies)
        return values

    def evaluate(self, s):
        op, name = s["op"], s["id"]
        candidates = self.seq.get(s.get("from"), [])
        sources = s.get("sources", [])
        metric = s.get("metric")
        if op == "measure":
            return self.numbers(name, self.measure(s))
        if op == "time":
            vals = time_values(self, self.inputs[s["history"]], metric, int(s.get("threshold", 1)))
            self.current.update(vals)
            return self.numbers(name, vals)
        if op == "breadth":
            return self.numbers(name, Counter(a for k in sources for a in self.seq[k]))
        if op == "portfolio":
            scales = {k: int(currency(self.inputs[k])[1]["decimals"]) for k in sources}
            maximum = max(scales.values())
            vals = Counter()
            for k in sources:
                factor = 10 ** (maximum - scales[k])
                for a, v in self.num[k].items():
                    vals[a] += v * factor
            return self.numbers(name, vals)
        if op == "participation":
            vals = dict.fromkeys(candidates, 0)
            for k in s["records"]:
                for a in self.entrants[k]:
                    if a not in vals:
                        continue
                    won = a in self.num[k]
                    if metric == "losses":
                        vals[a] = 0 if won else vals[a] + 1
                    elif metric == "entries" or won:
                        vals[a] += 1
            return self.numbers(name, vals, True)
        if op == "account":
            vals = {}
            for a in candidates:
                if metric == "remaining":
                    vals[a] = self.budget - self.total
                elif metric == "room":
                    vals[a] = self.ceiling - self.totals[a]
                else:
                    vals[a] = self.totals[a]
            return self.numbers(name, vals, True)
        if op == "calc":
            self.covered(candidates, (arg["input"] for arg in s["args"]
                                      if "input" in arg and "missing" not in arg))
            vals = {}
            for a in candidates:
                args = [int(arg["constant"]) if "constant" in arg else self.num[arg["input"]].get(a, 0)
                        for arg in s["args"]]
                vals[a] = score(s["fn"], args)
            if s["fn"] == "percentile":
                vals = percentiles(vals)
            return self.numbers(name, vals, True)
        if op == "union":
            result = list(dict.fromkeys(a for k in sources for a in self.seq[k]))
        elif op == "intersect":
            first = self.seq[sources[0]]
            keep = set(first)
            for ref in sources[1:]:
                keep.intersection_update(self.seq[ref])
            result = [a for a in first if a in keep]
        elif op == "exclude":
            remove = {a for k in s["remove"] for a in self.seq[k]}
            result = [a for a in candidates if a not in remove]
        elif op == "filter":
            self.covered(candidates, [s["input"]])
            table = self.num[s["input"]]
            lo, hi = int(s["min"]), int(s.get("max", MAX))
            result = [a for a in candidates if lo <= table[a] <= hi]
        elif op == "rank":
            self.covered(candidates, (b["input"] for b in s["by"]))
            criteria = [(self.num[b["input"]], 1 if b["direction"] == "asc" else -1) for b in s["by"]]

            def key(a):
                tie = hash_int(f"janus:2:tie:{s['tieSeed']}:{name}:{a}") if "tieSeed" in s else 0
                return ([values[a] * sign for values, sign in criteria], tie, a)

            result = sorted(candidates, key=key)
        elif op in ("take", "draw"):
            n = len(candidates)
            if "bps" in s:
                count = n * int(s["bps"]) // 10000
            else:
                count = min(n, int(s.get("count", self.budget - self.total)))
            result = candidates[:count] if op == "take" else draw(s, self.weights(s, candidates), count)
        elif op == "match":
            result, rows = match(s, self.seq)
            self.matches.append({"id": name, "rows": rows})
        else:
            result = self.award(s, candidates)
        self.seq[name] = result

    def finish(self):
        result = {"janus": VERSION, "chain": self.p["chain"], "planHash": self.hash,
                  "allocations": [{"phase": phase, "recipient": a, "amount": str(v)}
                                  for (phase, a), v in sorted(self.allocations.items())],
                  "grants": self.grants}
        if self.matches:
            result["matches"] = self.matches
        if "delivery" in self.p:
            routes = {r["subject"]: r for r in self.p["delivery"]}
            require(self.totals.keys() <= routes.keys(), "E_DELIVERY")
            result["deliveries"] = [routes[a] for a in sorted(self.totals)]
        if "decision" in self.p:
            d = self.p["decision"]
            out = {"at": d["at"], "index": d["index"]}
            if "population" in d:
                out["entered"] = sorted(self.seq[d["population"]])
                require(self.totals.keys() <= set(out["entered"]), "E_RECORD")
            result["decision"] = out
        return result

"""Pure WD42 policy algorithms over validated records, with exact arithmetic."""
from collections import Counter, defaultdict, deque
from fractions import Fraction
from hashlib import sha256
from heapq import heappush, heappop
import json

VERSION = "2.0-wd42"


class Failure(Exception):
    pass


def history(plan):
    entries = defaultdict(dict)
    for row in plan["history"]:
        key = row["person"], row["resource"]
        entries[key][int(row["round"])] = int(row["received"]), int(row["used"])
    stats = Counter()
    current = int(plan["round"])
    for (person, resource), past in entries.items():
        last = max((t for t, (n, _) in past.items() if n), default=0)
        misses = [t for t in past if t > last]
        streak = 0
        while past.get(current - 1 - streak) == (0, 0):
            streak += 1
        for name, value in {
            "least": sum(n for n, _ in past.values()),
            "rotation": last,
            "credit": sum(n - used for n, used in past.values()),
            "waiting": current - min(misses) if misses else 0,
            "losses": len(misses),
            "streak": streak,
        }.items():
            stats[person, resource, name] = value
    return stats


def priority(state, resource, order, person):
    value = state.stats[person, resource, order]
    return value if order in ("least", "rotation") else -value


def amounts(row):
    return {item["resource"]: int(item["amount"]) for item in row["items"]}


def ranked(step, state):
    order, resource = step["order"], step["resource"]

    def key(row):
        if order == "score":
            return -int(row["score"])
        if order == "ratio":
            return -Fraction(int(row["score"]), amounts(row)[resource])
        return priority(state, resource, order, row["person"])

    return sorted(step["rows"], key=key)


def hamilton(left, weights, upper, awards):
    # Saturate in order of headroom / weight. Each removal can only raise
    # the residual share per unit weight. Final ties use the original rank.
    need = [high - low for high, low in zip(upper, awards)]
    active = sorted(range(len(need)), key=lambda i: Fraction(need[i], weights[i]))
    denominator = sum(weights)
    for pos, i in enumerate(active):
        if need[i] * denominator <= left * weights[i]:
            awards[i] += need[i]
            left -= need[i]
            denominator -= weights[i]
        else:
            residuals = []
            extra = left
            for j in active[pos:]:
                whole, numerator = divmod(left * weights[j], denominator)
                awards[j] += whole
                extra -= whole
                residuals.append((-numerator, j))
            for _, j in sorted(residuals)[:extra]:
                awards[j] += 1
            break


def divisor(left, weights, upper, awards, factor):
    queue = []

    def offer(i):
        if awards[i] < upper[i]:
            heappush(queue, (-Fraction(weights[i], factor * awards[i] + 1), i))

    for i in range(len(weights)):
        offer(i)
    while queue and left:
        _, i = heappop(queue)
        awards[i] += 1
        left -= 1
        offer(i)


def share(step, state):
    resource = step["resource"]
    rows = ranked(step, state)
    awards, upper, weights = [], [], []
    for row in rows:
        person = row["person"]
        low = int(row["min"])
        if "guarantee" in step and state.stats[person, resource, "streak"] >= int(step["guarantee"]):
            low = max(low, 1)
        credit = state.stats[person, resource, "credit"] if step["carry"] == "unused" else 0
        high = min(state.room(person, resource), int(row["max"]) + credit)
        if low > high:
            raise Failure("E_INFEASIBLE")
        awards.append(low)
        upper.append(high)
        weights.append(int(row["weight"]))
    left = min(state.stock[resource], int(step["cap"])) - sum(awards)
    if left < 0:
        raise Failure("E_INFEASIBLE")
    if step["method"] == "hamilton":
        hamilton(left, weights, upper, awards)
    else:
        divisor(left, weights, upper, awards, 1 if step["method"] == "dhondt" else 2)
    for i, row in enumerate(rows):
        n = awards[i]
        reason = ("ceiling" if not upper[i] else "unfunded" if not n
                  else "filled" if n == upper[i] else "partial")
        state.decide(row["person"], i + 1, reason, {resource: n} if n else {})


def greedy(step, state, rows):
    primary = step["resource"]
    space = {(q["group"], q["measure"]): int(q["max"]) for q in step["quotas"]}
    for i, row in enumerate(rows, 1):
        p = row["person"]
        request = amounts(row)
        desired = request[primary]
        groups = state.groups[p]
        room = {r: min(state.room(p, r), state.stock[r]) for r in request}
        allowed = min(desired, room[primary])
        for group in groups:
            if not space.get((group, "people"), 1):
                allowed = 0
            allowed = min(allowed, space.get((group, "units"), allowed))
        if allowed < int(row["min"]) or any(room[r] < n for r, n in request.items() if r != primary):
            state.decide(p, i, "capacity", {})
            continue
        request[primary] = allowed
        for group in groups:
            for unit, debit in (("people", 1), ("units", allowed)):
                key = group, unit
                if key in space:
                    space[key] -= debit
        state.decide(p, i, "full" if desired == allowed else "partial", request)


def portfolio(step, state, rows):
    # Each resource and each quota supplies a dimension. Never mutate the
    # ledger during search. Earlier rows occupy the high bits of the tie key.
    primary = step["resource"]
    costs = [amounts(row) for row in rows]
    limits = {r: (0, value) for r, value in state.stock.items()}
    for q in step["quotas"]:
        limits[q["group"], q["measure"]] = int(q["min"]), int(q["max"])
    changes = []
    scores = []
    for row, bundle in zip(rows, costs):
        p = row["person"]
        debit = dict(bundle)
        for g in state.groups[p]:
            for measure, value in (("people", 1), ("units", bundle[primary])):
                if (g, measure) in limits:
                    debit[g, measure] = value
        changes.append(debit if all(state.room(p, r) >= n for r, n in bundle.items()) else None)
        scores.append({"priority": 0, "score": int(row["score"]), "count": 1}[step["mode"]])

    best = None
    used = Counter()
    required = [(k, lo) for k, (lo, _) in limits.items() if lo]

    def visit(i, value, bits):
        nonlocal best
        if i == len(rows):
            if all(used[k] >= low for k, low in required):
                best = max(best or (-1, 0), (value, bits))
            return
        delta = changes[i]
        if delta and all(used[k] + amount <= limits[k][1] for k, amount in delta.items()):
            used.update(delta)
            visit(i + 1, value + scores[i], 2 * bits + 1)
            used.subtract(delta)
        visit(i + 1, value, 2 * bits)

    visit(0, 0, 0)
    if best is None:
        raise Failure("E_INFEASIBLE")
    for i, row in enumerate(rows):
        selected = best[1] & (1 << (len(rows) - 1 - i))
        state.decide(row["person"], i + 1, "full" if selected else "excluded",
                     costs[i] if selected else {})


def fund(step, state):
    rows = ranked(step, state)
    if step["mode"] == "greedy":
        greedy(step, state, rows)
    else:
        portfolio(step, state, rows)


def match(step, state):
    # Strict priorities. The worst held applicant is at the top of each heap.
    priority_at = {place["resource"]: {p: i for i, p in enumerate(place["priority"])}
                   for place in step["places"]}
    holds = defaultdict(list)
    choices = {row["person"]: iter(row["choices"]) for row in step["rows"]}
    queue = deque(choices)
    while queue:
        p = queue.popleft()
        for r in choices[p]:
            if p not in priority_at[r] or not state.room(p, r):
                continue
            if step["mode"] == "serial" and len(holds[r]) == state.stock[r]:
                continue
            heappush(holds[r], (-priority_at[r][p], p))
            if len(holds[r]) > state.stock[r]:
                queue.append(heappop(holds[r])[1])
            break
    seats = {p: r for r, pairs in holds.items() for _, p in pairs}
    for i, p in enumerate(choices, 1):
        if p in seats:
            state.decide(p, i, "assigned", {seats[p]: 1})
        else:
            state.decide(p, i, "unmatched", {})


def waiting_list(step, state):
    resource = step["resource"]
    start, until, ttl = (int(step[k]) for k in ("start", "until", "ttl"))
    timeline = {start, until}
    events = defaultdict(list)
    for event in step["events"]:
        time = int(event["at"])
        timeline.add(time)
        events[time].append(event)
    lists = {}
    active = set()
    for pool in step["pools"]:
        def ordered(key):
            return sorted(pool[key], key=lambda p: priority(state, resource, pool["order"], p))

        first = ordered("first")
        release = int(pool["release"])
        if release <= until:
            timeline.add(release)
        combined = list(dict.fromkeys(first + ordered("fallback")))
        lists[pool["id"]] = (first, combined, release)
        active.update(combined if release <= until else first)

    deadlines = []
    origin, status, rank = {}, {}, {}
    held, cursor = Counter(), Counter()
    transitions = {
        ("pending", "qualify"): "ready",
        ("pending", "decline"): "declined",
        ("ready", "decline"): "declined",
        ("ready", "accept"): "accepted",
        ("accepted", "withdraw"): "withdrawn",
    }

    def change(p, new, time):
        pool = origin[p]
        status[p] = new
        if new in ("expired", "withdrawn", "declined"):
            held[pool] -= 1
        state.log.append(dict(at=str(time), pool=pool, person=p, state=new))

    def fill(time):
        if not state.limits[resource]:
            return
        for pool in step["pools"]:
            name = pool["id"]
            first, combined, release = lists[name]
            names = combined if time >= release else first
            while held[name] < int(pool["seats"]) and cursor[name] < len(names):
                p = names[cursor[name]]
                cursor[name] += 1
                if p in status:
                    continue
                origin[p] = name
                rank[p] = cursor[name]
                held[name] += 1
                change(p, "pending" if pool["conditional"] == "yes" else "ready", time)
                heappush(deadlines, (time + ttl, len(state.log), p))

    # The heap's second field retains offer order at a shared deadline.
    for time in sorted(timeline):
        while deadlines and deadlines[0][0] <= time:
            when = deadlines[0][0]
            while deadlines and deadlines[0][0] == when:
                _, _, p = heappop(deadlines)
                if status[p] in ("pending", "ready"):
                    change(p, "expired", when)
            if when < time:
                fill(when)
        fill(time)
        for event in events[time]:
            p = event["person"]
            new = transitions.get((status.get(p), event["action"]))
            if not new:
                raise Failure("E_EVENT")
            change(p, new, time)
            fill(time)

    for p in state.groups:
        result = status.get(p, "waiting" if p in active else "inactive")
        state.decide(p, rank.get(p, 0), result, {resource: 1} if result == "accepted" else {})
        if result in ("pending", "ready"):
            state.held[resource] += 1


class Ledger:
    def __init__(self, plan, groups):
        self.groups = groups
        self.stats = history(plan)
        self.stock = {r["id"]: int(r["capacity"]) for r in plan["resources"]}
        self.limits = {r["id"]: int(r["limit"]) for r in plan["resources"]}
        self.used = Counter()
        self.held = Counter()
        self.log = []
        self.rows = {}

    def room(self, person, resource):
        return self.limits[resource] - self.used[person, resource]

    def decide(self, person, position, reason, items):
        awards = []
        for resource in self.stock:
            if resource in items:
                amount = items[resource]
                if not 0 < amount <= min(self.stock[resource], self.room(person, resource)):
                    raise AssertionError("Invalid policy debit")
                self.stock[resource] -= amount
                self.used[person, resource] += amount
                awards.append(dict(resource=resource, amount=str(amount)))
        self.rows[person] = dict(person=person, rank=str(position), reason=reason, awards=awards)


def execute(plan, groups):
    state = Ledger(plan, groups)
    decisions = []
    operations = dict(share=share, fund=fund, match=match, queue=waiting_list)
    for step in plan["steps"]:
        state.rows.clear()
        operations[step["op"]](step, state)
        decisions.extend(dict(step=step["id"], **state.rows[p]) for p in groups if p in state.rows)
    balances = []
    for row in plan["resources"]:
        resource = row["id"]
        remaining = state.stock[resource]
        reserved = state.held[resource]
        if reserved > remaining:
            raise AssertionError("Unfunded offer")
        balances.append(dict(resource=resource, awarded=str(int(row["capacity"]) - remaining),
                             held=str(reserved), unused=str(remaining - reserved)))
    canonical = json.dumps(plan, sort_keys=True, separators=(",", ":")).encode("ascii")
    return dict(janus=VERSION, planHash=sha256(canonical).hexdigest(),
                decisions=decisions, balances=balances, log=state.log)


def explain(plan, receipt, person):
    steps = defaultdict(list)
    for row in receipt["decisions"]:
        steps[row["step"]].append(row)
    mine = [row for row in receipt["decisions"] if row["person"] == person]
    queue = plan["steps"][0]["op"] == "queue"
    context = []
    for row in mine:
        rows = steps[row["step"]]
        ahead = 0 if queue else sum(0 < int(x["rank"]) < int(row["rank"]) for x in rows)
        context.append(dict(step=row["step"], applicants=str(len(rows)),
                            selected=str(sum(bool(x["awards"]) for x in rows)), ahead=str(ahead)))
    return dict(planHash=receipt["planHash"], person=person, decisions=mine, context=context,
                log=[e for e in receipt["log"] if e["person"] == person])


def compare(p, first, q, second):
    def scope(plan):
        return (plan["id"], plan["round"],
                {r["id"]: (r["kind"], r["precision"]) for r in plan["resources"]})

    def totals(report):
        out = Counter()
        for row in report["decisions"]:
            for award in row["awards"]:
                out[row["person"], award["resource"]] += int(award["amount"])
        return out

    if scope(p) != scope(q):
        raise Failure("E_SCOPE")
    a, b = totals(first), totals(second)
    changes = [dict(person=x, resource=y, before=str(a[x, y]), after=str(b[x, y]))
               for x, y in sorted(a.keys() | b.keys()) if a[x, y] != b[x, y]]
    return dict(beforeHash=first["planHash"], afterHash=second["planHash"], changes=changes)


def extension(p, q, receipt):
    old, new = p["steps"][0], q["steps"][0]
    if old["op"] == new["op"] == "queue":
        cutoff = int(old["until"])
        length = len(old["events"])
        fixed = dict(new, events=old["events"], until=old["until"])
        if (p == dict(q, steps=[fixed]) and int(new["until"]) > cutoff
                and new["events"][:length] == old["events"]
                and all(int(e["at"]) > cutoff for e in new["events"][length:])):
            return receipt
    raise Failure("E_PREFIX")

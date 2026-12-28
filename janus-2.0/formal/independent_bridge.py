"""Build Lean inputs with the second WD23 reader, without executing any steps."""
from collections import Counter, defaultdict
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "independent"))
try:
    from engine import Inputs, hash_int
    from identity import dates, roster, subject_at
    from wire import Reject, currency, parse, position
finally:
    sys.path.pop(0)


def project_history(ctx, table):
    """Recount balances from the wallet states after each atomic event.

    This deliberately favors a direct snapshot calculation on small test plans
    over maintaining running subject totals by deltas.
    """
    if "bindings" not in table:
        return [dict(row, a=ctx.group.get(row["address"], row["address"]))
                for row in table["rows"]]

    start, end = dates(table)
    calendar = ctx.calendars[table["bindings"]]
    owners, balances = {}, {}
    events = defaultdict(dict)
    for row in table["rows"]:
        wallet = row["address"]
        owners[wallet] = subject_at(calendar[wallet], (start, -1))
        balances[wallet] = int(row["opening"])
        for change in row["changes"]:
            events[position(change)].setdefault(wallet, {})["balance"] = int(change["value"])
        for change in calendar[wallet]["changes"]:
            if start <= int(change["at"]) < end:
                events[position(change)].setdefault(wallet, {})["owner"] = change["subject"]

    def totals():
        by_subject = Counter()
        for key, value in balances.items():
            if owners[key] != "unbound":
                by_subject[owners[key]] += value
        return by_subject

    series = {a: dict(a=a, opening=str(n), changes=[]) for a, n in totals().items()}
    for (at, index), updates in sorted(events.items()):
        touched = {owners[w] for w in updates}
        for wallet, update in updates.items():
            owners[wallet] = update.get("owner", owners[wallet])
            balances[wallet] = update.get("balance", balances[wallet])
            touched.add(owners[wallet])
        after = totals()
        for a in touched - {"unbound"}:
            row = series.setdefault(a, dict(a=a, opening="0", changes=[]))
            row["changes"].append(dict(at=str(at), index=str(index), value=str(after[a])))
    return [series[a] for a in sorted(series)]


def observation(ctx, name, t):
    kind = t["kind"]
    if kind == "record":
        result = t["result"]
        row = dict(id=name, awards=result["allocations"], entrants=sorted(roster(result)),
                   past=ctx.group_table(t.get("historicalGroups")), successor=ctx.successor)
        if "bindings" in t:
            row["bindings"] = t["bindings"]
            row["calendar"] = ctx.attribution[name]
            row["changesByWallet"] = ctx.calendars[t["bindings"]]
            row["position"] = dict(at=t["at"], index=t["index"])
        return row
    if kind == "history":
        return dict(id=name, start=t["start"], end=t["end"], pool=project_history(ctx, t))
    if kind in ("holdings", "nft6529"):
        # Lean counts copies itself. Preserve individual rows even when the
        # independent engine groups several wallets holding the same token.
        token = "serial" if kind == "nft6529" else "tokenId"
        return dict(id=name, pool=[dict(a=ctx.recipient(name, r["address"]), token=r[token],
                                        n=r["quantity"]) for r in t["rows"]])
    values = [dict(a=a, n=str(n)) for a, n in ctx.num.get(name, {}).items()]
    row = dict(id=name, members=ctx.seq.get(name, []), values=values)
    if kind in ("balances", "coin6529"):
        row["scale"] = currency(t)[1]["decimals"]
    return row


def prepare(raw, sample_count=128):
    plan = parse(raw)
    ctx = Inputs(plan)
    tables = [observation(ctx, name, t) for name, t in ctx.inputs.items()]
    people = {a for members in ctx.seq.values() for a in members}
    people.update(row["a"] for t in tables for row in t.get("pool", []))
    steps = []
    for src in plan["steps"]:
        step = src.copy()
        if src["op"] == "draw":
            step["samples"] = [str(hash_int(f"janus:2:draw:{src['seed']}:{src['id']}:{i}"))
                               for i in range(sample_count)]
        if "tieSeed" in src:
            seed, name = src["tieSeed"], src["id"]
            step["ties"] = {a: format(hash_int(f"janus:2:tie:{seed}:{name}:{a}"), "064x")
                            for a in sorted(people)}
        steps.append(step)
    data = dict(janus=plan["janus"], chain=plan["chain"], planHash=ctx.hash, steps=steps, tables=tables)
    for key in ("budget", "perRecipient", "decision", "delivery"):
        if key in plan:
            data[key] = plan[key]
    return data

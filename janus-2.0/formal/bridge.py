"""Prepare WD23 observations. Do not call the reference step evaluator here."""
from hashlib import sha256
import replay


def prepare(raw, sample_count=128):
    plan = replay.parse(raw)
    replay.check_shape(plan)
    replay.refs(plan)
    seq, nums, pools, idx = replay.tables(plan)
    data = {k: plan[k] for k in ("janus", "chain", "budget", "perRecipient",
                                "delivery", "decision") if k in plan}
    data["planHash"] = replay.digest(plan)
    tables = data["tables"] = []
    subjects = {a for members in seq.values() for a in members}

    def groups(key, owner=plan):
        return {r["address"]: r["representative"]
                for r in idx.get(owner.get(key), {}).get("rows", [])}

    for name, x in idx.items():
        kind = x["kind"]
        t = {"id": name}
        tables.append(t)
        if kind == "record":
            t.update(awards=x["result"]["allocations"], entrants=sorted(replay.record_people(x)),
                     past=groups("historicalGroups", x), successor=groups("successor"))
            if "bindings" in x:
                schedules = replay.timeline_index(plan["inputs"], idx)
                t["bindings"] = x["bindings"]
                t["calendar"] = replay.record_subjects(x, schedules, {})
                t["changesByWallet"] = schedules[x["bindings"]]
                t["position"] = {k: x[k] for k in ("at", "index")}
        elif kind in ("holdings", "nft6529"):
            t["pool"] = [dict(a=a, token=token, n=str(n)) for a, token, n in pools[name]]
        elif kind == "history":
            t.update(start=x["start"], end=x["end"],
                     pool=[dict(r, a=a) for a, r in pools[name]])
        else:
            t.update(members=seq.get(name, []),
                     values=[dict(a=a, n=str(n)) for a, n in nums.get(name, {}).items()])
            if kind in ("balances", "coin6529"):
                t["scale"] = str(replay.asset(x)[1])
        subjects.update(r["a"] for r in t.get("pool", []))

    data["steps"] = []
    for step in plan["steps"]:
        s = step.copy()
        data["steps"].append(s)
        if s["op"] == "draw":
            prefix = f"janus:2:draw:{s['seed']}:{s['id']}:"
            s["samples"] = [str(int.from_bytes(sha256((prefix + str(i)).encode("ascii")).digest()))
                            for i in range(sample_count)]
        if "tieSeed" in s:
            prefix = f"janus:2:tie:{s['tieSeed']}:{s['id']}:"
            s["ties"] = {a: sha256((prefix + a).encode("ascii")).hexdigest()
                         for a in sorted(subjects)}
    return data

"""Janus 2.0 working draft. Offline example evaluator, Python 3.12, jsonschema 4.x."""

import json
import sys
from collections import Counter, defaultdict, deque
from hashlib import sha256
from functools import cache
from math import isqrt
from pathlib import Path

from jsonschema import Draft202012Validator

HOME = Path(__file__).resolve().parent


@cache
def validator(kind):
    spec = json.loads((HOME / "schema" / (kind + ".schema.json")).read_bytes())
    Draft202012Validator.check_schema(spec)
    return Draft202012Validator(spec)


PLAN, RESULT = validator("plan"), validator("result")
VERSION = "2.0-wd23"
MAX = 2**256 - 1
NATIVE = {"coin6529", "metric6529", "nft6529"}


class Reject(Exception):
    pass


def need(ok, error="SCHEMA"):
    if not ok:
        raise Reject("E_" + error)


def obj(pairs):
    x = dict(pairs)
    need(len(x) == len(pairs), "JSON")
    return x


def invalid(_):
    raise Reject("E_JSON")


def parse(data, *, batch=False):
    try:
        plan = json.loads(
            data.decode("utf8"),
            object_pairs_hook=obj,
            parse_constant=invalid,
            parse_int=lambda s: 0,
        )
        if batch:
            # Check Unicode across the whole line, even inside an invalid argument.
            json.dumps(plan, ensure_ascii=False).encode("utf8")
            return plan
        pending = [(plan, 0)]
        while pending:
            item, level = pending.pop()
            if isinstance(item, (dict, list)):
                need(level < 128, "JSON")
                values = item.values() if isinstance(item, dict) else item
                pending.extend((v, level + 1) for v in values if isinstance(v, (dict, list)))
        json.dumps(plan, ensure_ascii=False).encode("utf8")
        return plan
    except RecursionError:
        if batch:
            raise
        raise Reject("E_JSON") from None
    except (UnicodeError, json.JSONDecodeError):
        raise Reject("E_JSON")


def digest(plan):
    # Valid keys are all ASCII, and no JSON numbers occur in a plan.
    return sha256(
        json.dumps(
            plan, ensure_ascii=False, sort_keys=True, separators=(",", ":")
        ).encode("utf8")
    ).hexdigest()


def native(chain):
    return chain.startswith("6529:")


def external(chain):
    return chain.startswith("external:")


def in_domain(value, chain):
    # Syntax is checked by the schema before this domain check.
    return len(value) == (66 if external(chain) else 64 if native(chain) else 42)


def valid_chain(chain):
    return native(chain) or external(chain) or int(chain) <= MAX


def view_key(at):
    if "kind" in at:
        return ("declared", at["chain"], at["at"])
    if "root" in at:
        return ("native", at["chain"], at["height"], at["root"])
    return ("block", at["chain"], at["number"], at["hash"])


def address(row):
    return row if isinstance(row, str) else row["address"]


def source(x, plan):
    return x.get("state", x.get("snapshot", plan))["chain"]


def check_expected_unit(chain, unit):
    """Check a record's declaration locally. Only a parent can confirm its unit."""
    kind = unit["kind"]
    if kind in ("spot", "right"):
        return
    need(not external(chain) and native(chain) == (kind in NATIVE))
    if kind in ("erc721", "erc1155"):
        need(int(unit["tokenId"]) <= MAX)
    if kind == "coin6529":
        need(int(unit["decimals"]) <= 18)
    if kind == "nft6529":
        need(int(unit["classIndex"]) <= 255 and int(unit["serial"]) < 2**64)


def check_shape(plan):
    if isinstance(plan, dict) and "janus" in plan:
        need(plan["janus"] == VERSION, "VERSION")
    need(PLAN.is_valid(plan))
    dst, unit = plan["chain"], plan["unit"]
    need(
        not external(dst)
        or ("delivery" not in plan and unit["kind"] in ("spot", "right"))
    )
    if "decision" in plan:
        need(max(int(plan["decision"][k]) for k in ("at","index")) <= MAX)
    if "claim" in plan:
        policy = plan["claim"]
        need(unit["kind"] in ("spot", "right") and "delivery" not in plan)
        need(valid_chain(policy["chain"]))
        opening = int(policy["opens"])
        need(opening < int(policy["until"]) <= MAX)
        need(opening >= int(plan.get("decision",{}).get("at",0)))
        for item in plan["inputs"]:
            if item["kind"] in ("history","record"):
                need(opening >= int(item.get("at",item.get("end"))))
            snapshot = item.get("snapshot", {})
            need(opening >= int(item.get("state", snapshot).get("blockTime", "0")))
            if "at" in snapshot:
                need(opening >= int(snapshot["at"]))
    for dest in plan.get("delivery", []):
        need(in_domain(dest["subject"], dst))
    records = [plan, unit] + plan["inputs"] + plan["steps"]
    for x in plan["inputs"]:
        records.extend(x[k] for k in ("snapshot", "state", "asset") if k in x)
        records.extend(r for r in x.get("rows", []) if isinstance(r, dict))
    for row in records:
        for k in (
            "blockTime",
            "number",
            "walletMin",
            "start",
            "end",
            "opening",
            "perRecipient",
            "threshold",
            "count",
            "budget",
            "amount",
            "cap",
            "quantity",
            "tokenId",
            "value",
            "min",
            "max",
        ):
            if k in row:
                need(abs(int(row[k])) <= MAX)
        if "chain" in row:
            need(valid_chain(row["chain"]))
        if row.get("kind") == "coin6529":
            need(int(row["decimals"]) <= 18)
        if row.get("kind") == "nft6529":
            need(int(row["classIndex"]) <= 255)
    if unit["kind"] != "spot":
        need(
            "budget" in plan
            and (unit["kind"] == "right" or native(dst) == (unit["kind"] in NATIVE))
        )
        b = int(plan["budget"])
        if unit["kind"] == "erc721":
            need(b <= 1)
        if unit["kind"] == "coin6529":
            need(b < 2**128)
        if unit["kind"] == "nft6529":
            need(int(unit["serial"]) < 2**64 and b < 2**64)
            need(unit["serial"] == "0" or b <= 1)
    for x in plan["inputs"]:
        k, rows, src = x["kind"], x.get("rows", []), source(x, plan)
        raw_chain = (
            "1" if k in ("nft6529", "coin6529", "bindings") or "bindings" in x or (k == "history" and "asset" in x) else src
        )
        if "kind" in x.get("snapshot", {}):
            snap = x["snapshot"]
            need("method" in x and int(snap["at"]) <= MAX)
            need(snap["kind"] != "sso" or external(src))
        need((src != dst or k in ("nft6529", "coin6529")) == ("mapping" in x))
        need(k != "groups" or src == dst)
        for m in x.get("mapping", []):
            need(in_domain(m["address"], raw_chain) and in_domain(m["recipient"], dst))
        for row in rows:
            need(in_domain(address(row), raw_chain))
            if k == "groups":
                need(in_domain(row["representative"], dst))
        if k == "bindings":
            check_timeline(x, dst)
        if k == "history":
            need(int(x["end"]) > int(x["start"]))
            if "asset" in x:
                need(x.get("network", "").isdigit())
                if x["asset"]["kind"] == "erc721":
                    for row in rows:
                        need(row["opening"] in ("0", "1"))
                        need(all(c["value"] in ("0", "1") for c in row["changes"]))
            for row in rows:
                last = (-1, -1)
                for c in row["changes"]:
                    key = int(c["at"]), int(c["index"])
                    need(last < key and int(x["start"]) <= key[0] < int(x["end"]))
                    need(key[1] <= MAX and int(c["value"]) <= MAX)
                    last = key
        if k=="history" and "network" in x:
            need(valid_chain(x["network"]))
        if k == "record":
            result_shape(x["result"])
            if "expectedUnit" in x:
                check_expected_unit(x["result"]["chain"], x["expectedUnit"])
            need(int(x["at"]) <= MAX)
            need("bindings" not in x or "index" in x)
            need(int(x.get("index", 0)) <= MAX)
            need("bindings" not in x or "historicalGroups" not in x)
        if k in NATIVE:
            need(int(x["state"]["height"]) < 2**64)
        if k == "metric6529":
            met = x["metric"]
            if met == "category-rep":
                need(x["category"] not in ["0" * 64, "f" * 64])
            if met in ("tdh", "level") and x["tdhDay"] != "none":
                need(int(x["tdhDay"]) < 2**32)
            for r in rows:
                v = int(r["value"])
                if met == "tdh":
                    need(0 <= v < 2**128 and (x["tdhDay"] != "none" or v == 0))
                elif met == "level":
                    need(0 <= v < 2**16)
                else:
                    need(-(2**127) <= v < 2**127)
        if k == "coin6529":
            need(all(int(r["value"]) < 2**128 for r in rows))
        if k == "nft6529":
            need(len({r["serial"] == "0" for r in rows}) <= 1)
            for r in rows:
                need(int(r["serial"]) < 2**64 and int(r["quantity"]) < 2**64)
                need(r["serial"] == "0" or r["quantity"] == "1")
        if k == "holdings" and x["asset"]["kind"] == "erc721":
            need(all(r["quantity"] == "1" for r in rows))
    for op in plan["steps"]:
        need("requireAll" not in op or "tokenIds" in op)
        need(all(int(t) <= MAX for t in op.get("tokenIds", [])))
        if "max" in op:
            need(int(op["max"]) >= int(op["min"]))

        if op["op"] == "measure" and op["metric"] == "sets":
            need("tokenIds" in op and "requireAll" not in op)
        if op["op"] == "calc":
            n = len(op["args"])
            sizes = {"sqrt": 1, "percentile": 1, "clamp": 3, "sub": 2, "div": 2}
            need(sizes.get(op["fn"], n) == n)
            need(all(abs(int(a.get("constant", 0))) <= MAX for a in op["args"]))
        if op["op"] == "match":
            need(all(int(g["seats"]) <= MAX for g in op["groups"]))

    if "decision" in plan:
        need(ordered(plan, plan["decision"]))


def evidence_cutoff(plan):
    times = [0]
    for x in plan["inputs"]:
        view = x.get("state", x.get("snapshot", {}))
        times.append(int(view.get("blockTime", "0")))
        times.append(int(x.get("snapshot", {}).get("at", "0")))
        if x["kind"] in ("history", "record"):
            times.append(int(x["end"] if x["kind"] == "history" else x["at"]))
    return max(times)


def ordered(plan, decision):
    at = int(decision["at"])
    position = at, int(decision.get("index", "0"))
    if at < evidence_cutoff(plan):
        return False
    for x in plan["inputs"]:
        if x["kind"] == "record" and position <= (int(x["at"]), int(x.get("index", "0"))):
            return False
    return True


def unique(values, code="DUPLICATE"):
    need(len(set(values)) == len(values), code)


def numeric_refs(s):
    return (
        [s[k] for k in ("weights", "input", "quantities") if k in s]
        + [z["input"] for z in s.get("by", [])]
        + [z["input"] for z in s.get("args", []) if "input" in z]
    )


def refs(plan, diagnostics=None):
    def require_ref(ok):
        if not ok:
            if diagnostics is not None:
                diagnostics["diagnostic"] = dict(pointer=pointer, reason="E_REF")
            raise Reject("E_REF")

    inputs, steps = plan["inputs"], plan["steps"]
    unique([x["id"] for x in inputs + steps], "ID")
    table = {x["id"]: x["kind"] for x in inputs}
    nums = {
        k
        for k, v in table.items()
        if v in ("scores", "balances", "coin6529", "metric6529", "record")
    }
    seqs = nums | {k for k, v in table.items() if v in ("set", "list")}
    holdings = {k for k, v in table.items() if v in ("holdings", "nft6529")}
    for i, x in enumerate(inputs):
        pointer = f"/inputs/{i}"
        if "bindings" in x:
            require_ref(table.get(x["bindings"]) == "bindings")
        if "historicalGroups" in x:
            require_ref(table.get(x["historicalGroups"]) == "groups")
    pointer = "/successor"
    if "successor" in plan:
        require_ref(table.get(plan["successor"])=="groups")
    pointer = "/groups"
    if "groups" in plan:
        require_ref(table.get(plan["groups"]) == "groups")
    pointer = "/steps"
    require_ref(any(s["op"] in ("grant", "split") for s in steps))
    for i, s in enumerate(steps):
        pointer = f"/steps/{i}"
        op = s["op"]
        if "from" in s:
            require_ref(s["from"] in (holdings if op == "measure" else seqs))
        for v in (
            s.get("sources", [])
            + s.get("remove", [])
            + [g["input"] for g in s.get("groups", [])]
        ):
            require_ref(v in seqs)
            if op == "portfolio":
                require_ref(table.get(v) in ("balances", "coin6529"))
        for v in numeric_refs(s):
            require_ref(v in nums)
        if op == "time":
            require_ref(table.get(s["history"]) == "history")
        if op == "participation":
            require_ref(all(table.get(k) == "record" for k in s["records"]))
        if s.get("remaining") or (op == "account" and s["metric"] == "remaining"):
            require_ref("budget" in plan)
        if op == "account" and s["metric"] == "room":
            require_ref("perRecipient" in plan)
        if op == "split":
            require_ref(plan["unit"]["kind"] in ("coin6529", "native", "erc20"))
        seqs.add(s["id"])
        if op in (
            "measure",
            "calc",
            "breadth",
            "portfolio",
            "time",
            "participation",
            "account",
        ):
            nums.add(s["id"])
    if "population" in plan.get("decision", {}):
        pointer = "/decision/population"
        require_ref(plan["decision"]["population"] in seqs)


def result_shape(result):
    """Check individual fields before references, totals or link consistency."""
    chain = result["chain"]
    need(valid_chain(chain))
    if "decision" in result:
        d=result["decision"]
        need(max(int(d["at"]),int(d["index"]))<=MAX)
        need(all(in_domain(v,chain) for v in d.get("entered", [])))
    for row in result["allocations"]:
        need(in_domain(row["recipient"], chain) and int(row["amount"]) <= MAX)
    for row in result["grants"]:
        need(int(row["awarded"]) <= MAX and int(row["unused"]) <= MAX)
    if "deliveries" in result:
        need(not external(chain))
        for row in result["deliveries"]:
            need(in_domain(row["subject"], chain))
    # Match recipients use the union syntax. Their domain is a consistency check.


def observations(x):
    kind = x["kind"]
    rows = x.get("rows", [])
    if kind in ("balances", "holdings"):
        asset = x["asset"]
        key = kind, asset["kind"], asset.get("contract")
        if kind == "balances":
            yield key, asset["decimals"]
        elif asset["kind"] == "erc721":
            for r in rows:
                yield (*key, r["tokenId"]), r["address"]
            return
        else:
            for r in rows:
                yield (*key, r["tokenId"], r["address"]), r["quantity"]
            return
    elif kind == "coin6529":
        key = kind, x["assetId"]
        yield key, x["decimals"]
    elif kind == "metric6529":
        key = kind, x["metric"], x.get("category")
        if "tdhDay" in x:
            yield ("tdh-day",), x["tdhDay"]
    elif kind == "nft6529":
        key = kind, x["workId"], x["classIndex"]
        for r in rows:
            pooled = r["serial"] == "0"
            yield key, pooled
            if pooled:
                yield (*key, r["address"]), r["quantity"]
            else:
                yield (*key, r["serial"]), r["address"]
        return
    else:
        return
    for r in rows:
        yield (*key, r["address"]), r["value"]


def check_asset_facts(plans):
    histories = defaultdict(list)
    scales = {}
    transfers = defaultdict(lambda: defaultdict(lambda: defaultdict(int)))
    for plan in plans:

        def register(chain, unit):
            key = (chain, unit["kind"], unit.get("contract"), unit.get("tokenId"), unit.get("assetId"))
            if "decimals" in unit:
                need(scales.setdefault(key, unit["decimals"]) == unit["decimals"], "BINDING")
            return key

        register(plan["chain"], plan["unit"])
        for x in plan["inputs"]:
            if x["kind"] == "balances":
                register(x["snapshot"]["chain"], x["asset"])
            elif x["kind"] == "coin6529":
                register(x["state"]["chain"], x)
            elif x["kind"] == "history" and "asset" in x:
                key = register(x["network"], x["asset"])
                for row in x["rows"]:
                    if x["asset"]["kind"] == "erc721":
                        events = transfers[key]
                        owner = row["address"]
                        value = int(row["opening"])
                        events[int(x["start"]), -1][owner] += value
                        for change in row["changes"]:
                            updated = int(change["value"])
                            events[binding_key(change)][owner] += updated - value
                            value = updated
                        events[int(x["end"]), -1][owner] -= value
                    histories[key, row["address"]].append((int(x["start"]), int(x["end"]),
                                                         x["asset"].get("decimals"), row))

    for events in transfers.values():
        # Multiplicity counts overlapping assertions, never additional owners.
        counts = defaultdict(int)
        for key in sorted(events):
            for address, delta in events[key].items():
                counts[address] += delta
                if not counts[address]:
                    del counts[address]
            need(len(counts) <= 1, "BINDING")

    def segment(row, lo, hi):
        initial = current = row["opening"]
        events = []
        for change in row["changes"]:
            at = int(change["at"])
            if at >= hi:
                break
            if at < lo:
                initial = change["value"]
            elif current != change["value"]:
                events.append(change)
            current = change["value"]
        return initial, events

    # A covering interval with the latest end suffices by transitivity.
    for rows in histories.values():
        cover = None
        for start, end, scale, row in sorted(rows, key=lambda item: item[0]):
            if cover and start < cover[0]:
                hi = min(end, cover[0])
                need(scale == cover[1] and segment(row, start, hi) == segment(cover[2], start, hi), "BINDING")
            if not cover or end > cover[0]:
                cover = end, scale, row


def joint_bindings(plans):
    """Check overlapping intervals for a common wallet in one identity domain."""
    by_wallet = defaultdict(list)
    snapshots = {}
    for plan in plans:
        for x in plan["inputs"]:
            if x["kind"] == "bindings":
                for row in x["rows"]:
                    by_wallet[plan["chain"], x["network"], row["address"]].append(
                        (int(x["start"]), int(x["end"]), row)
                    )
            if "mapping" in x:
                at = x.get("state", x.get("snapshot"))
                key = (plan["chain"], view_key(at))
                for m in x["mapping"]:
                    need(
                        snapshots.setdefault((key, m["address"]), m["recipient"])
                        == m["recipient"],
                        "BINDING",
                    )
    for periods in by_wallet.values():
        for i, (start, end, row) in enumerate(periods):
            for other_start, other_end, other in periods[:i]:
                lo, hi = max(start, other_start), min(end, other_end)
                if hi <= lo:
                    continue

                def segment(r, lo=lo, hi=hi):
                    prior = wallet_at(r, (lo, -1))
                    yield prior
                    for c in r["changes"]:
                        if lo <= int(c["at"]) < hi and c["subject"] != prior:
                            prior = c["subject"]
                            yield binding_key(c), prior

                need(list(segment(row)) == list(segment(other)), "BINDING")


def shared_positions(plans):
    positions = defaultdict(list)
    for plan in plans:
        if "decision" in plan:
            positions[binding_key(plan["decision"])].append(digest(plan))
    return [dict(at=str(at), index=str(index), planHashes=sorted(keys))
            for (at, index), keys in sorted(positions.items()) if len(keys) > 1]


def entry_status(plans):
    committed = ["entered" in x["result"].get("decision", {})
                 for p in plans for x in p["inputs"] if x["kind"] == "record"]
    return ("none" if not committed else "committed" if all(committed)
            else "partial" if any(committed) else "uncommitted")


def record_people(x):
    result = x["result"]
    decision = result.get("decision", {})
    if "entered" in decision:
        return set(decision["entered"])
    return {a["recipient"] for a in result["allocations"]}


def check_views(plans, diagnostics=None):
    try:
        times = shared_facts(plans)
        if diagnostics is not None:
            seen = {}
            conflicts = set()
            for plan in plans:
                for row in plan["inputs"]:
                    snapshot = row.get("snapshot", {})
                    if snapshot.get("kind") == "csv":
                        digest = snapshot["evidence"]
                        header = "scores" if row["kind"] == "scores" else "addresses"
                        current = header, row["rows"]
                        if seen.setdefault(digest, current) != current:
                            conflicts.add(digest)
            if conflicts:
                diagnostics["csvConflicts"] = sorted(conflicts)
        return times
    except Reject as exc:
        if diagnostics is not None and str(exc) == "E_BINDING":
            diagnostics["diagnostic"] = binding_conflict(plans)
        raise


def binding_conflict(plans):
    """Isolate conflicting declarations without relying on a small graph."""
    def fails(ids, refs=None):
        sample = [plans[i] if refs is None else
                  dict(plans[i], inputs=[x for x in plans[i]["inputs"] if (i, x["id"]) in refs])
                  for i in ids]
        try:
            shared_facts(sample)
        except Reject as exc:
            return str(exc) == "E_BINDING"
        return False

    def isolate(items, conflict):
        # Find the first failing prefix, then the last failing suffix within it.
        # Pairwise observations disagree at the two boundaries. Confirm the
        # smaller witness before presenting it, including higher-order cases.
        if conflict([]):
            return []
        left, right = 0, len(items)
        while left + 1 < right:
            mid = (left + right) // 2
            if conflict(items[:mid]):
                right = mid
            else:
                left = mid
        prefix = items[:right]
        left = 0
        while left + 1 < right:
            mid = (left + right) // 2
            if conflict(prefix[mid:]):
                left = mid
            else:
                right = mid
        pair = prefix[left:left+1] + (prefix[-1:] if left < len(prefix) - 1 else [])
        return pair if conflict(pair) else prefix[left:]

    ids = isolate(list(range(len(plans))), fails)
    sources = [(i, x["id"]) for i in ids for x in plans[i]["inputs"]]
    refs = set(isolate(sources, lambda rows: fails(ids, set(rows))))
    return dict(reason="These declarations contain conflicting source facts.",
                plans=[dict(planHash=digest(plans[i]), inputs=[x["id"] for x in plans[i]["inputs"]
                            if (i, x["id"]) in refs]) for i in ids])


def shared_facts(plans):
    if len(plans) > 1:
        joint_bindings(plans)
    check_asset_facts(plans)
    views, bindings, facts, csv_rows = {}, {}, {}, {}
    times, deadlines = {}, {}
    for p in plans:
        for x in p["inputs"]:
            at=x.get("state",x.get("snapshot"))
            if not at:
                continue
            if at.get("kind") == "csv":
                key = (at["evidence"], x["kind"], at["chain"])
                need(csv_rows.setdefault(key, x["rows"]) == x["rows"], "BINDING")
            v=view_key(at)
            if v[0]!="declared":
                key = v[:-1]
                need(views.setdefault(key, v[-1]) == v[-1], "BINDING")
                if "blockTime" in at:
                    stamp = int(at["blockTime"])
                    need(times.setdefault(key, stamp) == stamp, "BINDING")
                for field, attr in (("decision", "at"), ("claim", "opens")):
                    if field in p:
                        deadlines[key] = min(deadlines.get(key, MAX), int(p[field][attr]))
            for fact, value in observations(x):
                need(facts.setdefault((v, fact), value) == value, "BINDING")
            for m in x.get("mapping",[]):
                key=(p["chain"],v,m["address"])
                need(bindings.setdefault(key,m["recipient"])==m["recipient"],"BINDING")

    for key, stamp in times.items():
        need(stamp <= deadlines.get(key, MAX), "BINDING")


    return times


def check_decisions(plans, times=None):
    """Compare events globally and resolved entrants per destination."""
    decisions, owners = {}, {}
    parents = {digest(p): p for p in plans} if len(plans) > 1 else {}
    for plan in plans:
        inputs = plan["inputs"]
        groups = {x["id"]: group_map(x) for x in inputs if x["kind"] == "groups"}
        calendars = {x["id"]: {r["address"]: r for r in x["rows"]}
                     for x in inputs if x["kind"] == "bindings"}
        for row in inputs:
            if row["kind"] != "record":
                continue
            key = row["result"]["planHash"]
            facts = (row["resultHash"], row["at"], row.get("index", "0"), frozenset(record_people(row)))
            need(decisions.setdefault(key, facts) == facts, "RECORD")
            if key in parents and "decision" not in parents[key]:
                parent = parents[key]
                need(ordered(parent, row), "RECORD")
                if times:
                    for source in parent["inputs"]:
                        snap = source.get("state", source.get("snapshot"))
                        if snap and "kind" not in snap:
                            need(int(row["at"]) >= times.get(view_key(snap)[:-1], 0), "RECORD")
                if "claim" in parent:
                    need(int(row["at"]) <= int(parent["claim"]["opens"]), "RECORD")
            subjects = record_subjects(row, calendars, groups.get(row.get("historicalGroups"), {}))
            domain = (key, plan["chain"])
            need(owners.setdefault(domain, subjects) == subjects, "RECORD")


def check_record(x, chain):
    r = x["result"]
    need(digest(r) == x["resultHash"] and r["chain"] == chain, "RECORD")
    keys = [(a["phase"], a["recipient"]) for a in r["allocations"]]
    need(sorted(set(keys)) == keys, "RECORD")
    winners = {k[1] for k in keys}
    if "decision" in r:
        decision = r["decision"]
        need((decision["at"], decision["index"]) == (x["at"], x.get("index", "0")), "RECORD")
        if "entered" in decision:
            roster = record_people(x)
            need(winners <= roster and decision["entered"] == sorted(roster), "RECORD")
    cost = sum(int(v["amount"]) for v in r["allocations"])
    need(cost <= MAX and cost == sum(int(g["awarded"]) for g in r["grants"]), "RECORD")
    unique([g["id"] for g in r["grants"]], "RECORD")
    need(
        all(int(g["awarded"]) + int(g["unused"]) <= MAX for g in r["grants"]), "RECORD"
    )
    if "deliveries" in r:
        need(not external(chain), "RECORD")
        need([d["subject"] for d in r["deliveries"]] == sorted(winners), "RECORD")
    unique(
        [m["id"] for m in r.get("matches", [])] + [g["id"] for g in r["grants"]],
        "RECORD",
    )
    for m in r.get("matches", []):
        unique([z["recipient"] for z in m["rows"]], "RECORD")
        need(
            all(in_domain(z["recipient"], chain) for z in m["rows"]),
            "RECORD",
        )


def asset(x):
    if x["kind"] == "coin6529":
        return (x["state"]["chain"], "coin6529", x["assetId"]), int(x["decimals"])
    a = x["asset"]
    return (x["snapshot"]["chain"], a["kind"], a.get("contract")), int(a["decimals"])


def binding_key(event):
    return int(event["at"]), int(event["index"])


def check_timeline(x, dst):
    need(int(x["end"]) > int(x["start"]))
    if not native(x["network"]):
        need(int(x["network"]) <= MAX)
    for row in x["rows"]:
        prior = (-1, -1)
        subjects = [row["openingSubject"]]
        for event in row["changes"]:
            key = binding_key(event)
            need(
                prior < key
                and int(x["start"]) <= key[0] < int(x["end"])
                and key[1] <= MAX
            )
            prior = key
            subjects.append(event["subject"])
        need(all(v == "unbound" or in_domain(v, dst) for v in subjects))


def timeline_index(inputs, idx):
    networks = set()
    schedules = {}
    for table in inputs:
        if table["kind"] != "bindings":
            continue
        need(table["network"] not in networks, "TIMELINE")
        networks.add(table["network"])
        schedules[table["id"]] = {row["address"]: row for row in table["rows"]}
    for x in inputs:
        if "bindings" not in x:
            continue
        b = idx[x["bindings"]]
        if x["kind"] == "history":
            need(
                int(b["start"]) <= int(x["start"]) and int(x["end"]) <= int(b["end"]),
                "TIMELINE",
            )
            wallets = {row["address"] for row in x["rows"]}
        else:
            need(int(b["start"]) <= int(x["at"]) < int(b["end"]), "TIMELINE")
            need(
                not native(b["network"]) and x["result"]["chain"] == b["network"],
                "TIMELINE",
            )
            wallets = record_people(x)
        need(wallets <= schedules[b["id"]].keys(), "TIMELINE")
    return schedules


def wallet_at(row, key):
    subject = row["openingSubject"]
    for event in row["changes"]:
        if binding_key(event) > key:
            break
        subject = event["subject"]
    return subject


def historical_rows(table, schedule):
    """Convert ownership and binding transitions to atomic deltas by subject."""
    start, end = int(table["start"]), int(table["end"])
    opening = defaultdict(int)
    moves = defaultdict(lambda: defaultdict(int))
    for row in table["rows"]:
        wallet = schedule[row["address"]]
        who = wallet_at(wallet, (start, -1))
        balance = int(row["opening"])
        if who != "unbound":
            opening[who] += balance
        bindings = {
            binding_key(c): c["subject"]
            for c in wallet["changes"]
            if start <= int(c["at"]) < end
        }
        amounts = {binding_key(c): int(c["value"]) for c in row["changes"]}
        for key in sorted(bindings.keys() | amounts.keys()):
            if who != "unbound":
                moves[who][key] -= balance
            who = bindings.get(key, who)
            balance = amounts.get(key, balance)
            if who != "unbound":
                moves[who][key] += balance
    converted = []
    for who in sorted(opening.keys() | moves.keys()):
        balance = opening[who]
        changes = []
        for (at, index), change in sorted(moves[who].items()):
            balance += change
            changes.append({"at": str(at), "index": str(index), "value": str(balance)})
        converted.append((who, {"opening": str(opening[who]), "changes": changes}))
    return converted


def group_map(x):
    return {r["address"]: r["representative"] for r in x["rows"]}


def record_subjects(x, schedules, g):
    if "bindings" not in x:
        return {v: g.get(v, v) for v in record_people(x)}
    schedule = schedules[x["bindings"]]
    return {v: wallet_at(schedule[v], binding_key(x)) for v in record_people(x)}


def tables(plan, diagnostics=None):
    g, maps, sets, nums, pools = {}, {}, {}, {}, {}
    inputs = plan["inputs"]
    idx = {x["id"]: x for x in inputs}
    unique([z["subject"] for z in plan.get("delivery", [])])
    for x in inputs:
        k, rows = x["kind"], x.get("rows", [])

        def key(r, k=k, x=x):
            if k == "nft6529":
                return r["serial"] if r["serial"] != "0" else r["address"]
            if k == "holdings":
                return (
                    r["tokenId"]
                    if x["asset"]["kind"] == "erc721"
                    else (r["address"], r["tokenId"])
                )
            return address(r)

        unique([key(r) for r in rows])
        mapping = {r["address"]: r["recipient"] for r in x.get("mapping", [])}
        need(len(mapping) == len(x.get("mapping", [])), "DUPLICATE")
        maps[x["id"]] = mapping
    for s in plan["steps"]:
        unique(s.get("tokenIds", []))
        if s["op"] in ("portfolio", "breadth"):
            unique(s["sources"])
        unique([z["input"] for z in s.get("groups", [])])
    for i, x in enumerate(inputs):
        if "mapping" in x and set(maps[x["id"]]) != {address(r) for r in x["rows"]}:
            if diagnostics is not None:
                diagnostics["diagnostic"] = dict(pointer=f"/inputs/{i}/mapping", reason="E_MAP")
            raise Reject("E_MAP")
    schedules = timeline_index(inputs, idx)
    for x in inputs:
        if x["kind"]=="history" and "network" in x:
            source_chain=idx[x["bindings"]]["network"] if "bindings" in x else plan["chain"]
            need(x["network"]==source_chain,"TIMELINE")
    historical = {
        x["id"]: record_subjects(x, schedules, {})
        for x in inputs
        if x["kind"] == "record" and "bindings" in x
    }
    need(
        all("unbound" not in resolved.values() for resolved in historical.values()),
        "TIMELINE",
    )
    check_views([plan], diagnostics)
    past = {}
    for x in inputs:
        if x["kind"] == "groups":
            groups = group_map(x)
            need(not set(groups).intersection(groups.values()), "GROUP")
            if x["id"] == plan.get("groups"):
                g = groups
            past[x["id"]] = groups
    for x in inputs:
        k, name = x["kind"], x["id"]
        if k == "bindings":
            if ({i["kind"] for i in inputs if i.get("bindings") == name} == {"record"}):
                continue
            for row in x["rows"]:
                need(
                    row["openingSubject"] not in g
                    and all(c["subject"] not in g for c in row["changes"]),
                    "GROUP",
                )
            continue
        if k == "history" and "bindings" in x:
            pools[name] = historical_rows(x, schedules[x["bindings"]])
            continue
        if k in ("groups", "record"):
            continue
        rows = [
            r
            for r in x["rows"]
            if "walletMin" not in x or int(r["value"]) >= int(x["walletMin"])
        ]
        recipients = []
        for r in rows:
            v = maps[name].get(address(r), address(r))
            recipients.append(g.get(v, v))
        if k in ("holdings", "nft6529"):
            pools[name] = [
                (v, r.get("tokenId", r.get("serial")), int(r["quantity"]))
                for v, r in zip(recipients, rows)
            ]
            continue
        if k == "history":
            pools[name] = list(zip(recipients, rows))
            continue
        sets[name] = (
            list(dict.fromkeys(recipients)) if k == "list" else sorted(set(recipients))
        )
        if k == "metric6529":
            need(len(sets[name]) == len(recipients), "GROUP")
        if k not in ("set", "list"):
            nums[name] = defaultdict(int)
            for v, r in zip(recipients, rows):
                nums[name][v] += int(r["value"])
    for i, x in enumerate(inputs):
        if x["kind"] == "record":
            try:
                check_record(x, idx[x["bindings"]]["network"] if "bindings" in x else plan["chain"])
            except Reject as exc:
                if diagnostics is not None:
                    diagnostics["diagnostic"] = dict(pointer=f"/inputs/{i}", reason=str(exc))
                raise
            subjects = (
                historical[x["id"]]
                if "bindings" in x
                else record_subjects(x, schedules, past.get(x.get("historicalGroups"), {}))
            )
            name = x["id"]
            if "successor" in plan:
                follow={row["address"]:row["representative"] for row in idx[plan["successor"]]["rows"]}
                subjects={k:follow.get(v,v) for k,v in subjects.items()}
            awards = defaultdict(int)
            for r in x["result"]["allocations"]:
                awards[subjects[r["recipient"]]] += int(r["amount"])
            sets[name] = sorted(awards)
            nums[name] = awards
            pools[name] = set(subjects.values())
    check_decisions([plan])
    for s in plan["steps"]:
        if s["op"] == "participation":
            records = [idx[k] for k in s["records"]]
            if s["metric"]!="wins":
                need(all("entered" in r["result"].get("decision", {}) for r in records),"RECORD")
            times = [(int(r["at"]), int(r.get("index", 0))) for r in records]
            need(times == sorted(set(times)), "RECORD")
            unique([r["result"]["planHash"] for r in records], "RECORD")
    for s in plan["steps"]:
        if s["op"] == "portfolio":
            unique([asset(idx[k])[0] for k in s["sources"]], "PORTFOLIO")
    need(all(n <= MAX for t in nums.values() for n in t.values()), "OVERFLOW")
    return sets, nums, pools, idx


def draw(s, people, weights, n):
    remaining = sorted(people)
    total = sum(weights.values())
    out = []
    counter = 0
    while len(out) < n:
        material = f"janus:2:draw:{s['seed']}:{s['id']}:{counter}".encode("ascii")
        counter += 1
        x = int.from_bytes(sha256(material).digest(), "big")
        if x >= (2**256 // total) * total:
            continue
        pos = x % total
        for v in remaining:
            pos -= weights[v]
            if pos < 0:
                out.append(v)
                remaining.remove(v)
                total -= weights[v]
                break
    return out


def split(people, w, cap, on_tie=None):
    if not people:
        return {}
    total = sum(w.values())
    awards = {v: cap * w[v] // total for v in people}
    order = sorted(people, key=lambda v: (-(cap * w[v] % total), v))
    left = cap - sum(awards.values())
    if on_tie and 0 < left < len(order) and cap * (w[order[left-1]] - w[order[left]]) % total == 0:
        on_tie()
    for v in order[:left]:
        awards[v] += 1
    return awards


def calculate(s, people, num):
    fn = s["fn"]
    columns = []
    for arg in s["args"]:
        if "constant" in arg:
            columns.append({v: int(arg["constant"]) for v in people})
        else:
            table = num[arg["input"]]
            need("missing" in arg or all(v in table for v in people), "MISSING")
            columns.append({v: table.get(v, 0) for v in people})
    if fn == "percentile":
        counts = Counter(columns[0].values())
        lower = 0
        pct = {}
        for value in sorted(counts):
            ties = counts[value]
            pct[value] = (
                10000
                if len(people) == 1
                else 5000 * (2 * lower + ties - 1) // (len(people) - 1)
            )
            lower += ties
        return {v: pct[columns[0][v]] for v in people}
    values = {}
    for v in people:
        a = [c[v] for c in columns]
        if fn == "add":
            r = sum(a)
        elif fn == "sub":
            r = a[0] - a[1]
        elif fn == "mul":
            if 0 in a:
                r = 0
            else:
                r = 1
                for n in a:
                    r *= n
                    if abs(r) > MAX:
                        break
        elif fn == "div":
            need(a[1] > 0, "DOMAIN")
            r = a[0] // a[1]
        elif fn == "min":
            r = min(a)
        elif fn == "max":
            r = max(a)
        elif fn == "sqrt":
            need(a[0] >= 0, "DOMAIN")
            r = isqrt(a[0])
        else:
            need(a[1] <= a[2], "DOMAIN")
            r = max(a[1], min(a[0], a[2]))
        values[v] = r
    return values


def temporal(s, rows, history):
    """Net changes for all wallets of one subject at an event before sampling."""
    opening = defaultdict(int)
    delta = defaultdict(lambda: defaultdict(int))
    for subject, row in rows:
        old = int(row["opening"])
        opening[subject] += old
        for event in row["changes"]:
            new = int(event["value"])
            delta[subject][int(event["at"]), int(event["index"])] += new - old
            old = new
    start, end = int(history["start"]), int(history["end"])
    threshold = int(s.get("threshold", 1))
    out = {}
    for v, balance in opening.items():
        lo = hi = balance
        prev = start
        duration = area = 0
        since = start
        for (at, _), change in sorted(delta[v].items()):
            area += balance * (at - prev)
            if balance >= threshold:
                duration += at - prev
            balance += change
            if balance < threshold or balance - change < threshold:
                since = at
            lo, hi = min(lo, balance), max(hi, balance)
            prev = at
        need(hi <= MAX, "OVERFLOW")
        area += balance * (end - prev)
        if balance >= threshold:
            duration += end - prev
        out[v] = {
            "min": lo,
            "max": hi,
            "duration": duration,
            "average": area // (end - start),
            "continuous": end - since if balance >= threshold else 0,
        }[s["metric"]]
    return out


def match(s, seq):
    """Breadth-first alternating paths. Stop once a group's next seat cannot fill."""
    owner, groups = {}, []
    for group in s["groups"]:
        source = group["input"]
        for _ in range(min(len(seq[source]), int(group["seats"]))):
            root = len(groups)
            groups.append(source)
            queue = deque([root])
            parent = {root: None}
            available = None
            while queue and available is None:
                slot = queue.popleft()
                for v in seq[groups[slot]]:
                    if v not in owner:
                        available = v
                        break
                    nxt = owner[v]
                    if nxt not in parent:
                        parent[nxt] = (slot, v)
                        queue.append(nxt)
            if available is None:
                groups.pop()
                break
            while True:
                owner[available] = slot
                if slot == root:
                    break
                slot, available = parent[slot]
    return [
        {"group": groups[n], "recipient": v}
        for v, n in sorted(owner.items(), key=lambda x: x[1])
    ]


def proportional(people, w, cap, room, on_tie=None):
    active = list(people)
    result = {}
    while active:
        total = sum(w[v] for v in active)
        full = [v for v in active if cap * w[v] >= room[v] * total]
        if not full:
            result.update(split(active, {v: w[v] for v in active}, cap, on_tie))
            break
        for v in full:
            result[v] = room[v]
            cap -= room[v]
        active = [v for v in active if v not in result]
    return result


def fair_rounds(people, demands, cap, on_cut=None):
    """Find the last affordable complete round, then spend at most one more per person."""
    lo, hi = 0, max(demands.values(), default=0)
    while lo < hi:
        mid = (lo + hi + 1) // 2
        if sum(min(n, mid) for n in demands.values()) <= cap:
            lo = mid
        else:
            hi = mid - 1
    result = {v: min(demands[v], lo) for v in people}
    left = cap - sum(result.values())
    if left and on_cut:
        waiting = [v for v in people if demands[v] > lo]
        if left < len(waiting):
            on_cut(waiting[left-1], waiting[left])
    for v in people:
        if left and result[v] < demands[v]:
            result[v] += 1
            left -= 1
    return result


def priority(order, num, source, a, b):
    """Identify the rule ordering these two candidates within one source."""
    origin = order.get(source)
    while isinstance(origin, tuple):
        owners, = origin
        origin = order.get(owners[a]) if owners[b] == owners[a] else None
    if origin == "address":
        return "addressOrder"
    if isinstance(origin, dict) and "tieSeed" not in origin:
        if all(num[r["input"]][a] == num[r["input"]][b] for r in origin["by"]):
            return "addressTies"
    return None


def shape_issue(plan, code):
    if code == "E_VERSION":
        return dict(pointer="/janus", reason=code)
    issue = next(PLAN.iter_errors(plan), None)
    if issue is not None:
        # Prefer a specific constraint in a recognized operation or table.
        if issue.validator == "oneOf" and isinstance(issue.instance, dict):
            for key in ("op", "kind"):
                if key not in issue.instance:
                    continue
                candidates = [child for child in issue.context if child.schema_path and
                              isinstance(child.schema_path[0], int)]
                rejected = {c.schema_path[0] for c in candidates
                            if list(c.path) == [key] and c.validator in ("const", "enum")}
                chosen = [c for c in candidates if c.schema_path[0] not in rejected]
                if len({c.schema_path[0] for c in chosen}) == 1:
                    issue = chosen[0]
                    break
        pointer = "".join("/" + str(i).replace("~", "~0").replace("/", "~1")
                          for i in issue.absolute_path)
        return dict(pointer=pointer, reason=issue.validator)
    if plan["unit"]["kind"] != "spot" and "budget" not in plan:
        return dict(pointer="/budget", reason="This unit requires a budget.")
    for i, row in enumerate(plan["inputs"]):
        required = source(row, plan) != plan["chain"] or row["kind"] in ("nft6529", "coin6529")
        if required != ("mapping" in row):
            return dict(pointer=f"/inputs/{i}/mapping", reason="Missing mapping." if required else "Unexpected mapping.")
    if "claim" in plan and int(plan["claim"]["opens"]) >= int(plan["claim"]["until"]):
        return dict(pointer="/claim", reason="The claim window must have positive duration.")
    if "claim" in plan:
        opening = int(plan["claim"]["opens"])
        if opening < int(plan.get("decision", {}).get("at", 0)):
            return dict(pointer="/claim/opens", reason="Claim opening precedes the decision.")
        for item in plan["inputs"]:
            if opening < evidence_cutoff({"inputs": [item]}):
                return dict(pointer="/claim/opens", input=item["id"], reason="Claim opening precedes an input.")
    if "decision" in plan and not ordered(plan, plan["decision"]):
        return dict(pointer="/decision", reason="Decision precedes an input cutoff or does not follow a record.")
    return dict(pointer="", reason=code)


def evaluate(raw, *, diagnostics=None):
    step_index = None
    final_pointer = None
    try:
        plan = parse(raw)
        try:
            check_shape(plan)
        except Reject as exc:
            if diagnostics is not None:
                diagnostics["diagnostic"] = shape_issue(plan, str(exc))
            raise
        refs(plan, diagnostics)
        seq, num, pools, idx = tables(plan, diagnostics)
        warnings = {}
        order = {k: None if idx[k]["kind"] == "list" else "address" for k in seq}
        if diagnostics is not None and "successor" in plan:
            sources = {r["address"] for r in idx[plan["successor"]]["rows"]}
            current = {a for k, rows in seq.items() if idx[k]["kind"] != "record" for a in rows}
            for name, rows in pools.items():
                if idx[name]["kind"] in ("holdings", "nft6529"):
                    current.update(row[0] for row in rows)
            if sources & current:
                warnings["successorSources"] = sorted(sources & current)
        if diagnostics is not None and "groups" in plan:
            keys = {r["address"] for r in idx[plan["groups"]]["rows"]}
            credited = {v for name, subjects in pools.items()
                        if idx[name]["kind"] == "record" for v in subjects}
            if keys & credited:
                warnings["unmergedSubjects"] = sorted(keys & credited)
        total = 0
        ledger = defaultdict(int)
        previous = defaultdict(int)
        grants, matches = [], []
        budget = int(plan.get("budget", MAX))
        ceiling = int(plan.get("perRecipient", MAX))
        for step_index, s in enumerate(plan["steps"]):
            name, op = s["id"], s["op"]
            people = seq.get(s.get("from"), [])
            if op != "calc":
                for table in numeric_refs(s):
                    need(all(v in num[table] for v in people), "MISSING")
            if op in ("draw", "split"):
                w = {v: num[s["weights"]][v] if "weights" in s else 1 for v in people}
                need(all(z > 0 for z in w.values()), "WEIGHT")
                need(sum(w.values()) <= MAX, "OVERFLOW")
            values = None
            if op == "calc":
                values = calculate(s, people, num)
            elif op == "time":
                values = temporal(s, pools[s["history"]], idx[s["history"]])
            elif op == "participation":
                values = {}
                for v in people:
                    wins = entries = losses = 0
                    for k in s["records"]:
                        if v in pools[k]:
                            entries += 1
                            if v in num[k]:
                                wins += 1
                                losses = 0
                            else:
                                losses += 1
                    values[v] = {"wins": wins, "entries": entries, "losses": losses}[
                        s["metric"]
                    ]
            elif op == "account":
                values = {
                    v: {
                        "awarded": previous.get(v, 0),
                        "remaining": budget - total,
                        "room": ceiling - previous.get(v, 0),
                    }[s["metric"]]
                    for v in people
                }
            elif op == "breadth":
                values = Counter(v for k in s["sources"] for v in seq[k])
            elif op == "portfolio":
                values = defaultdict(int)
                scale = max(asset(idx[k])[1] for k in s["sources"])
                for k in s["sources"]:
                    factor = 10 ** (scale - asset(idx[k])[1])
                    for v, n in num[k].items():
                        values[v] += n * factor
            elif op == "measure":
                ids = set(s.get("tokenIds", []))
                owned = defaultdict(lambda: defaultdict(int))
                for who, token, n in pools[s["from"]]:
                    if not ids or token in ids:
                        owned[who][token] += n
                values = {}
                for who, z in owned.items():
                    if (
                        s.get("requireAll") or s["metric"] == "sets"
                    ) and not ids <= z.keys():
                        continue
                    if s["metric"] == "copies":
                        values[who] = sum(z.values())
                    elif s["metric"] == "sets":
                        values[who] = min(z.values())
                    else:
                        values[who] = len(z)
            elif op == "match":
                rows = match(s, seq)
                if diagnostics is not None:
                    # Reverse address-ordered runs only. Preserve explicit list and group priority.
                    alternative = {}
                    for g in s["groups"]:
                        key = g["input"]
                        run, changed = [], []
                        for a in seq[key]:
                            if run and not priority(order, num, key, run[-1], a):
                                changed.extend(reversed(run))
                                run.clear()
                            run.append(a)
                        changed.extend(reversed(run))
                        if changed != seq[key]:
                            alternative[key] = changed
                    def assignments(items):
                        return {(row["group"], row["recipient"]) for row in items}

                    if alternative:
                        revised = match(s, seq | alternative)
                        if assignments(revised) != assignments(rows):
                            warnings.setdefault("matchPriority", []).append(name)
                        elif revised != rows:
                            warnings.setdefault("matchOrder", []).append(name)
                matches.append({"id": name, "rows": rows})
                out = [r["recipient"] for r in rows]
            elif op == "filter":
                out = [
                    v
                    for v in people
                    if int(s["min"]) <= num[s["input"]][v] <= int(s.get("max", MAX))
                ]
            elif op == "rank":
                out = sorted(people)
                if "tieSeed" in s:
                    prefix = f"janus:2:tie:{s['tieSeed']}:{name}:"
                    out.sort(
                        key=lambda v: sha256((prefix + v).encode("ascii")).digest()
                    )
                for rule in reversed(s["by"]):
                    out.sort(
                        key=num[rule["input"]].__getitem__,
                        reverse=rule["direction"] == "desc",
                    )
            elif op in ("take", "draw"):
                if "remaining" in s:
                    n = min(len(people), budget - total)
                elif "count" in s:
                    n = min(len(people), int(s["count"]))
                else:
                    n = len(people) * int(s["bps"]) // 10000
                out = people[:n] if op == "take" else draw(s, people, w, n)
                if diagnostics is not None and op == "take" and 0 < n < len(people):
                    notice = priority(order, num, s["from"], people[n-1], people[n])
                    if notice:
                        warnings.setdefault(notice, []).append(name)
            elif op == "union":
                out = list(dict.fromkeys(v for k in s["sources"] for v in seq[k]))
            elif op == "intersect":
                first, *rest = s["sources"]
                common = set(seq[first]).intersection(*(seq[k] for k in rest))
                out = [v for v in seq[first] if v in common]
            elif op == "exclude":
                remove = set().union(*(seq[k] for k in s["remove"]))
                out = [v for v in people if v not in remove]
            else:
                cap = int(s["cap"])
                room = {v: ceiling - previous.get(v, 0) for v in people}
                if op == "grant":
                    awards = {
                        v: int(s["amount"])
                        if "amount" in s
                        else num[s["quantities"]][v]
                        for v in people
                    }
                    need(all(n >= 0 for n in awards.values()), "DOMAIN")
                    if s.get("rounds"):
                        demands = {v: min(awards[v], room[v]) for v in people}
                        def on_cut(a, b):
                            if priority(order, num, s["from"], a, b):
                                warnings.setdefault("roundPriority", []).append(name)

                        awards = fair_rounds(people, demands, min(cap, budget - total),
                                             on_cut if diagnostics is not None else None)
                else:
                    def on_tie():
                        warnings.setdefault("splitPriority", []).append(name)

                    notice = on_tie if diagnostics is not None else None
                    awards = (
                        proportional(people, w, cap, room, notice)
                        if "perRecipient" in plan
                        else split(people, w, cap, notice)
                    )
                cost = sum(awards.values())
                total += cost
                need(total <= MAX, "OVERFLOW")
                need(cost <= cap, "CAP")
                need(total <= budget, "BUDGET")
                need(all(awards[v] <= room[v] for v in people), "LIMIT")
                out = [v for v in people if awards[v] > 0]
                for v in out:
                    ledger[s["phase"], v] += awards[v]
                    previous[v] += awards[v]
                grants.append(
                    {"id": name, "awarded": str(cost), "unused": str(cap - cost)}
                )
            if values is not None:
                need(all(abs(n) <= MAX for n in values.values()), "OVERFLOW")
                num[name] = values
                out = (
                    sorted(values)
                    if op in ("time", "portfolio", "breadth", "measure")
                    else list(people)
                )
            if diagnostics is not None:
                if op == "rank":
                    order[name] = s
                elif op in ("time", "portfolio", "breadth", "measure"):
                    order[name] = "address"
                elif op == "union":
                    owners = {}
                    for source in s["sources"]:
                        for person in seq[source]:
                            owners.setdefault(person, source)
                    order[name] = (owners,)
                elif op in ("take", "filter", "exclude", "account", "calc", "participation", "grant", "split"):
                    order[name] = order.get(s["from"])
                elif op == "intersect":
                    order[name] = order.get(s["sources"][0])
            seq[name] = out
            if diagnostics is not None and "successor" in plan and op == "time":
                found = set(warnings.get("successorSources", [])) | (
                    {r["address"] for r in idx[plan["successor"]]["rows"]} & set(out))
                if found:
                    warnings["successorSources"] = sorted(found)
        rows = [
            {"phase": k[0], "recipient": k[1], "amount": str(ledger[k])}
            for k in sorted(ledger)
        ]
        result = {
            "janus": VERSION,
            "chain": plan["chain"],
            "planHash": digest(plan),
            "allocations": rows,
            "grants": grants,
        }
        if matches:
            result["matches"] = matches
        step_index = None
        if "delivery" in plan:
            final_pointer = "/delivery"
            routes = {r["subject"]: r["wallet"] for r in plan["delivery"]}
            need(set(previous) <= routes.keys(), "DELIVERY")
            result["deliveries"] = [
                {"subject": v, "wallet": routes[v]} for v in sorted(previous)
            ]
        if "decision" in plan:
            d=plan["decision"]
            result["decision"] = dict(at=d["at"], index=d["index"])
            if "population" in d:
                final_pointer = "/decision/population"
                entered = sorted(seq[d["population"]])
                need(set(previous) <= set(entered), "RECORD")
                result["decision"]["entered"] = entered
                if diagnostics is not None and entered and set(entered) == set(previous):
                    warnings["winnersOnly"] = True
        if diagnostics is not None:
            if result["allocations"] and "decision" not in plan:
                warnings["undated"] = True
            unchecked = sorted(t["id"] for t in plan["inputs"]
                               if t["kind"] == "record" and "expectedUnit" not in t)
            if unchecked:
                warnings["uncheckedUnits"] = unchecked
            warnings.update(author_checks(plan))
            diagnostics.update(warnings)
        return result
    except Reject as e:
        if diagnostics is not None and final_pointer is not None:
            diagnostics["diagnostic"] = dict(pointer=final_pointer, reason=str(e))
        if diagnostics is not None and step_index is not None:
            detail = dict(step=name, pointer=f"/steps/{step_index}", reason=str(e))
            if str(e) == "E_MISSING":
                sources = ([x["input"] for x in s["args"] if "input" in x and "missing" not in x]
                           if op == "calc" else numeric_refs(s))
                for key in sources:
                    missing = next((a for a in people if a not in num[key]), None)
                    if missing is not None:
                        detail.update(table=key, recipient=missing, reason="Missing numeric observation.")
                        break
            diagnostics["diagnostic"] = detail
        return {"error": str(e)}


def warning_row(key, diagnostics):
    fields = ("successorSources", "unmergedSubjects", "winnersOnly", "undated", "uncheckedUnits")
    warnings = {name: diagnostics[name] for name in fields if name in diagnostics}
    return dict(planHash=key, **warnings) if warnings else None


def read_document(path):
    try:
        return Path(path).read_bytes()
    except ValueError as exc:
        raise OSError("Unusable document path") from exc


class LinkFailure(ValueError):
    descriptions = {"cycle": "Circular ancestry", "missing": "Missing source plan",
                    "rejected": "Rejected parent", "result": "Linked result mismatch",
                    "unit": "Linked unit mismatch"}

    def __init__(self, plan, record, reason):
        parent = record["result"]["planHash"]
        self.edge = dict(planHash=digest(plan), id=record["id"], parentHash=parent, reason=reason)
        self.status = "unavailable" if reason == "missing" else "disagreement"
        super().__init__(f"{self.descriptions[reason]} {parent}")


class GraphConflict(ValueError):
    def __init__(self, error):
        self.error = error
        super().__init__(f"Contradictory decision: {error}")


def verify_links(target, parents, *, report=None, verified=None, profiles=None):
    """Replay every referenced parent from explicit local files. No issuer authentication."""

    def checked(path):
        raw = read_document(path)
        r = evaluate(raw, diagnostics=report)
        if "error" in r:
            raise ValueError(f"Rejected plan {Path(path).name}: {r['error']}")
        return parse(raw), r

    leaf, result = verified or checked(target)
    warnings = []
    if report is not None and (row := warning_row(result["planHash"], report)):
        warnings.append(row)
    available = {}
    limited = False
    for path in parents:
        try:
            raw = read_document(path)
            p = parse(raw)
            if isinstance(p, dict) and (key := document_hash(p)) is not None:
                available[key] = (p, raw)
        except (RecursionError, MemoryError):
            limited = True
        except (Reject, OSError):
            continue
    by_digest = {}
    seen = set()
    active = set()
    todo = [(leaf, iter(leaf["inputs"]))]
    active.add(digest(leaf))
    while todo:
        current, rows = todo[-1]
        x=next(rows,None)
        if x is None:
            key=digest(current)
            active.remove(key)
            seen.add(key)
            todo.pop()
            continue
        if x["kind"]!="record":
            continue
        key=x["result"]["planHash"]
        if key in active:
            raise LinkFailure(current, x, "cycle")
        if key not in available:
            if limited:
                raise RecursionError("Incomplete candidate pool")
            raise LinkFailure(current, x, "missing")
        if key not in by_digest:
            parent, raw = available[key]
            require_profiles(parent,profiles)
            details = {} if report is not None else None
            by_digest[key] = (parent, evaluate(raw, diagnostics=details))
            if details and (row := warning_row(key, details)):
                warnings.append(row)
        parent, actual=by_digest[key]
        if "error" in actual:
            raise LinkFailure(current, x, "rejected")
        if x["result"] != actual:
            raise LinkFailure(current, x, "result")
        if "expectedUnit" in x and x["expectedUnit"] != parent["unit"]:
            raise LinkFailure(current, x, "unit")
        if key not in seen:
            active.add(key)
            todo.append((parent,iter(parent["inputs"])))
    seen.remove(digest(leaf))
    reached = [leaf] + [by_digest[h][0] for h in sorted(seen)]
    if report is not None:
        report.update(parentHashes=sorted(seen), parents=len(seen), unused=len(parents)-len(seen),
                      sources=source_rows(reached), sharedPositions=shared_positions(reached),
                      planWarnings=sorted(warnings, key=lambda row: row["planHash"]))
    try:
        times = check_views(reached, report)
        check_decisions(reached, times)
    except Reject as exc:
        raise GraphConflict(str(exc)) from None
    if report is not None:
        report["entry"] = entry_status(reached)
    return len(seen)


class Unsupported(Exception):
    pass


def require_profiles(p, supported):
    """Optional capability check for a plan, before execution."""
    if supported is None or not PLAN.is_valid(p):
        return
    needed = set()
    if native(p["chain"]) or any("state" in i or native(i.get("network", "")) for i in p["inputs"]):
        needed.add("6529chain")
    if p["unit"]["kind"] not in {"spot", "right", "nft6529", "coin6529"}:
        needed.add("asset")
    if ("claim" in p or p["chain"].startswith("external:") or p["unit"]["kind"] == "right"
            or any("kind" in i.get("snapshot", {}) for i in p["inputs"])):
        needed.add("external")
    if needed - supported:
        raise Unsupported(sorted(needed - supported))


def document_hash(value):
    """Digest untrusted comparison documents only within the Janus value domain."""
    def ordered_value(x):
        if isinstance(x, dict):
            keys = sorted(x, key=lambda k: k.encode("utf-16-be"))
            return {k: ordered_value(x[k]) for k in keys}
        if isinstance(x, list):
            return [ordered_value(item) for item in x]
        if x is None or type(x) in (int, float):
            raise Integrity
        return x

    try:
        raw = json.dumps(ordered_value(value), ensure_ascii=False, separators=(",", ":"))
        return sha256(raw.encode("utf8")).hexdigest()
    except Integrity:
        return None


def content(value):
    return value() if callable(value) else value


class Integrity(Exception):
    pass


def pinned(source, expected):
    data = content(source)
    if expected is not None:
        try:
            if document_hash(parse(data)) != expected:
                raise Integrity
        except Reject:
            raise Integrity from None
    return data


class Usage(ValueError):
    """A malformed command, distinct from an internal failure."""


def pin_options(args, names):
    if len(args) % 2:
        raise Usage("Missing pin value")
    options = {}
    allowed = {"--" + name + "-hash" for name in names}
    for key, value in zip(args[::2], args[1::2], strict=True):
        if key not in allowed or value.startswith("--"):
            raise Usage("Unknown or repeated pin")
        allowed.remove(key)
        options[key[2:].replace("-", "_")] = value
    return options


def review_scope(kind="plan", **fields):
    extra = {"replacement": ("authorization", "fulfillment", "supplyEvidence", "concurrentAcceptance"),
             "book": ("supplyEvidence", "concurrentAcceptance"),
             "claims": ("authorization", "fulfillment", "concurrentAcceptance")}
    return {"authority": "unchecked", "settlement": "unchecked", "sources": [],
            **dict.fromkeys(extra.get(kind, ()), "unchecked"), **fields}


def source_rows(plans):
    rows = []
    for plan in plans:
        key = digest(plan)
        rows.extend(dict(planHash=key, id=x["id"], status="unchecked") for x in plan["inputs"])
    return sorted(rows, key=lambda x: (x["planHash"], x["id"]))


def valid_source_reviews(report):
    """Check report shape and one-to-one review details, without judging the evidence."""
    if not validator("verification").is_valid(report):
        return False
    def key(row):
        return row["planHash"], row["id"]
    keys = list(map(key, report["sources"]))
    required = [key(row) for row in report["sources"]
                if row["status"] in ("partial", "matched within scope", "contradicted")]
    return keys == sorted(set(keys)) and required == list(map(key, report.get("reviews", [])))


def compare_receipt(result, supplied, receipt_hash, **fields):
    if "error" not in result:
        fields["receiptHash"] = digest(result)
    try:
        expected = parse(pinned(supplied, receipt_hash))
        # Python equates False with 0. Reject out-of-domain values before equality.
        supplied_hash = document_hash(expected)
        equal = supplied_hash is not None and expected == result
        status = "matched" if equal else "disagreement"
        if not equal and supplied_hash is not None:
            fields["suppliedHash"] = supplied_hash
    except (OSError, Integrity, Reject, RecursionError, MemoryError) as exc:
        status = ("unavailable" if isinstance(exc, OSError) else
                  "limit" if isinstance(exc, (RecursionError, MemoryError)) else "integrity")
        return dict(ok=False, status=status, **(result if "error" in result else {}), **fields)
    if "error" in result:
        return dict(ok=False, status="rejected", comparison=status, **result, **fields)
    return dict(ok=equal, status=status, comparison=status,
                **fields)


def report_plan(path, supplied=None, *, parents=None, plan_hash=None, result_hash=None, profiles=None):
    report = dict(ok=False, stage="plan", authority="unchecked", settlement="unchecked", sources=[])
    try:
        raw = read_document(path)
        try:
            plan = parse(raw)
        except Reject:
            plan = None
        if plan_hash is not None and (plan is None or document_hash(plan) != plan_hash):
            return dict(report, status="integrity")
        require_profiles(plan, profiles)
        report["stage"] = "execution"
        details = {}
        result = evaluate(raw, diagnostics=details)
        if "error" in result:
            report.update(status="rejected", error=result["error"])
            if "diagnostic" in details:
                report["diagnostic"] = details["diagnostic"]
        else:
            report.update(planHash=result["planHash"], resultHash=digest(result), **details)
            if any(x["kind"] == "record" for x in plan["inputs"]):
                report["ancestry"] = "unchecked"
            report["sources"] = source_rows([plan])
        if supplied is None and result_hash is not None and "error" not in result:
            if report["resultHash"] != result_hash:
                return dict(report, status="integrity")
        if supplied is not None:
            report["stage"] = "result"
            expected = parse(read_document(supplied))
            if result_hash is not None and document_hash(expected) != result_hash:
                return dict(report, status="integrity")
            equal = RESULT.is_valid(expected) and expected == result
            supplied_hash = None if equal else document_hash(expected)
            report["comparison"] = "matched" if equal else "disagreement"
            if supplied_hash is not None:
                report["suppliedHash"] = supplied_hash
            if "error" in result:
                report["stage"] = "execution"
                return report
            if not equal:
                return dict(report, status="disagreement")
        if "error" in result:
            return report
        if parents is not None:
            report["stage"] = "ancestry"
            if "ancestry" in report:
                report["ancestry"] = "incomplete"
            verify_links(path, parents, report=report, verified=(plan, result), profiles=profiles)
            if "ancestry" in report:
                report["ancestry"] = "verified"
        return dict(report, ok=True, stage="complete", status="matched" if supplied is not None else "linked")
    except Unsupported as exc:
        return dict(report, status="unsupported", profiles=exc.args[0])
    except OSError:
        return dict(report, status="unavailable")
    except Reject as exc:
        return dict(report, status="integrity", documentError=str(exc))
    except (RecursionError, MemoryError):
        return dict(report, status="limit")
    except GraphConflict as exc:
        return dict(report, status="inconsistent", error=exc.error)
    except LinkFailure as exc:
        return dict(report, status=exc.status, failedLink=exc.edge)


def check_vectors():
    passed = 0
    paths = sorted((HOME / "vectors").glob("*.plan.json"))
    if not paths:
        raise SystemExit("No cases found")
    index = json.loads((HOME / "vectors" / "index.json").read_bytes())
    expected_index = {name: (status, count) for name, status, count in index}
    if len(index) != len(paths) or len(expected_index) != len(index):
        raise SystemExit("Missing or duplicate vector index entries")
    for path in paths:
        result = evaluate(path.read_bytes())
        facts = result.get("error", "OK"), len(result.get("allocations", []))
        if expected_index.get(path.name.removesuffix(".plan.json")) != facts:
            raise SystemExit("Index mismatch: " + path.name)
        RESULT.validate(result)
        expected = json.loads(
            path.with_name(path.name.replace(".plan.", ".result.")).read_bytes()
        )
        if result != expected:
            raise SystemExit("Mismatch: " + path.name)
        passed += 1
    print(f"{passed} cases agree with recorded results")


def verification(path, publication, options, *, links_only=False):
    args = list(options)
    parents = [] if links_only else None
    try:
        if str(path).startswith("--") or (publication is not None and str(publication).startswith("--")):
            raise Usage
        if "--links" in args:
            if links_only:
                raise Usage
            cut = args.index("--links")
            parents, args = args[cut+1:], args[:cut]
            if any(v.startswith("--") for v in parents):
                raise Usage
        if links_only:
            cut = 0
            while cut < len(args) and args[cut].startswith("--"):
                cut += 1 if args[cut] == "--core-only" else 2
            parents, args = args[cut:], args[:cut]
            if any(v.startswith("--") for v in parents):
                raise Usage
        profiles = None
        if "--core-only" in args:
            if args.index("--core-only") % 2:
                raise Usage
            args.remove("--core-only")
            profiles = set()
        pins = pin_options(args, ("plan", "result"))
        if publication is None and parents is None:
            raise Usage("Supply a result, --links or both")
    except Usage:
        return review_scope(ok=False, status="usage")
    return report_plan(path, publication, parents=parents, profiles=profiles, **pins)


def digest_document(raw):
    try:
        value = document_hash(parse(raw))
        return {"digest": value} if value else {"error": "E_DIGEST"}
    except Reject as exc:
        return {"error": str(exc)}


def seed_projection(plan):
    ids = []
    for step in plan["steps"]:
        for field in ("seed", "tieSeed"):
            if field in step:
                ids.append(step["id"])
                step[field] = "0" * 64
    return dict(janus=VERSION, projection=plan, commitment=digest(plan), steps=ids)


def commit_seeds(raw, *, diagnostics=None):
    try:
        plan = parse(raw)
        try:
            check_shape(plan)
        except Reject as exc:
            if diagnostics is not None:
                diagnostics["diagnostic"] = shape_issue(plan, str(exc))
            raise
        refs(plan, diagnostics)
        tables(plan, diagnostics)
        if diagnostics is not None:
            diagnostics.update(author_checks(plan))
        projected = seed_projection(plan)
        if diagnostics is not None and not projected["steps"]:
            diagnostics["reason"] = "The plan contains no seeded steps."
        need(projected["steps"], "SEED")
        return projected
    except Reject as exc:
        return {"error": str(exc)}


def author_checks(plan):
    notices = {}
    decision = plan.get("decision", {})
    needed = {decision.get("population")}
    selected = []
    for step in reversed(plan["steps"]):
        if step["id"] not in needed:
            continue
        if step["op"] in ("grant", "split", "draw", "match", "take"):
            selected.append(step["id"])
        needed.add(step.get("from"))
        needed.update(step.get("sources", []))
        needed.update(step.get("remove", []))
        needed.update(g["input"] for g in step.get("groups", []))
        needed.update(numeric_refs(step))
    if selected:
        notices["selectedPopulation"] = selected[::-1]
    for table in plan["inputs"]:
        if "groups" in plan and table["kind"] == "history" and "bindings" not in table:
            notices.setdefault("staticGroups", []).append(table["id"])
        if "at" in decision and table["kind"] == "bindings":
            cutoff = int(decision["at"]), int(decision["index"])
            if any((int(c["at"]), int(c["index"])) > cutoff
                   for row in table["rows"] for c in row["changes"]):
                notices.setdefault("laterBindings", []).append(table["id"])
    return notices


def time_notices(plan, event=None):
    notices = {}
    seeds = [s["id"] for s in plan["steps"] if "seed" in s or "tieSeed" in s]
    if event is not None and "decision" in plan and event == int(plan["decision"]["at"]):
        notices["eventSharesDecisionSecond"] = True
    if "claim" in plan and "decision" in plan and int(plan["claim"]["opens"]) < int(plan["decision"]["at"]) + 3:
        notices["claimOpensTooEarly"] = True
    if len(seeds) > 1:
        notices["classifySeeds"] = seeds
    reachable = set()
    for step in reversed(plan["steps"]):
        if step["op"] not in ("grant", "split") and step["id"] not in reachable:
            continue
        reachable.add(step.get("from"))
        reachable.update(numeric_refs(step))
        reachable.update(step.get("sources", []))
        reachable.update(step.get("remove", []))
        reachable.update(group["input"] for group in step.get("groups", []))
    if unused := [key for key in seeds if key not in reachable]:
        notices["noAwardPath"] = unused
    untimed = []
    for x in plan["inputs"]:
        snapshot = x.get("snapshot", {})
        stamp = x.get("state", snapshot).get("blockTime", snapshot.get("at"))
        if x["kind"] in ("history", "record"):
            stamp = x["end"] if x["kind"] == "history" else x["at"]
        if x["kind"] == "bindings":
            stamp = max((int(c["at"]) for r in x["rows"] for c in r["changes"]), default=None)
        if stamp is None:
            untimed.append(x["id"])
        elif event is not None:
            if int(stamp) > event:
                notices["eventBeforeInputs"] = True
            if int(stamp) == event:
                notices["eventSharesInputSecond"] = True
    if untimed:
        notices["untimedInputs"] = untimed
    return notices


def check_seeds(raw, commitment, event_at=None, *, diagnostics=None):
    def failure(reason):
        if diagnostics is not None:
            diagnostics["reason"] = reason
        return {"error": "E_SEED"}

    result = evaluate(raw, diagnostics=diagnostics)
    if "error" in result:
        return result
    projection = seed_projection(parse(raw))
    if not projection["steps"]:
        return failure("The plan contains no seeded steps.")
    if projection["commitment"] != commitment:
        return failure("The plan differs from the supplied commitment.")
    receipt = dict(janus=VERSION, planHash=result["planHash"], commitment=commitment, steps=projection["steps"])
    if event_at is not None:
        plan = projection["projection"]
        if "decision" not in plan:
            return failure("The plan has no decision time.")
        if (len(event_at) > 78 or not event_at.isascii() or not event_at.isdecimal()
                or (len(event_at) > 1 and event_at.startswith("0")) or int(event_at) > MAX):
            return failure("The event time must be a canonical Uint.")
        if int(event_at) > int(plan["decision"]["at"]):
            return failure("The supplied event second exceeds the decision second. After the evidence cutoff, verify every source. An unresolved source takes precedence over cancellation.")
        receipt["eventAt"] = event_at
    if diagnostics is not None:
        original = parse(raw)
        diagnostics.update(time_notices(original, int(event_at) if event_at is not None else None))
        zero = [s["id"] for s in original["steps"] if "0" * 64 in (s.get("seed"), s.get("tieSeed"))]
        if zero:
            diagnostics["zeroSeed"] = zero
    return receipt


def commitment_notices(result):
    if "projection" not in result:
        return {}
    info = {"seedOutcomes": "unchecked", **time_notices(result["projection"])}
    if "decision" not in result["projection"]:
        info["undated"] = True
    return info


def main():
    if sys.argv[1:2] in (["--digest"], ["--commit-seeds"], ["--check-seeds"]):
        command, *args = sys.argv[1:]
        details = {}
        try:
            counts = (2, 3) if command == "--check-seeds" else (1,)
            if len(args) not in counts or any(x.startswith("--") for x in args):
                result = dict(ok=False, status="usage")
            elif command == "--check-seeds":
                result = check_seeds(read_document(args[0]), *args[1:], diagnostics=details)
            else:
                raw = read_document(args[0])
                result = digest_document(raw) if command == "--digest" else commit_seeds(raw, diagnostics=details)
                details.update(commitment_notices(result))
        except OSError:
            result = dict(ok=False, status="unavailable")
        if details:
            print(json.dumps(details), file=sys.stderr)
        print(json.dumps(result))
        sys.exit(int("error" in result or result.get("ok") is False))
    if sys.argv[1:] == ["batch"]:
        from portable import batch
        batch()
    elif sys.argv[1:] == ["--check"]:
        check_vectors()
    elif sys.argv[1:2] in (["--verify"], ["--links"]):
        if sys.argv[2:] == ["--help"]:
            print("--verify PLAN [RESULT] [pins] [--links PARENTS...] | --links PLAN [pins] [PARENTS...]")
            return
        links_only = sys.argv[1] == "--links"
        omit = links_only or (len(sys.argv) > 3 and sys.argv[3].startswith("--") and "--links" in sys.argv[3:])
        start = 3 if omit else 4
        if len(sys.argv) < start:
            r = review_scope(ok=False, status="usage")
        else:
            r = verification(sys.argv[2], None if omit else sys.argv[3],
                             sys.argv[start:], links_only=links_only)
        print(json.dumps(r, indent=2))
        sys.exit(int(not r["ok"]))
    elif len(sys.argv) == 2 and not sys.argv[1].startswith("--"):
        try:
            details = {}
            result = evaluate(read_document(sys.argv[1]), diagnostics=details)
            if details:
                print(json.dumps(details), file=sys.stderr)
        except OSError:
            print(json.dumps(dict(ok=False, status="unavailable")))
            sys.exit(1)
        print(json.dumps(result, indent=2))
        sys.exit(int("error" in result))
    else:
        print(json.dumps(dict(ok=False, status="usage")))
        sys.exit(2)


if __name__ == "__main__":
    sys.modules.setdefault("replay", sys.modules[__name__])
    try:
        main()
    except (RecursionError, MemoryError):
        print(json.dumps(dict(ok=False, status="limit")))
        sys.exit(1)

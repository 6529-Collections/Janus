"""Plan validation through the mapping pass, including nested results."""
from wire import (MAX, U64, U128, VERSION, ZERO, address, array, b32, choice,
                  domain, fields, ident, matches, position, raw, require,
                  signed, text, uint, unique, unit, version)

NUMERIC = {"scores", "balances", "coin6529", "metric6529", "record", "calc",
           "measure", "breadth", "portfolio", "participation", "time", "account"}
SEQUENCES = NUMERIC | {"set", "list", "filter", "union", "intersect", "exclude",
                       "draw", "match", "rank", "take", "split", "grant"}
WALLETS = {"coin6529", "nft6529"}


def delivery(rows, network):
    require(domain(network) != "external")
    for row in array(rows, True):
        fields(row, "subject wallet")
        address(row["subject"], network)
        address(row["wallet"])


def result(r):
    fields(r, "janus chain planHash allocations grants", "decision deliveries matches")
    require(r["janus"] == VERSION)
    c = r["chain"]
    domain(c)
    b32(r["planHash"])
    for row in array(r["allocations"], True):
        fields(row, "phase recipient amount")
        ident(row["phase"])
        address(row["recipient"], c)
        uint(row["amount"], 1)
    for g in array(r["grants"]):
        fields(g, "id awarded unused")
        ident(g["id"])
        uint(g["awarded"])
        uint(g["unused"])
    if "matches" in r:
        for m in array(r["matches"]):
            fields(m, "id rows")
            ident(m["id"])
            for row in array(m["rows"], True):
                fields(row, "group recipient")
                ident(row["group"])
                address(row["recipient"], None)
    if "deliveries" in r:
        delivery(r["deliveries"], c)
    if "decision" in r:
        d = r["decision"]
        fields(d, "at index", "entered")
        uint(d["at"])
        uint(d["index"])
        for a in array(d.get("entered", []), True):
            address(a, c)


def timeline(t, dest):
    calendar = t["kind"] == "bindings"
    fields(t, "id kind source method start end rows" + (" network evidence" if calendar else ""),
           "" if calendar else "network bindings asset")
    text(t["method"])
    if "network" in t:
        d = domain(t["network"])
    if calendar:
        require(d != "external")
        b32(t["evidence"])
    if "bindings" in t:
        ident(t["bindings"])
    maxval = MAX
    if "asset" in t:
        require("network" in t and d == "evm")
        unit(t["asset"], t["network"])
        require(t["asset"]["kind"] not in ("spot", "right"))
        if t["asset"]["kind"] == "erc721":
            maxval = 1
    start, end = uint(t["start"]), uint(t["end"])
    require(start < end)
    for row in t["rows"]:
        fields(row, "address changes " + ("openingSubject" if calendar else "opening"))
        address(row["address"], "1" if calendar or "bindings" in t or "asset" in t else dest)
        if calendar:
            if row["openingSubject"] != "unbound":
                address(row["openingSubject"], dest)
        else:
            uint(row["opening"], 0, maxval)
        prev = (-1, -1)
        for e in array(row["changes"], True):
            fields(e, "at index " + ("subject" if calendar else "value"))
            uint(e["at"], start, end - 1)
            uint(e["index"])
            require(position(e) > prev)
            prev = position(e)
            if calendar:
                if e["subject"] != "unbound":
                    address(e["subject"], dest)
            else:
                uint(e["value"], 0, maxval)


def table(t, dest):
    require(isinstance(t, dict))
    k = choice(t.get("kind"), "set list groups scores balances holdings coin6529 nft6529 metric6529 history bindings record")
    ident(t.get("id"))
    text(t.get("source"))
    req = "id kind source "
    if k == "record":
        fields(t, req + "method at result resultHash", "index bindings historicalGroups expectedUnit")
        text(t["method"])
        uint(t["at"])
        b32(t["resultHash"])
        result(t["result"])
        if "expectedUnit" in t:
            unit(t["expectedUnit"], t["result"]["chain"])
        if "index" in t:
            uint(t["index"])
        if "bindings" in t:
            ident(t["bindings"])
            require("index" in t and "historicalGroups" not in t)
        if "historicalGroups" in t:
            ident(t["historicalGroups"])
        return
    array(t.get("rows"), True)
    if k in ("history", "bindings"):
        timeline(t, dest)
        return

    req += "rows "
    opt = ""
    src = dest
    if k.endswith("6529"):
        req += "state method "
        state = t.get("state")
        fields(state, "chain height root at rules", "blockTime")
        uint(state.get("blockTime", "0"))
        src = state["chain"]
        require(domain(src) == "native" and state["at"] == "finalized")
        uint(state["height"], 0, U64)
        b32(state["root"])
        text(state["rules"])
        if k == "coin6529":
            req += "assetId decimals "
            b32(t.get("assetId"))
            uint(t.get("decimals"), 0, 18)
        elif k == "nft6529":
            req += "workId classIndex "
            b32(t.get("workId"))
            uint(t.get("classIndex"), 1, 255)
        else:
            req += "metric "
            m = choice(t.get("metric"), "tdh nic rep category-rep level")
            if m in ("tdh", "level"):
                req += "tdhDay "
                if t.get("tdhDay") != "none":
                    uint(t.get("tdhDay"), 0, (1 << 32) - 1)
            elif m == "category-rep":
                req += "category "
                b32(t.get("category"))
                require(t["category"] not in (ZERO, "f"*64))
    else:
        declared = False
        if "snapshot" in t:
            req += "snapshot "
            snap = t["snapshot"]
            require(isinstance(snap, dict))
            src = snap.get("chain")
            d = domain(src)
            if "kind" in snap:
                declared = True
                require(k in ("list", "set", "scores"))
                fields(snap, "chain kind evidence at")
                choice(snap["kind"], "csv sso register")
                require(snap["kind"] != "sso" or d == "external")
                b32(snap["evidence"])
                uint(snap["at"])
            else:
                fields(snap, "chain number hash", "blockTime")
                uint(snap.get("blockTime", "0"))
                require(d == "evm" and matches(snap["hash"], "0x[a-f0-9]{64}"))
                uint(snap["number"])
        if k == "groups":
            require(src == dest)
        if k in ("balances", "holdings"):
            req += "asset "
            require("snapshot" in t)
            a = t.get("asset")
            if k == "balances":
                unit(a, src)
                require(a["kind"] in ("native", "erc20"))
            else:
                fields(a, "kind contract")
                choice(a["kind"], "erc721 erc1155")
                address(a["contract"])
        if declared or k in ("groups", "scores"):
            req += "method "
        else:
            opt += "method "
    if k in ("coin6529", "balances"):
        opt += "walletMin "
    if src != dest or k in WALLETS:
        req += "mapping "
    fields(t, req, opt)
    if "method" in t:
        text(t["method"])
    if "walletMin" in t:
        uint(t["walletMin"])
    row_chain = "1" if k in WALLETS else src
    for m in array(t.get("mapping", []), True):
        fields(m, "address recipient")
        address(m["address"], row_chain)
        address(m["recipient"], dest)

    modes = set()
    for r in t["rows"]:
        if k in ("set", "list"):
            address(r, src)
            continue
        require(isinstance(r, dict))
        address(r.get("address"), row_chain)
        if k == "groups":
            fields(r, "address representative")
            address(r["representative"], dest)
        elif k == "holdings":
            fields(r, "address tokenId quantity")
            uint(r["tokenId"])
            uint(r["quantity"], 1, 1 if a["kind"] == "erc721" else MAX)
        elif k == "nft6529":
            fields(r, "address serial quantity")
            serial = uint(r["serial"], 0, U64)
            modes.add(bool(serial))
            uint(r["quantity"], 1, 1 if serial else U64)
        else:
            fields(r, "address value")
            v = r["value"]
            if k == "metric6529":
                if t["metric"] == "tdh":
                    uint(v, 0, 0 if t["tdhDay"] == "none" else U128)
                elif t["metric"] == "level":
                    uint(v, 0, 65535)
                else:
                    require(-(1 << 127) <= signed(v) < (1 << 127))
            else:
                uint(v, int(k != "scores"), U128 if k == "coin6529" else MAX)
    require(len(modes) <= 1)


def step(s):
    require(isinstance(s, dict))
    ident(s.get("id"))
    op = choice(s.get("op"), "measure union intersect exclude filter rank take draw grant split calc "
                              "breadth portfolio time participation match account")
    req = "id op "
    opt = ""
    if op not in ("union", "intersect", "breadth", "portfolio", "match", "time"):
        req += "from "
        ident(s.get("from"))
    if op in ("union", "intersect", "exclude", "breadth", "portfolio", "participation"):
        key = {"exclude": "remove", "participation": "records"}.get(op, "sources")
        req += key + " "
        for ref in array(s.get(key)):
            ident(ref)
        if op == "portfolio":
            req += "policy"
            text(s.get("policy"))
        if op == "participation":
            req += "metric"
            choice(s.get("metric"), "entries wins losses")
    elif op == "measure":
        req += "metric "
        m = choice(s.get("metric"), "copies distinct sets")
        if "tokenIds" in s:
            req += "tokenIds "
            for n in array(s["tokenIds"]):
                uint(n)
            if m != "sets":
                opt = "requireAll"
                require(isinstance(s.get("requireAll", False), bool))
        else:
            require(m != "sets")
    elif op == "filter":
        req += "input min"
        opt = "max"
        ident(s.get("input"))
        lower = signed(s.get("min"))
        if "max" in s:
            require(lower <= signed(s["max"]))
    elif op == "rank":
        req += "by"
        opt = "tieSeed"
        if "tieSeed" in s:
            b32(s["tieSeed"])
        for b in array(s.get("by")):
            fields(b, "input direction")
            ident(b["input"])
            choice(b["direction"], "asc desc")
    elif op in ("draw", "take"):
        if "count" in s:
            req += "count "
            uint(s["count"])
        elif "bps" in s:
            req += "bps "
            uint(s["bps"], 0, 10000)
        else:
            req += "remaining "
            require(op == "take" and s.get("remaining") is True)
        if op == "draw":
            req += "seed"
            b32(s.get("seed"))
            opt = "weights"
            if "weights" in s:
                ident(s["weights"])
    elif op in ("grant", "split"):
        req += "phase cap "
        ident(s.get("phase"))
        uint(s.get("cap"))
        if op == "split":
            req += "weights"
            ident(s.get("weights"))
        else:
            opt = "rounds"
            require(isinstance(s.get("rounds", False), bool))
            if "amount" in s:
                req += "amount"
                uint(s["amount"], 1)
            else:
                req += "quantities"
                ident(s.get("quantities"))
    elif op == "calc":
        req += "fn args"
        fn = choice(s.get("fn"), "add mul sub div min max sqrt clamp percentile")
        args = array(s.get("args"))
        require(len(args) == {"sqrt": 1, "percentile": 1, "sub": 2, "div": 2,
                              "clamp": 3}.get(fn, len(args)))
        for a in args:
            require(isinstance(a, dict))
            if "constant" in a:
                fields(a, "constant")
                signed(a["constant"])
            else:
                fields(a, "input", "missing")
                ident(a["input"])
                require(a.get("missing", "zero") == "zero")
    elif op == "match":
        req += "groups"
        for g in array(s.get("groups")):
            fields(g, "input seats")
            ident(g["input"])
            uint(g["seats"])
    elif op == "time":
        req += "history metric "
        ident(s.get("history"))
        if choice(s.get("metric"), "min max average duration continuous") in ("duration", "continuous"):
            req += "threshold"
            uint(s.get("threshold"), 1)
    elif op == "account":
        req += "metric"
        choice(s.get("metric"), "awarded room remaining")
    fields(s, req, opt)


def chronology(p, pos):
    for t in p["inputs"]:
        if t["kind"] == "history" and int(t["end"]) > pos[0]:
            return False
        if int(t.get("state", t.get("snapshot", {})).get("blockTime", "0")) > pos[0]:
            return False
        if "at" in t.get("snapshot", {}) and int(t["snapshot"]["at"]) > pos[0]:
            return False
        if t["kind"] == "record" and position(t) >= pos:
            return False
    return "claim" not in p or pos[0] <= int(p["claim"]["opens"])


def references(p):
    names = {t["id"]: t["kind"] for t in p["inputs"]}

    def ref(name, kinds):
        require(names.get(name) in kinds, "E_REF")

    for key in ("groups", "successor"):
        if key in p:
            ref(p[key], {"groups"})
    for t in p["inputs"]:
        if "bindings" in t:
            ref(t["bindings"], {"bindings"})
        if "historicalGroups" in t:
            ref(t["historicalGroups"], {"groups"})
    for s in p["steps"]:
        op = s["op"]
        if "from" in s:
            ref(s["from"], {"holdings", "nft6529"} if op == "measure" else SEQUENCES)
        if "history" in s:
            ref(s["history"], {"history"})
        for k in ("input", "quantities", "weights"):
            if k in s:
                ref(s[k], NUMERIC)
        for a in s.get("by", []) + s.get("args", []):
            if "input" in a:
                ref(a["input"], NUMERIC)
        for name in s.get("records", []):
            ref(name, {"record"})
        for name in s.get("sources", []) + s.get("remove", []):
            ref(name, {"balances", "coin6529"} if op == "portfolio" else SEQUENCES)
        for g in s.get("groups", []):
            ref(g["input"], SEQUENCES)
        if op == "split":
            require(p["unit"]["kind"] in ("coin6529", "erc20", "native"), "E_REF")
        if "remaining" in s or s.get("metric") == "remaining":
            require("budget" in p, "E_REF")
        if s.get("metric") == "room":
            require("perRecipient" in p, "E_REF")
        names[s["id"]] = op
    require(any(s["op"] in ("grant", "split") for s in p["steps"]), "E_REF")
    if "population" in p.get("decision", {}):
        ref(p["decision"]["population"], SEQUENCES)


def raw_key(t, r):
    if t["kind"] == "nft6529" and r["serial"] != "0":
        return r["serial"]
    if t["kind"] == "holdings":
        return r["tokenId"] if t["asset"]["kind"] == "erc721" else (r["address"], r["tokenId"])
    return raw(r)


def validate(p):
    version(p)
    fields(p, "janus id chain unit inputs steps",
           "groups decision successor perRecipient budget delivery claim")
    ident(p["id"])
    for k in ("groups", "successor"):
        if k in p:
            ident(p[k])
    c = p["chain"]
    maximum = unit(p["unit"], c)
    if p["unit"]["kind"] != "spot" or "budget" in p:
        uint(p.get("budget"), 0, maximum)
    if "perRecipient" in p:
        uint(p["perRecipient"])
    if "delivery" in p:
        delivery(p["delivery"], c)
    for t in array(p["inputs"]):
        table(t, c)
    for s in array(p["steps"]):
        step(s)
    if "claim" in p:
        require("delivery" not in p and p["unit"]["kind"] in ("spot", "right"))
        policy = p["claim"]
        fields(policy, "chain opens until method")
        domain(policy["chain"])
        text(policy["method"])
        opens = uint(policy["opens"])
        require(opens < uint(policy["until"]) and chronology(p, (opens, MAX + 1)))
    if "decision" in p:
        d = p["decision"]
        fields(d, "at index", "population")
        if "population" in d:
            ident(d["population"])
        require(chronology(p, (uint(d["at"]), uint(d["index"]))))

    unique((item["id"] for item in p["inputs"] + p["steps"]), "E_ID")
    references(p)
    for t in p["inputs"]:
        unique(raw_key(t, r) for r in t.get("rows", []))
        unique(m["address"] for m in t.get("mapping", []))
    unique(r["subject"] for r in p.get("delivery", []))
    for s in p["steps"]:
        unique(s.get("tokenIds", []))
        if s["op"] in ("breadth", "portfolio"):
            unique(s["sources"])
        unique(g["input"] for g in s.get("groups", []))
    for t in p["inputs"]:
        if "mapping" in t:
            require({raw(r) for r in t["rows"]} == {m["address"] for m in t["mapping"]}, "E_MAP")

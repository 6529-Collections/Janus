import json
import sys
from copy import deepcopy
from pathlib import Path

base = Path(__file__).resolve().parent / "schema"
if __name__ == "__main__" and sys.argv[1:] not in (["--check"], ["--write"]):
    raise SystemExit("Usage: python schema_source.py --check | --write")
checking = __name__ == "__main__" and sys.argv[1:] == ["--check"]
generated = set()


def write(n, x):
    path = base / (n + ".schema.json")
    data = (json.dumps(x, indent=2) + "\n").encode()
    generated.add(path)
    if checking:
        if not path.exists() or data != path.read_bytes():
            raise SystemExit(f"Run schema_source.py --write to update {path.name}")
    elif __name__ == "__main__":
        path.write_bytes(data)


def obj(opt=(), **p):
    return {
        "type": "object",
        "properties": p,
        "required": [k for k in p if k not in opt],
        "additionalProperties": False,
    }


def arr(item, empty=False):
    return {"type": "array", "items": item, **({} if empty else {"minItems": 1})}


def ref(k):
    return {"$ref": "#/$defs/" + k}


def const(x):
    return {"const": x}


def anyof(*x):
    return {"oneOf": list(x)}


def pat(p):
    return {"type": "string", "pattern": "^(?:" + p + ")(?![\\s\\S])"}


def enum(*s):
    return {"enum": s}


def doc(title, defs, root):
    return {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$comment": "Structural checks only. Apply all semantic, cross-field and integer bounds in STANDARD.md, OPERATIONS.md, INVENTORY.md, IDENTITY.md, 6529CHAIN.md and EXTERNAL.md.",
        "title": title,
        "$defs": defs,
        **root,
    }


defs = {
    "id": pat("[a-z][a-z0-9_-]{0,63}"),
    "uint": pat("0|[1-9][0-9]{0,77}"),
    "positive": pat("[1-9][0-9]{0,77}"),
    "signed": pat("0|-?[1-9][0-9]{0,77}"),
    "evm": pat("0x(?!0{40})[0-9a-f]{40}"),
    "principal": pat("(?!0{64})[0-9a-f]{64}"),
    "network": pat("6529:[0-9a-f]{64}"),
    "digest": pat("[0-9a-f]{64}"),
    "text": {"type": "string", "minLength": 1},
    "decimals": pat("0|[1-9][0-9]?|1[0-9]{2}|2[0-4][0-9]|25[0-5]"),
}
i, u, p, s, e, a, h, t, d = [
    ref(x)
    for x in [
        "id",
        "uint",
        "positive",
        "signed",
        "evm",
        "address",
        "digest",
        "text",
        "decimals",
    ]
]
defs.update(
    address=anyof(e, ref("principal"), pat("x:(?!0{64})[0-9a-f]{64}")),
    chain=anyof(p, ref("network"), pat("external:(?!0{64})[0-9a-f]{64}")),
    snapshot=obj(opt=("blockTime",), blockTime=u, chain=p, number=u, hash=pat("0x[0-9a-f]{64}")),
    state=obj(opt=("blockTime",), blockTime=u, chain=ref("network"), height=u, root=h, at=const("finalized"), rules=t),
    mapping=arr(obj(address=a, recipient=a), True),
)
native = obj(kind=const("native"), decimals=d)
erc20 = obj(kind=const("erc20"), contract=e, decimals=d)
coin = obj(kind=const("coin6529"), assetId=h, decimals=d)
defs.update(
    currency=anyof(native, erc20),
    unit=anyof(
        obj(kind=const("spot"), id=i),
        obj(kind=const("right"), id=i),
        ref("currency"),
        obj(kind=const("erc1155"), contract=e, tokenId=u),
        obj(kind=const("erc721"), contract=e, tokenId=u),
        coin,
        obj(kind=const("nft6529"), workId=h, classIndex=p, serial=u),
    ),
)


def inp(k, row, required=(), **props):
    fields = {
        "id": i,
        "kind": const(k),
        "source": t,
        "method": t,
        "rows": arr(row, True),
        "mapping": ref("mapping"),
    }
    if k.endswith("6529"):
        fields["state"] = ref("state")
    else:
        fields["snapshot"] = ref("snapshot")
        if k in ("scores", "list", "set"):
            declared = obj(
                kind=enum("csv", "sso", "register"),
                chain=ref("chain"),
                at=u,
                evidence=h,
            )
            fields["snapshot"] = anyof(ref("snapshot"), declared)
    if k in ("balances", "coin6529"):
        fields["walletMin"] = u
    return obj(
        {"method", "snapshot", "mapping", "walletMin"} - set(required),
        **fields,
        **props,
    )


hold = obj(address=a, tokenId=u, quantity=p)
val = obj(address=a, value=p)
metric = {
    "type": "object",
    "properties": {
        "metric": enum("tdh", "nic", "rep", "category-rep", "level"),
        "category": h,
        "tdhDay": anyof(u, const("none")),
    },
}
mi = inp(
    "metric6529",
    obj(address=a, value=s),
    ["method", "category"],
    **metric["properties"],
)
mi["required"].remove("category")
mi["required"].remove("tdhDay")
mi["allOf"] = [
    {
        "if": {"properties": {"metric": enum("tdh", "level")}},
        "then": {"required": ["tdhDay"]},
        "else": {"not": {"required": ["tdhDay"]}},
    }
]
mi["if"] = {"properties": {"metric": const("category-rep")}}
mi["then"] = {"required": ["category"]}
mi["else"] = {"not": {"required": ["category"]}}
defs["input"] = anyof(
    inp("set", a),
    inp("list", a),
    inp("groups", obj(address=a, representative=a), ["method"]),
    inp("scores", obj(address=a, value=u), ["method"]),
    inp("balances", val, ["snapshot"], asset=ref("currency")),
    inp(
        "holdings",
        hold,
        ["snapshot"],
        asset=obj(kind=enum("erc721", "erc1155"), contract=e),
    ),
    mi,
    inp("coin6529", val, ["method"], assetId=h, decimals=d),
    inp(
        "nft6529",
        obj(address=a, serial=u, quantity=p),
        ["method"],
        workId=h,
        classIndex=p,
    ),
)


def step(name, opt=(), **props):
    return obj(
        opt,
        id=i,
        op=const(name),
        **{"from": i} if name not in ("union", "intersect") else {},
        **props,
    )


ops = [
    step(
        "measure",
        ["tokenIds", "requireAll"],
        metric=enum("copies", "distinct", "sets"),
        tokenIds=arr(u),
        requireAll={"type": "boolean"},
    ),
    step("filter", ["max"], input=i, min=s, max=s),
    step(
        "rank",
        ["tieSeed"],
        tieSeed=h,
        by=arr(obj(input=i, direction=enum("asc", "desc"))),
    ),
    step("union", sources=arr(i)),
    step("intersect", sources=arr(i)),
    step("exclude", remove=arr(i)),
    step("grant", ["rounds"], phase=i, amount=p, cap=u, rounds={"type": "boolean"}),
    step("split", phase=i, weights=i, cap=u),
]
for mode in ["take", "draw"]:
    for attr, x in [("count", u), ("bps", pat("0|[1-9][0-9]{0,3}|10000"))]:
        ops.append(
            step(
                mode,
                ["weights"],
                **{attr: x},
                **({"seed": h, "weights": i} if mode == "draw" else {}),
            )
        )
version = const("2.0-wd23")
matchlog = obj(id=i, rows=arr(obj(group=i, recipient=a), True))
success = obj(
    ["matches", "deliveries", "decision"],
    decision=obj(["entered"], at=u,index=u,entered=arr(a,True)),
    janus=version,
    chain=ref("chain"),
    planHash=h,
    allocations=arr(obj(phase=i, recipient=a, amount=p), True),
    grants=arr(obj(id=i, awarded=u, unused=u)),
    matches=arr(matchlog),
    deliveries=arr(obj(subject=a, wallet=e), True),
)
defs["success"] = success
subject = anyof(a, const("unbound"))
defs["input"]["oneOf"].append(
    obj(
        id=i,
        kind=const("bindings"),
        source=t,
        method=t,
        network=anyof(p, ref("network")),
        evidence=h,
        start=u,
        end=u,
        rows=arr(
            obj(
                address=e,
                openingSubject=subject,
                changes=arr(obj(at=u, index=u, subject=subject), True),
            ),
            True,
        ),
    )
)
defs["input"]["oneOf"].extend(
    [
        obj(
            ["bindings", "index", "historicalGroups", "expectedUnit"],
            id=i,
            kind=const("record"),
            bindings=i,
            index=u,
            source=t,
            method=t,
            at=u,
            historicalGroups=i,
            expectedUnit=ref("unit"),
            resultHash=h,
            result=ref("success"),
        ),
        obj(
            ["bindings","network","asset"],
            asset=anyof(native, erc20, obj(kind=enum("erc721", "erc1155"), contract=e,tokenId=u)),
            network=ref("chain"),
            id=i,
            kind=const("history"),
            bindings=i,
            source=t,
            method=t,
            start=u,
            end=u,
            rows=arr(
                obj(
                    address=a, opening=u, changes=arr(obj(at=u, index=u, value=u), True)
                ),
                True,
            ),
        ),
    ]
)
arg = anyof(obj(constant=s), obj(["missing"], input=i, missing=const("zero")))
ops.extend(
    [
        step(
            "calc",
            fn=enum(
                "add", "sub", "mul", "div", "min", "max", "sqrt", "percentile", "clamp"
            ),
            args=arr(arg),
        ),
        obj(id=i, op=const("breadth"), sources=arr(i)),
        obj(id=i, op=const("portfolio"), sources=arr(i), policy=t),
        obj(id=i, op=const("time"), history=i, metric=enum("min", "max", "average")),
        obj(
            id=i,
            op=const("time"),
            history=i,
            metric=enum("duration", "continuous"),
            threshold=p,
        ),
        step("participation", records=arr(i), metric=enum("wins", "entries", "losses")),
        step("account", metric=enum("awarded", "remaining", "room")),
        step("take", remaining=const(True)),
        step(
            "grant",
            ["rounds"],
            phase=i,
            quantities=i,
            cap=u,
            rounds={"type": "boolean"},
        ),
        obj(id=i, op=const("match"), groups=arr(obj(input=i, seats=u))),
    ]
)
for variant in defs["input"]["oneOf"]:
    if variant.get("properties", {}).get("kind") == const("record"):
        variant["not"] = {"required": ["bindings", "historicalGroups"]}

defs["step"] = anyof(*ops)
plan_schema = obj(
    ["groups", "budget", "perRecipient", "delivery", "claim","decision","successor"],
    decision=obj(["population"], at=u,index=u,population=i), successor=i,
    janus=version,
    id=i,
    chain=ref("chain"),
    unit=ref("unit"),
    claim=obj(chain=ref("chain"), opens=u, until=p, method=t),
    budget=u,
    perRecipient=u,
    groups=i,
    delivery=arr(obj(subject=a, wallet=e), True),
    inputs=arr(ref("input")),
    steps=arr(ref("step")),
)
write("plan", doc("Janus WD23 plan", defs, plan_schema))

codes = [
    "JSON",
    "VERSION",
    "SCHEMA",
    "ID",
    "REF",
    "DUPLICATE",
    "MAP",
    "BINDING",
    "TIMELINE",
    "GROUP",
    "RECORD",
    "PORTFOLIO",
    "OVERFLOW",
    "MISSING",
    "WEIGHT",
    "DOMAIN",
    "CAP",
    "BUDGET",
    "LIMIT",
    "DELIVERY",
]
res = anyof(ref("success"), obj(error=enum(*["E_" + x for x in codes])))
write(
    "result",
    doc(
        "Janus WD23 result",
        {
            k: defs[k]
            for k in [
                "id",
                "address",
                "evm",
                "principal",
                "uint",
                "positive",
                "digest",
                "success",
                "chain",
                "network",
            ]
        },
        res,
    ),
)
# Validate the inventory envelope separately from the constituent plans.
stock_defs = deepcopy(defs)
stock_defs["positive"] = pat("[1-9][0-9]*")
stock_defs["uint"] = pat("0|[1-9][0-9]*")
item = obj(chain=ref("chain"), unit=ref("unit"), capacity=u, committed=u)
book = obj(
    opt=("opening", "releases", "supersedes", "closing"),
    supersedes=h, closing=arr(h, True),
    releases=arr(obj(planHash=h, phase=i, recipient=a, amount=defs["positive"], evidence=h)),
    opening=obj(at=defs["uint"], index=defs["uint"]),
    janus=version,
    id=i,
    source=t,
    inventory=arr(item),
    plans=arr({"type": "object"}),
    evidence=arr({"type": "object"}, True),
)
book["dependentRequired"] = {"closing": ["supersedes"], "supersedes": ["closing"]}
write(
    "book",
    doc(
        "Janus WD23 book envelope",
        {
            k: stock_defs[k]
            for k in (
                "text",
                "id",
                "address",
                "principal",
                "uint",
                "positive",
                "evm",
                "chain",
                "network",
                "decimals",
                "digest",
                "currency",
                "unit",
            )
        },
        book,
    ),
)
balance = obj(
    chain=ref("chain"),
    unit=ref("unit"),
    capacity=u,
    committed=u,
    awarded=u,
    remaining=u,
)
entry = obj(planHash=h, resultHash=h, awarded=u)
book_codes = [
    "JSON", "VERSION", "SCHEMA", "STOCK", "DUPLICATE", "ASSET", "PLAN", "LINK",
    "BINDING", "RECORD", "COMMITTED", "UNLISTED", "INVENTORY", "PREFIX",
]
book_result = anyof(
    obj(janus=version, bookHash=h, entries=arr(entry), balances=arr(balance)),
    obj(error=enum(*["E_" + k for k in book_codes])),
)
write(
    "book-result",
    doc(
        "Janus WD23 inventory receipt",
        {
            k: defs[k]
            for k in (
                "id",
                "address",
                "principal",
                "uint",
                "positive",
                "evm",
                "chain",
                "network",
                "decimals",
                "digest",
                "currency",
                "unit",
            )
        },
        book_result,
    ),
)
claim_fields = {"phase": i, "subject": a, "address": a, "at": u, "evidence": h}
pins = {"janus": version, "planHash": h, "resultHash": h}
common = {
    k: defs[k]
    for k in ("id", "uint", "positive", "evm", "principal", "address", "digest")
}
disposition = obj(planHash=h, phase=i, recipient=a, amount=defs["positive"],
                  before=u, after=u, carried=u, blockedByRelease=u, routed={"type": "boolean"},
                  state=enum("missing", "routedConflict", "revisionConflict", "released", "carried"))
replacement_codes = [k for k in book_codes if k != "PREFIX"] + ["REPLACE", "CLOSING"]
replacement = anyof(
    obj(janus=version, previousHash=h, bookHash=h, lineage={"type": "boolean"},
        reserves={"type": "boolean"}, awards=arr(disposition, True),
        capacities=arr(obj(chain=ref("chain"), unit=ref("unit"), capacityBefore=u, capacityAfter=u)),
        status=enum("reconciled", "disagreement")),
    obj(error=enum(*["E_" + k for k in replacement_codes])),
)
reconciled = {"properties": {
    "lineage": const(True), "reserves": const(True),
    "awards": {"items": {"properties": {"state": enum("carried", "released")}}},
}}
replacement["oneOf"][0].update({
    "if": {"properties": {"status": const("reconciled")}},
    "then": reconciled, "else": {"not": reconciled},
})
write("replacement", doc("Janus WD23 replacement report", {**common, **{k: defs[k] for k in ("text", "network", "decimals", "currency", "unit", "chain")}}, replacement))
write(
    "journal",
    doc(
        "Janus WD23 journal", common, obj(**pins, claims=arr(obj(**claim_fields), True))
    ),
)


def err(*more):
    return obj(error=enum(*["E_" + k for k in [*codes, *more]]))


claim_codes = ["LINK", "CLAIM", "PREFIX"]
write(
    "claim-result",
    doc(
        "Janus WD23 claim receipt",
        common,
        anyof(
            obj(
                **pins,
                journalHash=h,
                routes=arr(obj(**claim_fields, amount=p), True),
                unclaimed=arr(obj(phase=i, recipient=a, amount=p), True),
            ),
            err(*claim_codes),
        ),
    ),
)
write("digest", doc("Janus WD23 canonical digest", common, anyof(
    obj(digest=h), obj(error=enum("E_JSON", "E_DIGEST")))))
static_codes = codes[:codes.index("OVERFLOW") + 1]
write("commit-seeds", doc("Janus WD23 seed projection", defs, anyof(
    obj(janus=version, projection=plan_schema, commitment=h, steps=arr(i)),
    obj(error=enum(*["E_" + k for k in static_codes + ["SEED"]])))))
write("seeds", doc("Janus WD23 seed commitment", common, anyof(
    obj(["eventAt"], janus=version, planHash=h, commitment=h, steps=arr(i), eventAt=u), err("SEED"))))
write("carry", doc("Janus WD23 carried claim", common, anyof(
    obj(janus=version, bookHash=h,
        receipt=obj(**pins, journalHash=h, routes=arr(obj(**claim_fields, amount=p), True),
                    unclaimed=arr(obj(phase=i, recipient=a, amount=p), True)),
        outstanding=arr(obj(phase=i, recipient=a, amount=p, released=u, remaining=u, blockedByRelease=u), True)),
    err(*sorted(set(claim_codes + book_codes + ["CLOSING", "RELEASED"]) - set(codes) - {"PREFIX"})))))
write(
    "import",
    doc(
        "Janus WD23 CSV import",
        common,
        anyof(
            obj(
                evidence=h,
                rows={"anyOf": [arr(a, True), arr(obj(address=a, value=u), True)]},
            ),
            obj(planHash=h, id=i, evidence=h,
                rows={"anyOf": [arr(a, True), arr(obj(address=a, value=u), True)]}),
            err("CSV", "EVIDENCE"),
        ),
    ),
)


review_status = enum("unchecked", "unavailable", "partial", "matched within scope", "contradicted")
warning_subjects = {**arr(a), "uniqueItems": True}
unchecked = {**arr(i), "uniqueItems": True}
plan_warning = obj(opt=("successorSources", "unmergedSubjects", "winnersOnly", "undated", "uncheckedUnits"),
                   planHash=h, undated=const(True), uncheckedUnits=unchecked,
                   successorSources=warning_subjects, unmergedSubjects=warning_subjects, winnersOnly=const(True))
plan_warning["minProperties"] = 2
report_codes = sorted(set(codes + book_codes + claim_codes) - {"PREFIX"})
report = {
    "type": "object",
    "required": ["ok", "status", "authority", "settlement", "sources"],
    "properties": {
        "ok": {"type": "boolean"},
        "error": enum(*["E_" + code for code in report_codes]),
        "sources": arr(obj(planHash=h, id=i, status=review_status), True),
        "reviews": arr(obj(planHash=h, id=i, reviewer=t, scope=t, method=t, evidence=h)),
        **{k: review_status for k in ("authority", "settlement", "supplyEvidence", "authorization",
                                      "fulfillment", "concurrentAcceptance")},
        "continuity": const("unchecked"),
        "openingEvidence": arr(obj(chain=ref("chain"), unit=ref("unit"), committed=u, attributed=u, unattributed=u)),
        "sharedPositions": arr(obj(at=u,index=u,planHashes={**arr(h),"minItems":2,"uniqueItems":True}),True),
        "status": enum("matched", "linked", "integrity", "unavailable", "unsupported",
                       "limit", "rejected", "disagreement", "inconsistent", "usage"),
        "comparison": enum("matched", "disagreement"),
        "entry": enum("none", "uncommitted", "partial", "committed"),
        "parentHashes": {**arr(h, True), "uniqueItems": True},
        "unlistedEvidence": arr(obj(planHash=h, awarded=p), True),
        "ancestry": enum("unchecked", "incomplete", "verified"),
        "planWarnings": arr(plan_warning, True),
        "unmergedSubjects": warning_subjects,
        "winnersOnly": const(True),
        "undated": const(True),
        "uncheckedUnits": unchecked,
        "failedLink": obj(planHash=h, id=i, parentHash=h,
                          reason=enum("cycle", "missing", "rejected", "result", "unit")),
        "successorSources": warning_subjects,
        **{key + "Hash": h for key in ("plan", "result", "book", "receipt", "journal", "supplied")},
        **{key: {"type": "integer", "minimum": 0} for key in ("parents", "unused")},
    },
    "allOf": [
        {"if": {"properties": {"status": enum("matched", "linked")}},
         "then": {"properties": {"ok": const(True)}},
         "else": {"properties": {"ok": const(False)}}},
        {"if": {"properties": {"status": enum("rejected", "inconsistent")}},
         "then": {"required": ["error"]}},
        {"if": {"properties": {"status": const("matched")}},
         "then": {"required": ["comparison"], "properties": {"comparison": const("matched")}}},
    ],
}
report["allOf"].extend([
    {"if": {"required": ["error"]},
     "then": {"if": {"required": ["supplyEvidence"]},
              "then": {"properties": {"error": enum(*["E_" + k for k in book_codes if k != "PREFIX"])},
                       "not": {"required": ["bookHash"]}},
              "else": {"if": {"required": ["authorization"]},
                       "then": {"properties": {"error": enum(*["E_" + k for k in codes + ["LINK", "CLAIM"]])},
                                "not": {"required": ["journalHash"]}},
                       "else": {"properties": {"error": enum(*["E_" + k for k in codes])},
                                "if": {"not": {"properties": {"status": const("inconsistent")}}},
                                "then": {"not": {"anyOf": [{"required": [k]} for k in ("planHash", "resultHash")]}}}}}},
    {"if": {"properties": {"status": const("disagreement")}},
     "then": {"oneOf": [{"required": ["failedLink"]},
                        {"required": ["comparison"], "properties": {"comparison": const("disagreement")}}]}},
    {"if": {"properties": {"status": const("integrity")}},
     "then": {"not": {"required": ["comparison"]}}},
    {"if": {"required": ["comparison", "ancestry"], "properties": {"status": const("limit")},
            "not": {"required": ["authorization"]}},
     "then": {"properties": {"ancestry": const("incomplete")}}},
    {"if": {"required": ["comparison"], "properties": {"status": const("unsupported")}},
     "then": {"required": ["ancestry"], "not": {"required": ["authorization"]},
              "properties": {"comparison": const("matched"), "ancestry": const("incomplete")}}},
    {"if": {"properties": {"comparison": const("disagreement")}, "required": ["comparison"]},
     "then": {"properties": {"status": enum("disagreement", "rejected")}}},
    {"if": {"required": ["comparison"], "properties": {"status": const("unavailable")}},
     "then": {"required": ["failedLink"]}},
    {"if": {"properties": {"status": const("rejected")},
            "anyOf": [{"required": ["supplyEvidence"]}, {"required": ["authorization"]}]},
     "then": {"required": ["comparison"]}},
    {"if": {"required": ["failedLink"]},
     "then": {"required": ["planHash", "resultHash", "ancestry"],
              "properties": {"ancestry": const("incomplete"), "comparison": const("matched")},
              "not": {"anyOf": [{"required": [k]} for k in ("parentHashes", "supplyEvidence", "authorization")]},
              "if": {"properties": {"failedLink": {"properties": {"reason": const("missing")}}}},
              "then": {"properties": {"status": const("unavailable")}},
              "else": {"properties": {"status": const("disagreement")}}}},
    {"if": {"required": ["ancestry"],
            "properties": {"ancestry": const("incomplete"), "status": enum("disagreement", "unavailable")}},
     "then": {"required": ["failedLink"]}},
    {"if": {"properties": {"status": const("inconsistent")}},
     "then": {"required": ["planHash", "resultHash", "parentHashes", "parents", "unused", "sharedPositions"],
              "properties": {"error": enum("E_BINDING", "E_RECORD")}}},
    {"if": {"anyOf": [{"required": [k]} for k in ("parentHashes", "parents", "unused")]},
     "then": {"required": ["planHash", "resultHash", "parentHashes", "parents", "unused",
                           "sharedPositions", "planWarnings"],
              "not": {"anyOf": [{"required": [k]} for k in ("supplyEvidence", "authorization")]}}},
    {"if": {"anyOf": [{"required": [k]} for k in ("planWarnings", "sharedPositions", "entry")]},
     "then": {"oneOf": [{"required": ["bookHash"]}, {"required": ["parentHashes"]}]}},
    {"if": {"anyOf": [{"required": [k]} for k in ("openingEvidence", "unlistedEvidence")]},
     "then": {"required": ["bookHash"]}},
    {"if": {"required": ["parents"], "properties": {"parents": const(0)}},
     "then": {"not": {"required": ["ancestry"]}, "properties": {"parentHashes": {"maxItems": 0},
                                                               "entry": const("none")}}},
    {"if": {"required": ["parents"], "properties": {"parents": {"minimum": 1}}},
     "then": {"required": ["ancestry"], "properties": {"parentHashes": {"minItems": 1},
                                                       "entry": {"not": const("none")}},
              "if": {"properties": {"ok": const(True)}},
              "then": {"properties": {"ancestry": const("verified")}},
              "else": {"properties": {"ancestry": const("incomplete")}}}},
    {"if":{"anyOf":[{"required":[k]} for k in ("bookHash","supplyEvidence")]},
     "then":{"required":["concurrentAcceptance","supplyEvidence"]}},
    {"if":{"anyOf":[{"required":[k]} for k in ("journalHash","authorization","fulfillment")]},
     "then":{"required":["concurrentAcceptance","authorization","fulfillment"],
             "not": {"required": ["supplyEvidence"]}, "properties": {"ancestry": const("unchecked")}}},
    {"if": {"anyOf": [{"required": [k]} for k in ("winnersOnly", "undated", "successorSources", "unmergedSubjects", "uncheckedUnits")]},
     "then": {"required": ["planHash", "resultHash"],
              "not": {"anyOf": [{"required": [k]} for k in ("supplyEvidence", "authorization")]}}},
    {"if": {"properties": {"status": const("linked")}},
     "then": {"required": ["planHash", "resultHash", "parents", "parentHashes", "unused", "entry"],
              "not": {"required": ["comparison"]}}},
    {"if": {"required": ["ancestry"]},
     "then": {"required": ["planHash", "resultHash"], "not": {"required": ["supplyEvidence"]}}},
    {"if": {"required": ["ancestry"], "properties": {"ancestry": const("verified")}},
     "then": {"required": ["parentHashes", "entry"], "properties": {"ok": const(True)}}},
    {"if": {"required": ["ancestry"], "properties": {"ancestry": const("incomplete")}},
     "then": {"properties": {"ok": const(False)}}},
    {"if": {"properties": {"status": enum("matched", "disagreement")}},
     "then": {"oneOf": [
         {"required": ["planHash", "resultHash"],
          "not": {"anyOf": [{"required": [key]} for key in (
              "journalHash", "bookHash", "receiptHash", "supplyEvidence", "authorization", "fulfillment")]}},
         {"required": ["planHash", "resultHash", "journalHash", "receiptHash"],
          "not": {"anyOf": [{"required": [key]} for key in ("bookHash", "supplyEvidence")]}},
         {"required": ["bookHash", "receiptHash"],
          "not": {"anyOf": [{"required": [key]} for key in (
              "planHash", "resultHash", "journalHash", "authorization", "fulfillment")]}}
     ]}},
    {"if": {"properties": {"status": const("matched")}, "required": ["bookHash"]},
     "then": {"required": ["unlistedEvidence", "openingEvidence", "sharedPositions", "entry", "planWarnings", "continuity"]},
     "else": {"not": {"required": ["continuity"]}}},
    {"if": {"properties": {"status": const("matched")}, "required": ["parentHashes"]},
     "then": {"required": ["parents", "unused", "entry"]}}
])
report["dependentRequired"] = {
    "planHash": ["resultHash"], "resultHash": ["planHash"],
    "bookHash": ["receiptHash"], "journalHash": ["planHash", "resultHash", "receiptHash"],
}
report["allOf"].extend([
    {"if": {"required": ["receiptHash"]},
     "then": {"oneOf": [{"required": ["bookHash"]}, {"required": ["journalHash"]}]}},
    {"if": {"required": ["bookHash"]},
     "then": {"not": {"required": ["planHash"]}}},
    {"if": {"anyOf": [{"properties": {"status": enum("matched", "linked", "inconsistent", "disagreement")}},
                      {"required": ["failedLink"]}, {"required": ["comparison"], "not": {"required": ["error"]}}]},
     "then": {"properties": {"sources": {"minItems": 1}}}},
])
# Replacement verification reports the joint scope of books and claims.
joint = ["authority", "settlement", "supplyEvidence", "concurrentAcceptance", "authorization", "fulfillment"]
hashes = ["previousHash", "bookHash", "receiptHash"]
joint_report = {
    "type": "object", "required": ["ok", "status", "sources", *joint],
    "properties": {
        **{k: report["properties"][k] for k in ["ok", "sources", "comparison", "suppliedHash", "reviews", *joint]},
        **dict.fromkeys(hashes, h),
        "status": enum("usage", "unavailable", "integrity", "limit", "unsupported", "rejected", "matched", "disagreement"),
        "error": enum(*["E_" + k for k in replacement_codes]),
    },
    "allOf": [
        *report["allOf"][:3],
        {"if": {"anyOf": [{"required": [k]} for k in hashes] +
                [{"properties": {"status": enum("matched", "disagreement")}}]},
         "then": {"required": hashes, "not": {"required": ["error"]}, "properties": {"sources": {"minItems": 1}}},
         "else": {"properties": {"sources": {"maxItems": 0}}}},
        {"if": {"properties": {"status": enum("matched", "disagreement", "rejected")}},
         "then": {"required": ["comparison"]}, "else": {"not": {"required": ["comparison"]}}},
    ],
}
for branch in (report, joint_report):
    branch["allOf"].extend([
        {"if": {"properties": {"status": enum("matched", "linked", "disagreement", "usage")}},
         "then": {"not": {"required": ["error"]}}},
        {"if": {"properties": {"status": const("usage")}},
         "then": {"properties": {"sources": {"maxItems": 0}},
                  "not": {"anyOf": [{"required": [k]} for k in (
                      "comparison", "planHash", "bookHash", "previousHash", "receiptHash", "resultHash", "journalHash")]}}},
        {"if": {"properties": {"sources": {"contains": {"properties": {
            "status": enum("partial", "matched within scope", "contradicted")}}}}},
         "then": {"required": ["reviews"]}, "else": {"not": {"required": ["reviews"]}}},
        {"if": {"required": ["suppliedHash"]},
         "then": {"required": ["comparison"], "properties": {"comparison": const("disagreement")}}},
    ])
# A reader can add local diagnostics. Keep fields defined for other
# commands out of the replacement response, including ancestry and entry.
joint_report["not"] = {"anyOf": [{"required": [k]} for k in sorted(
    report["properties"].keys() - joint_report["properties"].keys())]}
report["not"] = {"required": ["previousHash"]}
report = anyof(report, joint_report)
write("verification", doc("Janus WD23 verification report", {**common, **{k: defs[k] for k in ("text", "network", "decimals", "currency", "unit", "chain")}}, report))


def policy_schemas():
    # Keep each document self-contained for validators without a network resolver.
    def emit(name, definitions, shape):
        data = doc("Janus WD42 policy " + name, definitions, shape)
        data["$comment"] = (
            "Structural checks only. Apply the original byte, reference, accounting, "
            "execution and error precedence rules in POLICY.md."
        )
        write("policy-" + name, data)

    def rows(item, lo=0, hi=None):
        shape = arr(item, empty=not lo)
        if hi is not None:
            shape["maxItems"] = hi
        return shape

    def names(hi):
        return {**rows(ref("id"), hi=hi), "uniqueItems": True}

    version = const("2.0-wd42")
    identifier = pat("[a-z][a-z0-9-]{0,47}")
    common = {"id": identifier, "n": pat("0|[1-9][0-9]{0,17}"), "p": pat("[1-9][0-9]{0,17}")}
    ident, n, p = ref("id"), ref("n"), ref("p")
    orders = ("listed", "least", "rotation", "waiting", "losses", "credit")
    resource = obj(id=ident, kind=enum("right", "seat", "duty"), precision=pat("[0-9]|1[0-8]"),
                   capacity=n, limit=n)
    resource["if"] = {"properties": {"kind": const("seat")}}
    resource["then"] = {"properties": {"precision": const("0")}}
    share_step = obj(
        opt=("guarantee",), id=ident, op=const("share"), resource=ident, cap=n,
        method=enum("hamilton", "dhondt", "webster"), order=enum(*orders),
        carry=enum("none", "unused"), guarantee=p,
        rows=rows(obj(person=ident, weight=p, min=n, max=n), hi=10000),
    )
    fund_step = obj(
        id=ident, op=const("fund"), resource=ident, mode=enum("greedy", "count", "score", "priority"),
        order=enum(*orders, "score", "ratio"),
        rows=rows(obj(person=ident, score=n, min=p,
                      items=rows(obj(resource=ident, amount=p), 1, 32)), hi=10000),
        quotas=rows(obj(group=ident, measure=enum("people", "units"), min=n, max=n), hi=512),
    )
    fund_step["if"] = {"properties": {"mode": const("greedy")}}
    fund_step["then"] = {"properties": {"quotas": {"items": {"properties": {"min": const("0")}}}}}
    match_step = obj(
        id=ident, op=const("match"), mode=enum("deferred", "serial"),
        rows=rows(obj(person=ident, choices=names(32)), hi=10000),
        places=rows(obj(resource=ident, priority=names(10000)), hi=32),
    )
    queue_step = obj(
        id=ident, op=const("queue"), resource=ident, start=n, until=n, ttl=p,
        pools=rows(obj(id=ident, seats=p, order=enum(*orders), first=names(10000),
                       fallback=names(10000), release=n, conditional=enum("yes", "no"))),
        events=rows(obj(at=n, person=ident, action=enum("qualify", "accept", "decline", "withdraw"))),
    )
    # A queue stands alone. Leave aggregate work bounds to the execution layer.
    steps = anyof(rows(anyof(ref("share"), ref("fund"), ref("match")), 1, 64),
                  rows(ref("queue"), 1, 1))
    plan = obj(
        janus=version, id=ident, round=p, resources=rows(resource, 1, 32),
        groups=rows(obj(id=ident, parents=names(256)), hi=256),
        people=rows(obj(id=ident, groups=names(256)), 1, 10000),
        history=rows(obj(person=ident, resource=ident, round=p, received=n, used=n), hi=100000),
        steps=steps,
    )
    shapes = {**common, "share": share_step, "fund": fund_step, "match": match_step, "queue": queue_step}
    emit("plan", shapes, plan)

    def command(name, *args):
        return {"type": "array", "prefixItems": [const(name), *args],
                "minItems": len(args) + 1, "items": False}

    # The candidate receipt is arbitrary JSON, even when it cannot possibly match.
    plan_ref = ref("plan")
    emit("request", {**shapes, "plan": plan}, anyof(
        command("run", plan_ref), command("verify", plan_ref, {}),
        command("explain", plan_ref, ident), command("compare", plan_ref, plan_ref),
        command("extend", plan_ref, plan_ref),
    ))

    states = ("pending", "ready", "accepted", "declined", "withdrawn", "expired")
    reasons = ("ceiling", "unfunded", "filled", "partial", "capacity", "full", "excluded",
               "assigned", "unmatched", "waiting", "inactive", *states)
    digest, count = ref("hash"), ref("count")
    output = {
        "id": identifier, "hash": pat("[0-9a-f]{64}"), "count": pat("0|[1-9][0-9]*"),
        "decision": obj(step=ident, person=ident, rank=count, reason=enum(*reasons),
                        awards=rows(obj(resource=ident, amount=pat("[1-9][0-9]*")), hi=32)),
        "transition": obj(at=count, pool=ident, person=ident, state=enum(*states)),
    }
    decisions, log = rows(ref("decision")), rows(ref("transition"))
    receipt = obj(janus=version, planHash=digest, decisions=decisions, log=log,
                  balances=rows(obj(resource=ident, awarded=count, held=count, unused=count), 1, 32))
    explanation = obj(planHash=digest, person=ident, decisions=decisions, log=log,
                      context=rows(obj(step=ident, applicants=count, selected=count, ahead=count)))
    comparison = obj(beforeHash=digest, afterHash=digest,
                     changes=rows(obj(person=ident, resource=ident, before=count, after=count)))
    codes = ("E_USAGE", "E_IO", "E_JSON", "E_SCHEMA", "E_VERSION", "E_UNSUPPORTED", "E_LIMIT",
             "E_INFEASIBLE", "E_EVENT", "E_REF", "E_SCOPE", "E_PREFIX")
    emit("response", output, anyof(
        receipt, explanation, comparison, obj(status=enum("matched", "disagreement")),
        obj(error=enum(*codes)), obj(status=const("exhausted")),
    ))


policy_schemas()

if checking:
    stale = set(base.glob("*.schema.json")) - generated
    if stale:
        raise SystemExit("Unexpected schemas: " + ", ".join(sorted(p.name for p in stale)))
    print(len(generated), "generated schemas match")

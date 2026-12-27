"""Janus WD7 declared source, CSV and deferred routing tools. Offline only."""

import csv
import io
import json
import re
import sys
from hashlib import sha256
from pathlib import Path

from replay import (
    MAX,
    VERSION,
    Reject,
    digest,
    evaluate,
    in_domain,
    need,
    parse,
    unique,
    validator,
)

JOURNAL = validator("journal")
CLAIMS = validator("claim-result")
IMPORT = validator("import")


def format_for(chain):
    if re.fullmatch("6529:[a-f0-9]{64}", chain):
        return r"(?!0{64})[a-f0-9]{64}"
    if re.fullmatch("external:(?!0{64})[a-f0-9]{64}", chain):
        return r"x:(?!0{64})[a-f0-9]{64}"
    need(re.fullmatch("[1-9][0-9]{0,77}", chain) and int(chain) <= MAX, "CSV")
    return r"0x(?!0{40})[a-f0-9]{40}"


def decode(kind, chain, data):
    need(isinstance(chain, str) and isinstance(data, (bytes, bytearray)), "CSV")
    need(kind in ("set", "list", "scores"), "CSV")
    pattern = format_for(chain)
    try:
        text = data.decode("utf8")
        need(not text.startswith("\ufeff") and not re.search(r"\r(?!\n)", text), "CSV")
        # A quote in a bare field or a quoted multiline value can never
        # match any legal header, address or numeric field.
        reader = csv.reader(io.StringIO(text, newline=""), strict=True)
        header = ["address", "value"] if kind == "scores" else ["address"]
        need(next(reader, None) == header, "CSV")
        rows = []
        keys = []
        for row in reader:
            need(len(row) == len(header) and re.fullmatch(pattern, row[0]), "CSV")
            keys.append(row[0])
            if kind == "scores":
                need(
                    re.fullmatch(r"0|[1-9][0-9]{0,77}", row[1]) and int(row[1]) <= MAX,
                    "CSV",
                )
                rows.append({"address": row[0], "value": row[1]})
            else:
                rows.append(row[0])
    except (UnicodeError, csv.Error) as exc:
        raise Reject("E_CSV") from exc
    unique(keys)
    return {"evidence": sha256(data).hexdigest(), "rows": rows}


def import_csv(kind, chain, data):
    try:
        return decode(kind, chain, data)
    except Reject as exc:
        return {"error": str(exc)}


def verify_csv(raw, name, data):
    result = evaluate(raw)
    if "error" in result:
        return result
    try:
        table = next((x for x in parse(raw)["inputs"] if x["id"] == name), None)
        need(table and table.get("snapshot", {}).get("kind") == "csv", "REF")
        snap = table["snapshot"]
        record = decode(table["kind"], snap["chain"], data)
        need(
            record == {"evidence": snap["evidence"], "rows": table["rows"]}, "EVIDENCE"
        )
        return record
    except Reject as exc:
        return {"error": str(exc)}


def route(plan, result, journal):
    if isinstance(journal, dict) and "janus" in journal:
        need(journal["janus"] == VERSION, "VERSION")
    need(JOURNAL.is_valid(journal))
    policy = plan["claim"]
    rows = journal["claims"]
    for row in rows:
        need(in_domain(row["subject"], plan["chain"]))
        need(in_domain(row["address"], policy["chain"]))
        need(int(row["at"]) <= MAX)
    pins = {
        "janus": VERSION,
        "planHash": result["planHash"],
        "resultHash": digest(result),
    }
    need(all(journal[k] == v for k, v in pins.items()), "LINK")

    def pair(r):
        return r["phase"], r["subject"]

    unique([pair(r) for r in rows])
    unique([r["evidence"] for r in rows])
    remaining = {(r["phase"], r["recipient"]): r for r in result["allocations"]}
    routes = []
    last = int(policy["opens"])
    for row in rows:
        at = int(row["at"])
        need(last <= at < int(policy["until"]) and pair(row) in remaining, "CLAIM")
        last = at
        routes.append({**row, "amount": remaining.pop(pair(row))["amount"]})
    return {
        **pins,
        "journalHash": digest(journal),
        "routes": routes,
        "unclaimed": list(remaining.values()),
    }


def claims(raw, data, prior=None):
    result = evaluate(raw)
    if "error" in result:
        return result
    try:
        plan = parse(raw)
        need("claim" in plan, "REF")
        doc = parse(data)
        receipt = route(plan, result, doc)
        if prior is not None:
            old = parse(prior)
            route(plan, result, old)
            n = len(old["claims"])
            need(
                n < len(doc["claims"]) and old["claims"] == doc["claims"][:n], "PREFIX"
            )
        return receipt
    except Reject as exc:
        return {"error": str(exc)}


def verify_claims(raw, data, supplied):
    r = claims(raw, data)
    try:
        expected=parse(supplied)
    except Reject:
        return dict(ok=False,status="integrity")
    cmp="matched" if expected==r else "disagreement"
    if "error" in r:
        return dict(ok=False,status="rejected",comparison=cmp,**r)
    return {
        "ok": cmp=="matched", "status":cmp,"comparison":cmp,
        "planHash": r["planHash"],
        "resultHash": r["resultHash"],
        "journalHash": r["journalHash"],
        "receiptHash": digest(r),
        "authority": "unchecked",
        "settlement": "unchecked",
    }


def main(args):
    def read(k):
        return Path(args[k]).read_bytes()

    match args:
        case ["csv", kind, chain, _]:
            result = import_csv(kind, chain, read(3))
        case ["check-csv", _, name, _]:
            result = verify_csv(read(1), name, read(3))
        case ["claims", _, _]:
            result = claims(read(1), read(2))
        case ["extend-claims", _, _, _]:
            result = claims(read(1), read(3), read(2))
        case ["verify-claims", _, _, _]:
            return verify_claims(read(1), read(2), read(3))
        case _:
            raise SystemExit(
                "Use csv KIND CHAIN FILE | check-csv PLAN ID FILE | claims PLAN JOURNAL | extend-claims PLAN OLD NEW | verify-claims PLAN JOURNAL RECEIPT"
            )
    (IMPORT if "csv" in args[0] else CLAIMS).validate(result)
    return result


if __name__ == "__main__":
    try:
        response = main(sys.argv[1:])
    except OSError:
        response = {"ok": False, "status": "unavailable"}
    print(json.dumps(response, indent=2))
    sys.exit(int("error" in response or response.get("ok") is False))

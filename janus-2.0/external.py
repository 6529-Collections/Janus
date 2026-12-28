"""Janus WD23 declared source, CSV and deferred routing tools. Offline only."""

import csv
import io
import json
import re
import sys
from hashlib import sha256
from pathlib import Path

from replay import (
    read_document,
    MAX, source_rows, review_scope,
    Usage, Integrity, compare_receipt, content, pin_options, pinned,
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
        record = decode(table["kind"], snap["chain"], content(data))
        need(
            record == {"evidence": snap["evidence"], "rows": table["rows"]}, "EVIDENCE"
        )
        return dict(record, planHash=result["planHash"], id=name)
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


def claims(raw, data, prior=None, *, note=None):
    result = evaluate(raw)
    if "error" in result:
        return result
    try:
        if note is not None:
            note(result)
        plan = parse(raw)
        need("claim" in plan, "REF")
        doc = parse(content(data))
        receipt = route(plan, result, doc)
        if prior is not None:
            old = parse(content(prior))
            route(plan, result, old)
            n = len(old["claims"])
            need(
                n < len(doc["claims"]) and old["claims"] == doc["claims"][:n], "PREFIX"
            )
        return receipt
    except Reject as exc:
        return {"error": str(exc)}


def verify_claims(raw, data, supplied, *, plan_hash=None, result_hash=None,
                  journal_hash=None, receipt_hash=None):
    result = _verified(raw, data, supplied, plan_hash, result_hash, journal_hash, receipt_hash)
    return review_scope("claims", **result)


def _verified(raw, data, supplied, plan_hash, result_hash, journal_hash, receipt_hash):
    fields = {}

    def note(result):
        actual = digest(result)
        fields.update(planHash=result["planHash"], resultHash=actual)
        plan = parse(body)
        if any(x["kind"] == "record" for x in plan["inputs"]):
            fields["ancestry"] = "unchecked"
        fields["sources"] = source_rows([plan])
        if result_hash is not None and actual != result_hash:
            raise Integrity

    try:
        body = pinned(raw, plan_hash)
        result = claims(body, lambda: pinned(data, journal_hash), note=note)
        prepared = fields.copy()
        if "error" not in result:
            prepared["journalHash"] = result["journalHash"]
        return compare_receipt(result, supplied, receipt_hash, **prepared)
    except (RecursionError, MemoryError):
        return dict(ok=False, status="limit", **fields)
    except (Integrity, Reject):
        return dict(ok=False, status="integrity", **fields)
    except OSError:
        return dict(ok=False, status="unavailable", **fields)


def main(args):
    if args[:1] == ["verify-claims"]:
        try:
            return review_scope("claims", **_main(args))
        except Usage:
            return review_scope("claims", ok=False, status="usage")
    counts = {"claims": 3, "extend-claims": 4, "csv": 4, "check-csv": 4}
    if not args or len(args) != counts.get(args[0]) or any(a.startswith("--") for a in args):
        return dict(ok=False, status="usage")
    return _main(args)


def _main(args):
    if args[:1] == ["verify-claims"] and (len(args) < 4 or any(v.startswith("--") for v in args[1:4])):
        return dict(ok=False, status="usage")

    def read(k):
        return read_document(args[k])

    match args:
        case ["csv", kind, chain, _]:
            try:
                need(kind in ("set", "list", "scores"), "CSV")
                format_for(chain)
                result = import_csv(kind, chain, read(3))
            except Reject as exc:
                result = {"error": str(exc)}
        case ["check-csv", _, name, _]:
            result = verify_csv(read(1), name, lambda: read(3))
        case ["claims", _, _]:
            result = claims(read(1), lambda: read(2))
        case ["extend-claims", _, _, _]:
            result = claims(read(1), lambda: read(3), lambda: read(2))
        case ["verify-claims", _, _, _, *options]:
            pins = pin_options(options, ("plan", "result", "journal", "receipt"))
            return verify_claims(lambda: read(1), lambda: read(2), lambda: read(3), **pins)
        case _:
            raise SystemExit(
                "Use csv KIND CHAIN FILE | check-csv PLAN ID FILE | claims PLAN JOURNAL | extend-claims PLAN OLD NEW | verify-claims PLAN JOURNAL RECEIPT"
            )
    (IMPORT if "csv" in args[0] else CLAIMS).validate(result)
    return result


if __name__ == "__main__":
    try:
        response = main(sys.argv[1:])
    except (RecursionError, MemoryError):
        response = dict(ok=False, status="limit")
    except Usage:
        response = dict(ok=False, status="usage")
    except OSError:
        response = {"ok": False, "status": "unavailable"}
    print(json.dumps(response, indent=2))
    sys.exit(int("error" in response or response.get("ok") is False))

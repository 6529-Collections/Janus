"""Offline shared inventory check for Janus WD10. No on-chain writes or reservations."""

import json
import sys
from collections import defaultdict
from pathlib import Path

from replay import (
    MAX, review_scope, source_rows,
    Integrity, compare_receipt, content, pin_options, pinned,
    VERSION,
    Reject,
    binding_key,
    check_decisions, check_views,
    digest,
    evaluate,
    external,
    native,
    need,
    parse,
    unique,
    validator,
    view_key,
    wallet_at,
)

BOOK = validator("book")
RECEIPT = validator("book-result")


def identity(chain, unit):
    """An asset cannot acquire a second balance by changing its display scale."""
    k = unit["kind"]
    return (
        chain,
        k,
        *(
            unit[field]
            for field in (
                "id",
                "contract",
                "tokenId",
                "assetId",
                "workId",
                "classIndex",
                "serial",
            )
            if field in unit
        ),
    )


def check_stock(row):
    chain, unit = row["chain"], row["unit"]
    kind = unit["kind"]
    values = [
        row["committed"],
        row["capacity"],
        *(unit[k] for k in ("tokenId", "serial", "classIndex") if k in unit),
    ]
    need(all(len(v) <= 78 for v in values), "STOCK")
    need(
        native(chain) or external(chain) or (len(chain) <= 78 and int(chain) <= MAX),
        "STOCK",
    )
    if kind not in ("spot", "right"):
        need(not external(chain), "STOCK")
        need(native(chain) == (kind in ("coin6529", "nft6529")), "STOCK")
    limit = MAX
    if kind in ("erc721", "erc1155"):
        need(int(unit["tokenId"]) <= MAX, "STOCK")
    if kind == "erc721":
        limit = 1
    elif kind == "coin6529":
        need(int(unit["decimals"]) <= 18, "STOCK")
        limit = 2**128 - 1
    elif kind == "nft6529":
        need(int(unit["classIndex"]) <= 255 and int(unit["serial"]) < 2**64, "STOCK")
        limit = 1 if unit["serial"] != "0" else 2**64 - 1
    need(int(row["committed"]) <= int(row["capacity"]) <= limit, "STOCK")


def check_unit_family(chain, unit, seen):
    if "contract" in unit:
        group = (chain, unit["contract"])
        value = unit["kind"]
    elif unit["kind"] == "nft6529":
        group = (chain, unit["workId"], unit["classIndex"])
        value = unit["serial"] == "0"
    else:
        return
    need(seen.setdefault(group, value) == value, "ASSET")


def links(plan, known):
    sources = set()
    for x in plan["inputs"]:
        if x["kind"] == "record":
            key = x["result"]["planHash"]
            need(key in known and known[key] == x["result"], "LINK")
            sources.add(key)
    return sources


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


def position(d):
    return int(d["at"]), int(d.get("index", "0"))


def replay_book(book, *, charged=None, unlisted=None, report=None):
    if isinstance(book, dict) and "janus" in book:
        need(book["janus"] == VERSION, "VERSION")
    need(BOOK.is_valid(book))
    if "opening" in book:
        need(all(len(value) <= 78 for value in book["opening"].values()))
    cutoff = position(book["opening"]) if "opening" in book else None
    if cutoff is not None:
        need(max(cutoff) <= MAX)
    for item in book["inventory"]:
        check_stock(item)
    stocks = {identity(v["chain"], v["unit"]): v for v in book["inventory"]}
    need(len(stocks) == len(book["inventory"]), "DUPLICATE")
    documents = book["evidence"] + book["plans"]
    hashes = []
    seen = {}
    for x in book["inventory"]:
        check_unit_family(x["chain"], x["unit"], seen)
    known = {}
    for p in documents:
        r = evaluate(json.dumps(p, ensure_ascii=False).encode("utf8"))
        need("error" not in r, "PLAN")
        k = r["planHash"]
        hashes.append(k)
        known[k] = r
    unique(hashes)
    # Each evidence node inherits the latest active position it depends on.
    n=len(book["evidence"])
    active=hashes[n:]
    positions={key:i for i,key in enumerate(hashes)}
    latest={key:positions[key] for key in active}
    used=set()
    for j,(key,p) in enumerate(zip(hashes,documents)):
        deps=links(p,known)
        used.update(deps)
        need(deps<=latest.keys(),"LINK")
        last=max((latest[k] for k in deps),default=-1)
        if j<n:
            latest[key]=last
        else:
            need(last<j,"LINK")
    need(set(hashes[:n])<=used,"LINK")
    check_views(documents)
    joint_bindings(book["plans"])
    check_decisions(documents)
    citations = {x["result"]["planHash"]: position(x) for p in documents
                 for x in p["inputs"] if x["kind"] == "record"}
    imported = defaultdict(int)
    invalid = cutoff is not None and any(
        "decision" not in p or position(p["decision"]) <= cutoff for p in book["plans"]
    )
    for k, p in zip(hashes, book["evidence"]):
        check_unit_family(p["chain"], p["unit"], seen)
        key = identity(p["chain"], p["unit"])
        amount = sum(int(a["amount"]) for a in known[k]["allocations"])
        if key in stocks:
            need(p["unit"] == stocks[key]["unit"], "ASSET")
            if amount:
                invalid |= cutoff is None or latest[k] >= 0 or citations[k] > cutoff
                if charged is not None:
                    charged.add(k)
                imported[key] += amount
        elif amount and unlisted is not None:
            unlisted.append(dict(planHash=k, awarded=str(amount)))
    need(
        not invalid and all(
            amount <= int(stocks[key]["committed"]) for key, amount in imported.items()
        ),
        "COMMITTED",
    )
    entries = []
    totals = dict.fromkeys(stocks, 0)
    for k, p in zip(active, book["plans"]):
        r = known[k]
        key = identity(p["chain"], p["unit"])
        check_unit_family(p["chain"], p["unit"], seen)
        need(key in stocks, "UNLISTED")
        need(p["unit"] == stocks[key]["unit"], "ASSET")
        amount = sum(int(a["amount"]) for a in r["allocations"])
        totals[key] += amount
        entries.append({"planHash": k, "resultHash": digest(r), "awarded": str(amount)})
    if report is not None:
        report["sources"] = source_rows(documents)
        report["openingEvidence"] = [
            dict(committed=s["committed"], attributed=str(imported[key]),
                 unattributed=str(int(s["committed"]) - imported[key]))
            for key, s in stocks.items()
        ]
        positions = defaultdict(list)
        for plan, key in zip(documents, hashes, strict=True):
            if "decision" in plan:
                positions[position(plan["decision"])].append(key)
        report["sharedPositions"] = [
            dict(at=str(at), index=str(index), planHashes=sorted(keys))
            for (at, index), keys in sorted(positions.items()) if len(keys) > 1
        ]
    balances = []
    for key, stock in stocks.items():
        left = int(stock["capacity"]) - int(stock["committed"]) - totals[key]
        need(left >= 0, "INVENTORY")
        balances.append({**stock, "awarded": str(totals[key]), "remaining": str(left)})
    return {
        "janus": VERSION,
        "bookHash": digest(book),
        "entries": entries,
        "balances": balances,
    }


def check(raw, previous=None, *, unlisted=None, report=None):
    try:
        book = parse(raw)
        charged = set()
        result = replay_book(book, charged=charged, unlisted=unlisted, report=report)
        if previous is not None:
            old = parse(content(previous))
            previous_charges = set()
            replay_book(old, charged=previous_charges)
            need(old.get("opening") == book.get("opening") and charged == previous_charges, "PREFIX")
            for key in ("id", "source", "inventory"):
                need(book[key] == old[key], "PREFIX")
            for key in ("plans", "evidence"):
                need(book[key][: len(old[key])] == old[key], "PREFIX")
            need(len(book["plans"]) > len(old["plans"]), "PREFIX")
            # Imported evidence must never replace a previous debit.
        return result
    except Reject as e:
        return {"error": str(e)}


def verify_receipt(raw, receipt):
    r = check(raw)
    try:
        supplied = parse(receipt)
    except Reject:
        raise ValueError("Unreadable receipt") from None
    if "error" in r or not RECEIPT.is_valid(supplied) or r != supplied:
        raise ValueError("Receipt mismatch or rejected book")
    return r


def report_book(raw, receipt, *, book_hash=None, receipt_hash=None):
    fields = _report_book(raw, receipt, book_hash, receipt_hash)
    return review_scope("book", **fields)


def _report_book(raw, receipt, book_hash, receipt_hash):
    try:
        unlisted = []
        details = {}
        result = check(pinned(raw, book_hash), unlisted=unlisted, report=details)
        fields = {} if "error" in result else {"bookHash": result["bookHash"], "unlistedEvidence": unlisted, **details}
        return compare_receipt(result, receipt, receipt_hash, **fields)
    except (RecursionError, MemoryError):
        return dict(ok=False, status="limit")
    except (Integrity, Reject):
        return dict(ok=False, status="integrity")
    except OSError:
        return dict(ok=False, status="unavailable")


def main(args):
    if args[:1] == ["--verify"] and (len(args) < 3 or any(v.startswith("--") for v in args[1:3])):
        raise ValueError("Missing document")
    if len(args) == 1 and not args[0].startswith("--"):
        r = check(Path(args[0]).read_bytes())
    elif len(args) == 3 and args[0] == "--extend" and not any(v.startswith("--") for v in args[1:]):
        r = check(Path(args[2]).read_bytes(), Path(args[1]).read_bytes)
    elif len(args) >= 3 and args[0] == "--verify":
        pins = pin_options(args[3:], ("book", "receipt"))
        r = report_book(Path(args[1]).read_bytes, Path(args[2]).read_bytes, **pins)
        print(json.dumps(r))
        sys.exit(int(not r["ok"]))
    else:
        raise ValueError("Invalid command")
    RECEIPT.validate(r)
    print(json.dumps(r, indent=2))
    sys.exit(int("error" in r))


if __name__ == "__main__":
    try:
        main(sys.argv[1:])
    except (RecursionError, MemoryError):
        print(json.dumps(dict(ok=False, status="limit")))
        sys.exit(1)
    except ValueError:
        print(json.dumps(review_scope("book", ok=False, status="usage")))
        sys.exit(2)
    except OSError:
        print(json.dumps(dict(ok=False, status="unavailable")))
        sys.exit(1)

"""Offline shared inventory check for Janus WD23. No on-chain writes or reservations."""

import json
import sys
from collections import defaultdict
from pathlib import Path

from replay import (
    read_document,
    MAX, review_scope, source_rows,
    Usage, Integrity, compare_receipt, content, pin_options, pinned,
    VERSION,
    Reject,
    check_decisions, check_views, shared_positions, entry_status,
    digest,
    evaluate,
    external,
    native,
    need,
    parse,
    unique,
    validator,
    warning_row,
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


def links(plan, known, units):
    sources = set()
    for x in plan["inputs"]:
        if x["kind"] == "record":
            key = x["result"]["planHash"]
            need(key in known and known[key] == x["result"], "LINK")
            if "expectedUnit" in x:
                need(x["expectedUnit"] == units[key], "LINK")
            sources.add(key)
    return sources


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
    for release in book.get("releases", []):
        need(int(release["amount"]) <= MAX)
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
    units = {}
    warnings = []
    n = len(book["evidence"])

    def fail(code, pointer, reason, **extra):
        if report is not None:
            report["diagnostic"] = dict(pointer=pointer, reason=reason, **extra)
        raise Reject("E_" + code)

    for index, p in enumerate(documents):
        raw = json.dumps(p, ensure_ascii=False).encode("utf8")
        details = {}
        r = evaluate(raw) if report is None else evaluate(raw, diagnostics=details)
        if "error" in r:
            pointer = f"/evidence/{index}" if index < n else f"/plans/{index - n}"
            fail("PLAN", pointer, "plan rejected", error=r["error"],
                 **{k: details[k] for k in ("diagnostic",) if k in details})
        k = r["planHash"]
        if row := warning_row(k, details):
            warnings.append(row)
        hashes.append(k)
        known[k] = r
        units[k] = p["unit"]
    unique(hashes)
    # Each evidence node inherits the latest active position it depends on.
    active=hashes[n:]
    positions={key:i for i,key in enumerate(hashes)}
    latest={key:positions[key] for key in active}
    used=set()
    for j,(key,p) in enumerate(zip(hashes,documents)):
        pointer = f"/evidence/{j}" if j < n else f"/plans/{j - n}"
        try:
            deps = links(p, known, units)
        except Reject:
            fail("LINK", pointer + "/inputs", "missing or inconsistent parent")
        used.update(deps)
        if not deps <= latest.keys():
            fail("LINK", pointer + "/inputs", "evidence references a later parent")
        last=max((latest[k] for k in deps),default=-1)
        if j<n:
            latest[key]=last
        elif last >= j:
            fail("LINK", pointer + "/inputs", "active dependency out of order")
    if "supersedes" in book:
        used.update(k for k, p in zip(hashes, book["evidence"])
                    if known[k]["allocations"] and identity(p["chain"], p["unit"]) in stocks)
    for i, key in enumerate(hashes[:n]):
        if key not in used:
            fail("LINK", f"/evidence/{i}", "unused evidence")
    times = check_views(documents, report)
    check_decisions(documents, times)
    releasable = {}
    imported = defaultdict(int)
    # Collect timing problems until asset checks have passed.
    timing = []
    for i, p in enumerate(book["plans"]):
        pointer = f"/plans/{i}/decision"
        if "decision" not in p:
            timing.append((pointer, "missing active decision"))
        elif cutoff is not None and position(p["decision"]) <= cutoff:
            timing.append((pointer, "active decision must follow opening"))
    for i, (k, p) in enumerate(zip(hashes, book["evidence"])):
        check_unit_family(p["chain"], p["unit"], seen)
        key = identity(p["chain"], p["unit"])
        amount = sum(int(a["amount"]) for a in known[k]["allocations"])
        if key in stocks:
            need(p["unit"] == stocks[key]["unit"], "ASSET")
            if amount:
                if cutoff is None:
                    timing.append(("/opening", "charged evidence needs an opening"))
                elif latest[k] >= 0:
                    timing.append((f"/evidence/{i}", "charged evidence depends on an active plan"))
                elif "decision" not in p:
                    timing.append((f"/evidence/{i}/decision", "missing charged decision"))
                elif position(p["decision"]) > cutoff:
                    timing.append((f"/evidence/{i}/decision", "charged decision after opening"))
                for row in known[k]["allocations"]:
                    releasable[k, row["phase"], row["recipient"]] = key, int(row["amount"])
                if charged is not None:
                    charged.add(k)
                imported[key] += amount
        elif amount and unlisted is not None:
            unlisted.append(dict(planHash=k, awarded=str(amount)))
    if timing:
        fail("COMMITTED", *timing[0])
    # Consume each historical row at most once. Authorization is checked separately.
    for i, release in enumerate(book.get("releases", [])):
        allocation = (release["planHash"], release["phase"], release["recipient"])
        if allocation not in releasable:
            fail("COMMITTED", f"/releases/{i}", "unknown or repeated release")
        key, original = releasable.pop(allocation)
        released = int(release["amount"])
        if released > original:
            fail("COMMITTED", f"/releases/{i}/amount", "release exceeds award")
        imported[key] -= released
    for i, (key, stock) in enumerate(stocks.items()):
        if imported[key] > int(stock["committed"]):
            fail("COMMITTED", f"/inventory/{i}/committed", "insufficient opening commitment")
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
        report["planWarnings"] = sorted(warnings, key=lambda row: row["planHash"])
        report["sources"] = source_rows(documents)
        report["openingEvidence"] = [
            dict(chain=s["chain"], unit=s["unit"], committed=s["committed"], attributed=str(imported[key]),
                 unattributed=str(int(s["committed"]) - imported[key]))
            for key, s in stocks.items()
        ]
        report["sharedPositions"] = shared_positions(documents)
        report["entry"] = entry_status(documents)
    balances = []
    for i, (key, stock) in enumerate(stocks.items()):
        left = int(stock["capacity"]) - int(stock["committed"]) - totals[key]
        if left < 0:
            fail("INVENTORY", f"/inventory/{i}", "capacity exceeded", shortfall=str(-left))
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
        if report is not None:
            if "releases" in book and "closing" not in book:
                report["missingClosing"] = True
            if "closing" in book:
                count = sum("claim" in p and digest(p) in charged for p in book["evidence"])
                if count != len(book["closing"]):
                    report["closingCountMismatch"] = True
            if "supersedes" in book and "opening" not in book:
                report["missingOpening"] = True
        if previous is not None:
            old = parse(content(previous))
            previous_charges = set()
            replay_book(old, charged=previous_charges)
            def prefix(ok, field):
                if not ok and report is not None:
                    report["diagnostic"] = dict(pointer="/" + field, reason="E_PREFIX")
                need(ok, "PREFIX")

            for field in ("supersedes", "closing", "releases"):
                prefix(old.get(field) == book.get(field), field)
            prefix(old.get("opening") == book.get("opening"), "opening")
            prefix(charged == previous_charges, "evidence")
            for key in ("id", "source", "inventory"):
                prefix(book[key] == old[key], key)
            for key in ("plans", "evidence"):
                prefix(book[key][: len(old[key])] == old[key], key)
            prefix(len(book["plans"]) > len(old["plans"]), "plans")
            if report is not None:
                high = max(position(p["decision"]) for p in old["plans"])
                earlier = [p["id"] for p in book["plans"][len(old["plans"]):]
                           if position(p["decision"]) < high]
                if earlier:
                    report["earlierDecisions"] = earlier
        return result
    except Reject as e:
        return {"error": str(e)}


def report_book(raw, receipt, *, book_hash=None, receipt_hash=None):
    fields = _report_book(raw, receipt, book_hash, receipt_hash)
    return review_scope("book", **fields)


def _report_book(raw, receipt, book_hash, receipt_hash):
    fields = {}
    try:
        unlisted = []
        details = {}
        result = check(pinned(raw, book_hash), unlisted=unlisted, report=details)
        fields = {k: details[k] for k in ("diagnostic",) if k in details} if "error" in result else {"bookHash": result["bookHash"], "unlistedEvidence": unlisted, **details}
        report = compare_receipt(result, receipt, receipt_hash, **fields)
        if report["ok"]:
            report["continuity"] = "unchecked"
        return report
    except (RecursionError, MemoryError):
        return dict(ok=False, status="limit", **fields)
    except (Integrity, Reject):
        return dict(ok=False, status="integrity")
    except OSError:
        return dict(ok=False, status="unavailable")



def handover(raw):
    book = parse(content(raw))
    details, charged = {}, set()
    receipt = replay_book(book, charged=charged, report=details)
    rows = [(digest(p), p) for p in book["evidence"] if digest(p) in charged]
    residual = [int(v["unattributed"]) for v in details["openingEvidence"]]
    return book, receipt, rows, residual


def release_index(book):
    return {(r["planHash"], r["phase"], r["recipient"]): (int(r["amount"]), r["evidence"])
            for r in book.get("releases", [])}


def opening_head(journal, opening):
    cutoff = int(opening["at"])
    return digest(dict(journal, claims=[r for r in journal["claims"] if int(r["at"]) <= cutoff]))


def carry(book_source, plan_source, journal_source):
    from external import route

    try:
        book, _, charged, _ = handover(book_source)
        raw = content(plan_source)
        result = evaluate(raw)
        if "error" in result:
            return result
        plan = parse(raw)
        owners = [h for h, p in charged if "claim" in p]
        h = result["planHash"]
        need("opening" in book and "supersedes" in book and h in owners, "REF")
        journal = parse(content(journal_source))
        receipt = route(plan, result, journal)
        need(len(book["closing"]) == len(owners)
             and opening_head(journal, book["opening"]) == book["closing"][owners.index(h)], "CLOSING")
        released = release_index(book)
        for row in receipt["routes"]:
            need((h, row["phase"], row["subject"]) not in released, "RELEASED")
        outstanding = []
        for row in receipt["unclaimed"]:
            n, _ = released.get((h, row["phase"], row["recipient"]), (0, None))
            left = int(row["amount"]) - n
            outstanding.append(dict(row, released=str(n), remaining=str(left),
                                    blockedByRelease=str(left if n else 0)))
        return dict(janus=book["janus"], bookHash=digest(book), receipt=receipt, outstanding=outstanding)
    except Reject as exc:
        return {"error": str(exc)}


def reconcile(previous, candidate, journals, *, sources=None, notices=None):
    """Check one transition against the supplied closing heads, without accepting it."""
    from external import route

    def require(condition, code, pointer, reason):
        if not condition and notices is not None:
            notices["diagnostic"] = dict(pointer=pointer, reason=reason)
        need(condition, code)

    try:
        new, receipt, attached, remaining = handover(candidate)
        old, prior, earlier, reserved = handover(previous)
        require(new.get("supersedes") == prior["bookHash"], "REPLACE", "/supersedes", "Wrong predecessor")
        require("opening" in new, "REPLACE", "/opening", "Missing cutoff")
        cutoff = position(new["opening"])
        require("opening" not in old or position(old["opening"]) < cutoff, "REPLACE", "/opening", "Cutoff did not advance")
        def scope(b):
            return [(s["chain"], s["unit"]) for s in b["inventory"]]
        require(scope(old) == scope(new), "REPLACE", "/inventory", "Changed inventory scope")
        retained = sum("claim" in p for _, p in earlier)
        active = [(r["planHash"], p) for r, p in zip(prior["entries"], old["plans"], strict=True)
                  if r["awarded"] != "0"]
        history = earlier + active
        required = sum("claim" in p for _, p in history)
        require(len(journals) == len(new["closing"]) == required, "CLOSING", "/closing",
                f"Expected {required} journals and pins, got {len(journals)} journals and {len(new['closing'])} pins")
        heads = []

        before, after = release_index(old), release_index(new)
        pins = iter(zip(journals, new["closing"], strict=True))
        present = {h for h, _ in attached}
        awards = []
        for h, plan in history:
            result = evaluate(json.dumps(plan).encode())
            routed = set()
            if "claim" in plan:
                raw, pin = next(pins)
                key_path = f"/closing/{len(heads)}"
                try:
                    journal = parse(content(raw))
                    routes = route(plan, result, journal)
                except Reject as exc:
                    if notices is not None:
                        notices["diagnostic"] = dict(pointer=key_path, reason=f"Invalid journal ({exc})")
                    raise Reject("E_CLOSING") from None
                require(routes["journalHash"] == pin, "CLOSING", key_path, "Journal digest mismatch")
                heads.append(journal)
                for row in routes["routes"]:
                    require(int(row["at"]) <= cutoff[0], "CLOSING", key_path, "Route after cutoff")
                    routed.add((row["phase"], row["subject"]))
            for row in result["allocations"]:
                key = h, row["phase"], row["recipient"]
                a, auth = before.get(key, (0, None))
                b, new_auth = after.get(key, (0, None))
                sent = key[1:] in routed
                state = "released" if b else "carried"
                if h not in present:
                    state = "missing"
                elif sent and (a or b):
                    state = "routedConflict"
                # A new cumulative amount needs new authorization. The same
                # amount preserves the earlier digest, including absence.
                elif b < a or ((a == b) != (auth == new_auth)):
                    state = "revisionConflict"
                carried = int(row["amount"]) - b if h in present else 0
                awards.append(dict(row, planHash=h, before=str(a), after=str(b),
                                   routed=sent, carried=str(carried), state=state,
                                   blockedByRelease=str(carried) if state == "released" and "claim" in plan else "0"))
        if "supersedes" in old:
            require("opening" in old and len(old["closing"]) == retained, "CLOSING", "/closing", "Invalid prior closing count or cutoff")
            for i, (head, pin) in enumerate(zip(heads[:retained], old["closing"], strict=True)):
                require(opening_head(head, old["opening"]) == pin, "CLOSING",
                        f"/closing/{i}", "Changed journal prefix")
        if sources is not None:
            plans = {digest(p): p for b in (old, new) for p in b["evidence"] + b["plans"]}
            sources.extend(source_rows(plans.values()))
        lineage = [k for k, _ in attached] == [k for k, _ in history]
        reserves = all(x >= y for x, y in zip(remaining, reserved, strict=True))
        capacities = [dict(chain=a["chain"], unit=a["unit"], capacityBefore=a["capacity"],
                           capacityAfter=b["capacity"])
                      for a, b in zip(old["inventory"], new["inventory"], strict=True)]
        ok = lineage and reserves and all(r["state"] in ("carried", "released") for r in awards)
        return dict(janus=VERSION, previousHash=prior["bookHash"], bookHash=receipt["bookHash"],
                    lineage=lineage, reserves=reserves, awards=awards, capacities=capacities,
                    status="reconciled" if ok else "disagreement")
    except Reject as exc:
        return {"error": str(exc)}


def document(path):
    return lambda: read_document(path)


def replace(old, new, *journals, notices=None):
    return reconcile(document(old), document(new), [document(p) for p in journals], notices=notices)


def verify_replacement(args, *, notices=None):
    fields = review_scope("replacement")
    try:
        split = next((i for i, s in enumerate(args) if s.startswith("--")), len(args))
        if split < 3:
            raise Usage("Missing document")
        pins = pin_options(args[split:], ("previous", "book", "receipt"))
        old, new, published, *journals = map(document, args[:split])
        result = reconcile(lambda: pinned(old, pins.get("previous_hash")),
                           lambda: pinned(new, pins.get("book_hash")), journals,
                           sources=fields["sources"], notices=notices)
        if notices is not None:
            notices.update(handover_notices(result))
        if "error" not in result:
            fields.update(previousHash=result["previousHash"], bookHash=result["bookHash"])
        report = compare_receipt(result, published, pins.get("receipt_hash"), **fields)
        if report["ok"] and result["status"] == "disagreement":
            report.update(ok=False, status="disagreement")
        return report
    except (Usage, Integrity, OSError, RecursionError, MemoryError) as exc:
        status = ("usage" if isinstance(exc, Usage) else "integrity" if isinstance(exc, Integrity)
                  else "unavailable" if isinstance(exc, OSError) else "limit")
        return dict(fields, status=status, ok=False)


def handover_notices(result):
    alerts = {}
    if any(int(row["blockedByRelease"]) for key in ("awards", "outstanding") for row in result.get(key, [])):
        alerts["blockedByRelease"] = True
    if any(row["capacityBefore"] != row["capacityAfter"] for row in result.get("capacities", [])):
        alerts["capacityChanged"] = True
    return alerts


def main(args):
    if args[:1] == ["--verify-replacement"]:
        notices = {}
        result = verify_replacement(args[1:], notices=notices)
        if notices:
            print(json.dumps(notices), file=sys.stderr)
        print(json.dumps(result))
        sys.exit(int(not result["ok"]))
    if args and args[0] in ("--carry", "--replace"):
        count_ok = len(args) == 4 if args[0] == "--carry" else len(args) >= 3
        if not count_ok or any(v.startswith("--") for v in args[1:]):
            print(json.dumps(dict(ok=False, status="usage")))
            sys.exit(2)
        alerts = {}
        if args[0] == "--carry":
            result = carry(*map(document, args[1:]))
        else:
            result = replace(*args[1:], notices=alerts)
            validator("replacement").validate(result)
        alerts.update(handover_notices(result))
        if alerts:
            print(json.dumps(alerts), file=sys.stderr)
        print(json.dumps(result, indent=2))
        sys.exit(int("error" in result or result.get("status") == "disagreement"))
    if args[:1] == ["--verify"] and (len(args) < 3 or any(v.startswith("--") for v in args[1:3])):
        raise Usage("Missing document")
    details = {}
    if len(args) == 1 and not args[0].startswith("--"):
        r = check(read_document(args[0]), report=details)
    elif len(args) == 3 and args[0] == "--extend" and not any(v.startswith("--") for v in args[1:]):
        r = check(read_document(args[2]), lambda: read_document(args[1]), report=details)
        if "earlierDecisions" in details:
            print(json.dumps({"earlierDecisions": details["earlierDecisions"]}), file=sys.stderr)
    elif len(args) >= 3 and args[0] == "--verify":
        pins = pin_options(args[3:], ("book", "receipt"))
        r = report_book(lambda: read_document(args[1]), lambda: read_document(args[2]), **pins)
        print(json.dumps(r))
        sys.exit(int(not r["ok"]))
    else:
        raise Usage("Invalid command")
    if "error" in r and "diagnostic" in details:
        print(json.dumps(details["diagnostic"]), file=sys.stderr)
    if "error" not in r:
        notices = {k: details[k] for k in ("missingClosing", "missingOpening", "closingCountMismatch", "csvConflicts") if k in details}
        if notices:
            print(json.dumps(notices), file=sys.stderr)
    RECEIPT.validate(r)
    print(json.dumps(r, indent=2))
    sys.exit(int("error" in r))


if __name__ == "__main__":
    try:
        main(sys.argv[1:])
    except (RecursionError, MemoryError):
        print(json.dumps(dict(ok=False, status="limit")))
        sys.exit(1)
    except Usage:
        usage = dict(ok=False, status="usage")
        print(json.dumps(review_scope("book", **usage) if sys.argv[1:2] == ["--verify"] else usage))
        sys.exit(2)
    except OSError:
        print(json.dumps(dict(ok=False, status="unavailable")))
        sys.exit(1)

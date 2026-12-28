"""Janus 2.0 WD23 single-command and JSON Lines interfaces."""
import json
import sys

from engine import Allocation, Inputs, plan_warnings
from external import check_csv, claims, extend_claims, import_csv
from identity import bindings, decisions, entry_status, shared
from inventory import Book
from wire import position, uint, Reject, Stop, digest, parse, read, records, require

COMMANDS = {"digest": 1, "commit-seeds": 1, "carry": 3, "check-seeds": 2, "verify-replacement": 3, "plan": 1, "book": 1, "extend": 2, "csv": 3, "check-csv": 3,
            "claims": 2, "extend-claims": 3, "verify": 2, "verify-book": 2, "verify-claims": 3}
PINS = {"verify-replacement": ("previous", "book", "receipt"),
        "verify": ("plan", "result"), "verify-book": ("book", "receipt"),
        "verify-claims": ("plan", "result", "journal", "receipt")}
LIMIT_ERRORS = (RecursionError, OverflowError, MemoryError)


def check_usage(ok):
    if not ok:
        raise Stop("usage")


def options(cmd, args):
    if cmd == "replace":
        check_usage(len(args) >= 2 and all(not p.startswith("--") for p in args))
        return args, {}, None
    check_usage(cmd in COMMANDS)
    pool = None
    if "--links" in args:
        check_usage(cmd == "verify")
        i = args.index("--links")
        args, pool = args[:i], args[i+1:]
        check_usage(all(not p.startswith("--") for p in pool))
    i = next((i for i, v in enumerate(args) if v.startswith("--")), len(args))
    check_usage((cmd == "verify-replacement" and i >= 3) or (cmd == "check-seeds" and i == 3)
                or i == COMMANDS[cmd] or (i == 1 and pool is not None))
    docs = args[:i]
    pins = {}
    allowed = {"--" + key + "-hash": key for key in PINS.get(cmd, ())}
    while i < len(args):
        flag = args[i]
        check_usage(flag in allowed and i+1 < len(args) and not args[i+1].startswith("--"))
        pins[allowed.pop(flag)] = args[i+1]
        i += 2
    return docs, pins, pool


def check_pin(actual, pin):
    if pin is not None and actual != pin:
        raise Stop("integrity")


def load(path, pin=None, publication=False):
    try:
        obj = parse(read(path))
    except Reject:
        if pin is not None or publication:
            raise Stop("integrity") from None
        raise
    if pin is not None:
        check_pin(digest(obj), pin)
    return obj


def book_notices(book):
    notices = {}
    if "releases" in book.doc and "closing" not in book.doc:
        notices["missingClosing"] = True
    if "supersedes" in book.doc and "opening" not in book.doc:
        notices["missingOpening"] = True
    if "closing" in book.doc:
        expected = sum(c.hash in book.charged and "claim" in c.p for c in book.contexts)
        if len(book.doc["closing"]) != expected:
            notices["closingCountMismatch"] = True
    return notices


def execute(cmd, docs, notices=None):
    if cmd == "csv":
        return import_csv(*docs)
    if cmd == "book":
        book = Book(load(docs[0]))
        if notices is not None:
            notices.update(book_notices(book))
        return book.receipt
    if cmd == "carry":
        current = Book(load(docs[0]))
        return current.carry(Allocation(load(docs[1])), docs[2])
    if cmd == "replace":
        candidate = Book(load(docs[1]))
        return candidate.replace(Book(load(docs[0])), docs[2:])
    if cmd == "extend":
        candidate = Book(load(docs[1]))
        old = Book(load(docs[0]))
        receipt = candidate.extend(old)
        if notices is not None:
            notices.update(book_notices(candidate))
            last = max(position(plan["decision"]) for plan in old.doc["plans"])
            added = candidate.doc["plans"][len(old.doc["plans"]):]
            earlier = [p["id"] for p in added if position(p["decision"]) < last]
            if earlier:
                notices["earlierDecisions"] = earlier
        return receipt
    if cmd == "digest":
        value = digest(load(docs[0]))
        require(value is not None, "E_DIGEST")
        return {"digest": value}
    plan = (Inputs if cmd == "commit-seeds" else Allocation)(load(docs[0]))
    if cmd in ("commit-seeds", "check-seeds"):
        untimed = set()
        ids = []
        projected = []
        for operation in plan.p["steps"]:
            item = operation.copy()
            seed = "seed" if item["op"] == "draw" else "tieSeed"
            if seed in item:
                ids.append(item["id"])
                item[seed] = "0" * 64
            projected.append(item)
        def check_seed(ok, reason):
            if not ok:
                if notices is not None:
                    notices["reason"] = reason
                raise Reject("E_SEED")

        check_seed(ids, "The plan has no seeded steps.")
        if notices is not None:
            if "decision" in plan.p and "claim" in plan.p:
                gap = int(plan.p["claim"]["opens"]) - int(plan.p["decision"]["at"])
                if gap < 3:
                    notices["claimOpensTooEarly"] = True
            if len(ids) > 1:
                notices["classifySeeds"] = ids
            dependencies = {}
            used = set()
            for step in plan.p["steps"]:
                names = [step.get(k) for k in ("from", "input", "weights", "quantities")]
                for key in ("sources", "remove"):
                    names.extend(step.get(key, []))
                for key in ("args", "by", "groups"):
                    names.extend(row.get("input") for row in step.get(key, []))
                dependencies[step["id"]] = names
                if step["op"] in ("grant", "split"):
                    used.add(step["id"])
            for name in reversed(dependencies):
                if name in used:
                    used.update(dependencies[name])
            if skipped := [key for key in ids if key not in used]:
                notices["noAwardPath"] = skipped
            untimed = [r["id"] for r in plan.p["inputs"] if r["kind"] not in ("record", "history")
                       and not (r["kind"] == "bindings" and any(item["changes"] for item in r["rows"]))
                       and "blockTime" not in r.get("state", r.get("snapshot", {}))
                       and "at" not in r.get("snapshot", {})]
            if untimed:
                notices["untimedInputs"] = untimed
                untimed = set(untimed)
        projection = dict(plan.p, steps=projected)
        commitment = digest(projection)
        if cmd == "commit-seeds":
            if notices is not None:
                notices["seedOutcomes"] = "unchecked"
                if "decision" not in plan.p:
                    notices["undated"] = True
            return dict(janus=plan.p["janus"], projection=projection, commitment=commitment, steps=ids)
        check_seed(commitment == docs[1], "The commitment does not match.")
        if notices is not None:
            zeros = [s["id"] for s in plan.p["steps"] if s.get("seed", s.get("tieSeed")) == "0" * 64]
            if zeros:
                notices["zeroSeed"] = zeros
        receipt = dict(janus=plan.p["janus"], planHash=plan.hash, commitment=docs[1], steps=ids)
        if len(docs) == 3:
            check_seed("decision" in plan.p, "Missing decision time.")
            try:
                event = uint(docs[2])
            except Reject:
                check_seed(False, "Invalid event time.")
            check_seed(event <= int(plan.p["decision"]["at"]), "The supplied event second exceeds the decision second. After the evidence cutoff, verify every source. An unresolved source takes precedence over cancellation.")
            if notices is not None:
                if event == int(plan.p["decision"]["at"]):
                    notices["eventSharesDecisionSecond"] = True
                for row in plan.p["inputs"]:
                    snapshot = row.get("snapshot", {})
                    cutoff = max(int(row.get("state", snapshot).get("blockTime", "0")),
                                 int(snapshot.get("at", "0")), int(row.get("end", "0")) if row["kind"] == "history" else 0,
                                 int(row.get("at", "0")) if row["kind"] == "record" else 0)
                    if row["kind"] == "bindings":
                        for wallet in row["rows"]:
                            for change in wallet["changes"]:
                                cutoff = max(cutoff, int(change["at"]))
                    if event < cutoff:
                        notices["eventBeforeInputs"] = True
                    if event == cutoff and row["id"] not in untimed:
                        notices["eventSharesInputSecond"] = True
            receipt["eventAt"] = docs[2]
        return receipt
    if cmd == "plan":
        if notices is not None:
            notices.update(plan.warnings())
        return plan.result
    if cmd == "check-csv":
        return check_csv(plan, *docs[1:])
    require("claim" in plan.p, "E_REF")
    candidate = load(docs[-1])
    receipt = claims(plan, candidate)
    if cmd == "extend-claims":
        extend_claims(plan, candidate, load(docs[1]))
    return receipt


def scope(cmd):
    report = {"sources": [], "authority": "unchecked", "settlement": "unchecked"}
    if cmd in ("verify-book", "verify-replacement"):
        report.update(supplyEvidence="unchecked", concurrentAcceptance="unchecked")
    if cmd in ("verify-claims", "verify-replacement"):
        report.update(authorization="unchecked", fulfillment="unchecked", concurrentAcceptance="unchecked")
    return report


def sources(contexts):
    return [{"planHash": ctx.hash, "id": name, "status": "unchecked"}
            for ctx in sorted(contexts, key=lambda c: c.hash) for name in sorted(ctx.inputs)]


def link_check(root, paths, report):
    candidates = {}
    incomplete = False
    for path in paths:
        try:
            p = load(path)
            if isinstance(p, dict):
                h = digest(p)
                if h:
                    candidates[h] = p
        except Stop as e:
            incomplete |= str(e) == "limit"
        except LIMIT_ERRORS:
            incomplete = True
        except Reject:
            pass

    def fail(reason):
        report["failedLink"] = {"id": t["id"], "planHash": current, "parentHash": h, "reason": reason}
        raise Stop("unavailable" if reason == "missing" else "disagreement")

    reached = {root.hash: root}
    stack = [(root.hash, records(root.p))]
    visiting = {root.hash}
    while stack:
        current, edges = stack[-1]
        t = next(edges, None)
        if t is None:
            visiting.remove(current)
            stack.pop()
            continue
        h = t["result"]["planHash"]
        if h in visiting:
            fail("cycle")
        if h not in candidates:
            if incomplete:
                raise Stop("limit")
            fail("missing")
        parent = reached.get(h)
        if parent is None:
            try:
                parent = Allocation(candidates[h])
            except Reject:
                fail("rejected")
        if t["result"] != parent.result:
            fail("result")
        if t.get("expectedUnit", parent.p["unit"]) != parent.p["unit"]:
            fail("unit")
        if h not in reached:
            reached[h] = parent
            visiting.add(h)
            stack.append((h, records(parent.p)))

    parents = sorted(reached.keys() - {root.hash})
    contexts = list(reached.values())
    report.update(parentHashes=parents, parents=len(parents), unused=len(paths)-len(parents),
                  sources=sources(contexts), sharedPositions=shared(contexts),
                  planWarnings=plan_warnings(contexts))
    try:
        bounds = bindings([ctx.p for ctx in contexts])
        decisions(contexts, bounds)
    except Reject as e:
        report["error"] = str(e)
        raise Stop("inconsistent") from None
    report["entry"] = entry_status(contexts)


def verify(cmd, docs, pins, pool, report, notices=None):
    links_only = len(docs) == 1
    book_mode = cmd == "verify-book"
    claim_mode = cmd == "verify-claims"
    try:
        if cmd == "verify-replacement":
            new = Book(load(docs[1], pins.get("book")))
            old = Book(load(docs[0], pins.get("previous")))
            expected = new.replace(old, docs[3:])
            if notices is not None:
                handover_notices(expected, notices)
            all_plans = {p.hash: p for p in old.contexts + new.contexts}
            report.update(previousHash=expected["previousHash"], bookHash=expected["bookHash"],
                          receiptHash=digest(expected), sources=sources(all_plans.values()))
        elif book_mode:
            book = Book(load(docs[0], pins.get("book")))
            expected = book.receipt
            report.update(book_notices(book))
            report.update(bookHash=expected["bookHash"], receiptHash=digest(expected))
            report["sources"] = sources(book.contexts)
        else:
            plan = Allocation(load(docs[0], pins.get("plan")))
            expected = plan.result
            report.update(planHash=plan.hash, resultHash=plan.result_hash)
            if plan.entrants:
                report["ancestry"] = "unchecked"
            report["sources"] = sources([plan])
            if claim_mode:
                check_pin(plan.result_hash, pins.get("result"))
                require("claim" in plan.p, "E_REF")
                expected = claims(plan, load(docs[1], pins.get("journal")))
                report.update(journalHash=expected["journalHash"], receiptHash=digest(expected))
            else:
                report.update(plan.warnings())
    except Reject as e:
        report["error"] = str(e)
        expected = {"error": str(e)}
    if not links_only:
        supplied = load(docs[2 if cmd == "verify-replacement" else -1], pins.get("result" if cmd == "verify" else "receipt"), True)
        if expected == supplied:
            report["comparison"] = "matched"
        else:
            report["comparison"] = "disagreement"
            h = digest(supplied)
            if h:
                report["suppliedHash"] = h
    if "error" in report:
        raise Stop("rejected")
    if report.get("comparison") == "disagreement" or expected.get("status") == "disagreement":
        raise Stop("disagreement")
    if links_only:
        check_pin(plan.result_hash, pins.get("result"))
    if pool is not None:
        if plan.entrants:
            report["ancestry"] = "incomplete"
        link_check(plan, pool, report)
        if plan.entrants:
            report["ancestry"] = "verified"
    if book_mode:
        report.update(book.details(), continuity="unchecked")
    return dict(report, ok=True, status="linked" if links_only else "matched")


def request(argv, notices=None):
    cmd = argv[0] if isinstance(argv, list) and argv and isinstance(argv[0], str) else ""
    report = scope(cmd) if cmd in PINS else {}
    try:
        check_usage(isinstance(argv, list) and all(isinstance(a, str) for a in argv))
        docs, pins, pool = options(cmd, argv[1:])
        if cmd in PINS:
            return verify(cmd, docs, pins, pool, report, notices)
        return execute(cmd, docs, notices)
    except Stop as e:
        return dict(report, ok=False, status=str(e))
    except Reject as e:
        return {"error": str(e)}
    except LIMIT_ERRORS:
        return dict(report, ok=False, status="limit")


def emit(obj):
    print(json.dumps(obj, ensure_ascii=True, separators=(",", ":")), flush=True)


def handover_notices(response, notices):
    if any(int(r["blockedByRelease"]) for r in response.get("awards", response.get("outstanding", []))):
        notices["blockedByRelease"] = True
    if any(r["capacityBefore"] != r["capacityAfter"] for r in response.get("capacities", [])):
        notices["capacityChanged"] = True


def main(argv):
    if argv == ["batch"]:
        for line in sys.stdin.buffer:
            try:
                emit(request(parse(line, batch=True)))
            except Reject:
                emit({"ok": False, "status": "usage"})
            except LIMIT_ERRORS:
                emit({"ok": False, "status": "limit"})
        return 0
    notices = {}
    response = request(argv, notices)
    if argv[:1] in (["replace"], ["carry"]):
        handover_notices(response, notices)
    if notices:
        print(json.dumps(notices), file=sys.stderr)
    emit(response)
    return int("error" in response or not response.get("ok", True) or response.get("status") == "disagreement")


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

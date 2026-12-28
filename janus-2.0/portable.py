"""Portable WD23 command line and JSON Lines transport for the reference reader."""
import json
import sys

import external
import inventory
import replay


def reference(argv, *, notices=None):
    if not isinstance(argv, list) or not argv or not isinstance(argv[0], str):
        return {"ok": False, "status": "usage"}
    mode, *args = argv
    if not all(isinstance(a, str) for a in args):
        scope = {"verify": "plan", "verify-claims": "claims", "verify-book": "book",
                 "verify-replacement": "replacement"}.get(mode)
        if scope:
            return replay.review_scope(scope, ok=False, status="usage")
        return {"ok": False, "status": "usage"}
    try:
        if mode == "verify" and (len(args) < 2 or args[0].startswith("--")):
            return replay.review_scope(ok=False, status="usage")
        if mode in ("plan", "book", "extend"):
            if len(args) != (2 if mode == "extend" else 1) or any(a.startswith("--") for a in args):
                return {"ok": False, "status": "usage"}
        if mode == "plan":
            return replay.evaluate(replay.read_document(args[0]), diagnostics=notices)
        if mode in ("digest", "commit-seeds"):
            if len(args) != 1 or args[0].startswith("--"):
                return {"ok": False, "status": "usage"}
            raw = replay.read_document(args[0])
            result = replay.digest_document(raw) if mode == "digest" else replay.commit_seeds(raw, diagnostics=notices)
            if notices is not None:
                notices.update(replay.commitment_notices(result))
            return result
        if mode == "book":
            return inventory.check(replay.read_document(args[0]), report=notices)
        if mode in ("carry", "replace", "check-seeds"):
            n = {"carry": (3,), "check-seeds": (2, 3)}.get(mode)
            if (len(args) < 2 or (n and len(args) not in n) or any(v.startswith("--") for v in args)):
                return {"ok": False, "status": "usage"}
        if mode == "verify-replacement":
            return inventory.verify_replacement(args, notices=notices)
        if mode == "carry":
            return inventory.carry(*map(inventory.document, args))
        if mode == "check-seeds":
            return replay.check_seeds(replay.read_document(args[0]), *args[1:], diagnostics=notices)
        if mode == "replace":
            return inventory.replace(*args, notices=notices)
        if mode == "extend":
            return inventory.check(replay.read_document(args[1]), lambda: replay.read_document(args[0]), report=notices)
        if mode == "verify":
            only = args[1].startswith("--")
            return replay.verification(args[0], None if only else args[1],
                                       args[1:] if only else args[2:])
        if mode == "verify-book":
            if len(args) < 2 or any(a.startswith("--") for a in args[:2]):
                return replay.review_scope("book", ok=False, status="usage")
            pins = replay.pin_options(args[2:], ("book", "receipt"))
            return inventory.report_book(lambda: replay.read_document(args[0]),
                                         lambda: replay.read_document(args[1]), **pins)
        return external.main(argv)
    except replay.Usage:
        if mode == "verify-book":
            return replay.review_scope("book", ok=False, status="usage")
        return {"ok": False, "status": "usage"}
    except (RecursionError, MemoryError):
        return {"ok": False, "status": "limit"}
    except OSError:
        return {"ok": False, "status": "unavailable"}


def batch():
    for line in sys.stdin.buffer:
        try:
            request = replay.parse(line, batch=True)
        except replay.Reject:
            request = None
        except (RecursionError, MemoryError):
            result = {"ok": False, "status": "limit"}
            print(json.dumps(result, separators=(",", ":")), flush=True)
            continue
        print(json.dumps(reference(request), separators=(",", ":")), flush=True)


if __name__ == "__main__":
    if sys.argv[1:] == ["batch"]:
        batch()
    else:
        notices = {}
        result = reference(sys.argv[1:], notices=notices)
        if sys.argv[1:2] in (["book"], ["extend"]):
            notices = {k: notices[k] for k in ("missingClosing", "missingOpening", "closingCountMismatch", "earlierDecisions", "csvConflicts",
                                               "diagnostic") if k in notices}
        if sys.argv[1:2] in (["carry"], ["replace"]):
            notices.update(inventory.handover_notices(result))
        if notices:
            print(json.dumps(notices), file=sys.stderr)
        print(json.dumps(result))
        sys.exit(int("error" in result or result.get("ok") is False or result.get("status") == "disagreement"))

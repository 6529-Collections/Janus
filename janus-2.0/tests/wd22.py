"""WD22 verification modes, malformed command scope and inventory admission."""
from copy import deepcopy
from itertools import permutations

import replay
from wd15 import ROOT, encoded, load


def pins():
    p, r = "vectors/consolation.plan.json", "vectors/consolation.result.json"
    link = ["--links", "vectors/holder-roster.plan.json"]
    old, new = "books/festival.book.json", "books/linked-release.book.json"
    festival = "vectors/festival.plan.json"
    journal = "external/festival-1.journal.json"
    claims = "external/festival-1.receipt.json"
    handover = "books/linked-release.replacement.json"
    seen = {}

    def add(mode, docs, keys, files, tail=(), status="matched"):
        options = [("--" + key + "-hash", replay.digest(load(path)))
                   for key, path in zip(keys.split(), files, strict=True)]
        prefix = (mode, *(str(ROOT / path) for path in docs))
        suffix = tuple(str(ROOT / a) if a.endswith(".json") else a for a in tail)
        for size in range(len(options) + 1):
            for seq in permutations(options, size):
                args = tuple(item for pair in seq for item in pair)
                seen[prefix + args + suffix] = status
                if args:
                    seen[prefix + args[:-1] + suffix] = "usage"
                    seen[prefix + args + args[:2] + suffix] = "usage"
                seen[prefix + args + ("--other-hash", "f"*64) + suffix] = "usage"

    add("verify", [p, r], "plan result", [p, r])
    add("verify", [p], "plan result", [p, r], link, "linked")
    add("verify", [p], "plan result", [p, r], status="usage")
    add("verify", [p, r], "plan result", [p, r], link)
    book = [old, "books/festival.receipt.json"]
    add("verify-book", book, "book receipt", book)
    add("verify-claims", [festival, journal, claims], "plan result journal receipt",
        [festival, "vectors/festival.result.json", journal, claims])
    add("verify-replacement", [old, new, handover, journal], "previous book receipt", [old, new, handover])
    assert len(seen) == 410
    for cmd, status in seen.items():
        yield list(cmd), status


def invalid():
    for mode in ("verify", "verify-book", "verify-claims", "verify-replacement"):
        for bad in (None, False, 7, [], {}):
            yield [mode, bad]
            yield [mode, "missing", "--plan-hash", bad]
    yield ["verify", "missing", "--plan-hash", "0"*64]
    yield ["verify", str(ROOT / "vectors/consolation.plan.json"), "--result-hash", "0"*64]
    for mode, minimum in (("plan", 1), ("digest", 1), ("commit-seeds", 1), ("check-seeds", 2),
                          ("book", 1), ("extend", 2), ("replace", 2), ("carry", 3),
                          ("csv", 3), ("check-csv", 3), ("claims", 2), ("extend-claims", 3),
                          ("verify", 2), ("verify-book", 2), ("verify-claims", 3),
                          ("verify-replacement", 3)):
        for size in range(minimum):
            yield [mode] + ["missing"] * size
        for slot in range(minimum + 1):
            yield [mode] + ["missing"] * slot + ["--unknown"] + ["missing"] * (minimum - slot)


def requests(directory, reference):
    count = 0
    for cmd, wanted in (*pins(), *((args, "usage") for args in invalid())):
        result = reference(cmd)
        assert result.get("status") == wanted, (cmd, wanted, result)
        if wanted == "usage":
            assert result["ok"] is False
            if cmd[0].startswith("verify"):
                fields = {"authority", "settlement"}
                if cmd[0] != "verify":
                    fields.add("concurrentAcceptance")
                if cmd[0] in ("verify-book", "verify-replacement"):
                    fields.add("supplyEvidence")
                if cmd[0] in ("verify-claims", "verify-replacement"):
                    fields.update(("authorization", "fulfillment"))
                assert result["sources"] == [] and all(result[k] == "unchecked" for k in fields)
        count += 1
        yield f"argument-{count}", cmd, result

    def issue(name, mode, *docs):
        cmd = [mode]
        for i, doc in enumerate(docs):
            path = directory / f"{name}-{i}.json"
            path.write_bytes(encoded(doc))
            cmd.append(str(path))
        return name, cmd, reference(cmd)

    old = load("books/full.book.json")
    for slot in (0, 1):
        for empty in (False, True):
            before = deepcopy(old)
            active = before["plans"][slot]
            if empty:
                active["inputs"][0]["rows"] = []
            del active["decision"]
            name = f"active-{slot}-{empty}"
            assert "allocations" in replay.evaluate(encoded(active))
            case = issue(name, "book", before)
            assert case[2] == {"error": "E_COMMITTED"}
            yield case
            before["inventory"][0]["capacity"] = "10"
            case = issue(name + "-short", "book", before)
            assert case[2] == {"error": "E_COMMITTED"}
            yield case
    # The original 90 awards and the 10 external commitments survive replacement.
    new = deepcopy(old)
    new.update(id="next", supersedes=replay.digest(old), closing=[], opening=dict(at="3", index="0"),
               evidence=old["plans"])
    new["inventory"][0]["committed"] = "100"
    new["plans"] = new["plans"][:1]
    new["plans"][0].update(id="later", decision=dict(at="4", index="0"))
    new["plans"][0]["inputs"][0]["rows"] = []
    case = issue("full-successor", "replace", old, new)
    assert case[2].get("status") == "reconciled", case[2]
    assert sum(int(row["carried"]) for row in case[2]["awards"]) == 90
    yield case

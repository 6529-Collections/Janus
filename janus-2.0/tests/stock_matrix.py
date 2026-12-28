"""Exercise the two-ticket releases and cross-plan timestamps against independent oracles."""
from copy import deepcopy
from itertools import product
from pathlib import Path
import sys
import tempfile

from interop import batch, reference
from wd15 import encoded, load


def matrix():
    b = load("books/linked-release.book.json")
    award = b["releases"][0]
    record = next(t for t in b["plans"][0]["inputs"] if t["kind"] == "record")
    addresses = [row["recipient"] for row in record["result"]["allocations"]]
    for x, y, committed, capacity in product(range(4), range(4), range(6), range(8)):
        candidate = deepcopy(b)
        candidate["inventory"][0].update(capacity=str(capacity), committed=str(committed))
        parts = [dict(award, recipient=person, amount=str(n)) for person, n in zip(addresses, [x, y]) if n]
        if parts:
            candidate["releases"] = parts
        else:
            del candidate["releases"]
        if committed > capacity:
            expected = "E_STOCK"
        elif x > 2 or y > 2 or committed + x + y < 4:
            expected = "E_COMMITTED"
        elif capacity - committed < 2:
            expected = "E_INVENTORY"
        else:
            expected = capacity - committed - 2
        yield candidate, expected

    for left, right in product((None, "0", "4", "5", "6"), repeat=2):
        p = load("vectors/holder-roster.plan.json")
        q = dict(deepcopy(p), id="copy")
        for plan, stamp in ((p, left), (q, right)):
            at = plan["inputs"][0]["snapshot"]
            if stamp is None:
                at.pop("blockTime")
            else:
                at["blockTime"] = stamp
        candidate = dict(janus=p["janus"], id="clock", source="Trial", plans=[p, q], evidence=[],
                         inventory=[dict(unit=p["unit"], chain="1", capacity="4", committed="0")])
        if "6" in (left, right):
            expected = "E_PLAN"
        elif None not in (left, right) and left != right:
            expected = "E_BINDING"
        else:
            expected = 0
        yield candidate, expected


def main(readers):
    with tempfile.TemporaryDirectory() as folder:
        commands, results = [], []
        for i, (book, expected) in enumerate(matrix()):
            path = Path(folder) / f"{i}.json"
            path.write_bytes(encoded(book))
            cmd = ["book", str(path)]
            got = reference(cmd)
            if isinstance(expected, int):
                assert got["balances"][0]["remaining"] == str(expected), i
            else:
                assert got == {"error": expected}, (i, expected, got)
            commands.append(cmd)
            results.append(got)
        assert len(commands) == 793
        for reader in readers:
            actual = batch(Path(reader).resolve(), commands)
            for i, (a, b) in enumerate(zip(actual, results, strict=True)):
                assert a == b, (i, a, b)
            print(reader, len(actual), "receipts and errors agree")


if __name__ == "__main__":
    if not __debug__ or len(sys.argv) < 2:
        raise SystemExit("Run with assertions and at least one additional reader")
    main(sys.argv[1:])

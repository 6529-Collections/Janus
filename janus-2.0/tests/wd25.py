"""Cover issuance warnings, incomplete handovers, delivery rows and event positions."""
import json
from pathlib import Path
import subprocess
import sys

import inventory
import replay
from wd15 import encoded, load

ROOT = Path(__file__).resolve().parents[1]


def notices(cmd, expected, key, value):
    ref = {"plan": ["replay.py"], "book": ["inventory.py"],
           "commit-seeds": ["replay.py", "--commit-seeds"]}
    for prefix in (ref[cmd[0]], ["independent/reader.py", cmd[0]], ["portable.py", cmd[0]]):
        p = subprocess.run([sys.executable, "-B", *prefix, *cmd[1:]], cwd=ROOT,
                           stdin=subprocess.DEVNULL, capture_output=True, check=True, timeout=30)
        assert json.loads(p.stdout) == expected
        assert json.loads(p.stderr)[key] == value


def requests(directory, reference):
    def store(name, data):
        path = directory / f"wd25-{name}.json"
        path.write_bytes(encoded(data))
        return str(path)

    from formal.cases import output_cases
    for name, plan in output_cases():
        cmd = ["plan", store(name, plan)]
        expected = reference(cmd)
        if name == "crossed-wallets":
            assert expected["deliveries"] == plan["delivery"][1::-1]
        else:
            assert [v["id"] for v in expected["matches"]] == ["seats", "again"]
        yield name, cmd, expected

    for name, wins in (("internal-transfer", 1), ("brief-interruption", 0)):
        cmd = ["plan", str(ROOT / f"vectors/{name}.plan.json")]
        expected = reference(cmd)
        assert len(expected["allocations"]) == wins
        yield name, cmd, expected

    draw = load("vectors/dated-draw.plan.json")
    del draw["decision"]
    undated = store("undated", draw)
    cmd = ["commit-seeds", undated]
    committed = reference(cmd)
    notices(cmd, committed, "undated", True)
    yield "undated", cmd, committed
    yield "timed", ["check-seeds", undated, committed["commitment"], "4"], {"error": "E_SEED"}
    draw["steps"][1]["seed"] = "bad"
    malformed = store("malformed", draw)
    for mode in ("commit-seeds", "plan"):
        yield "malformed", [mode, malformed], {"error": "E_SCHEMA"}

    for name, key in (("linked-selection", "undated"), ("winners-roster", "winnersOnly")):
        cmd = ["plan", str(ROOT / f"vectors/{name}.plan.json")]
        notices(cmd, reference(cmd), key, True)

    book = load("books/linked-release.book.json")
    del book["supersedes"], book["closing"]
    orphan = store("no-closing", book)
    full = load("books/full.book.json")
    full.update(supersedes="0" * 64, closing=[])
    missing = store("no-opening", full)
    for path, key in ((orphan, "missingClosing"), (missing, "missingOpening")):
        cmd = ["book", path]
        receipt = reference(cmd)
        assert "balances" in receipt
        notices(cmd, receipt, key, True)
        yield key, cmd, receipt
        cmd = ["verify-book", path, store(key, receipt)]
        expected = reference(cmd)
        assert expected["continuity"] == "unchecked"
        yield key, cmd, expected
    old = str(ROOT / "books/festival.book.json")
    plan = str(ROOT / "vectors/festival.plan.json")
    journal = str(ROOT / "external/festival-2.journal.json")
    yield "no-anchor", ["carry", orphan, plan, journal], {"error": "E_REF"}
    yield "no-opening", ["replace", old, missing], {"error": "E_REPLACE"}

    book = load("books/full.book.json")
    book["inventory"][0]["capacity"] = "99"
    details = {}
    assert inventory.check(encoded(book), report=details) == {"error": "E_INVENTORY"}
    assert details["diagnostic"]["shortfall"] == "1" and details["diagnostic"]["pointer"] == "/inventory/0"
    for key, code, pointer in [("from", "E_REF", "/steps/0"), ("amount", "E_SCHEMA", "/steps/0")]:
        plan = load("vectors/shared-delegate.plan.json")
        plan["steps"][0][key] = "missing"
        details = {}
        assert replay.evaluate(encoded(plan), diagnostics=details) == {"error": code}
        assert details["diagnostic"]["pointer"].startswith(pointer)

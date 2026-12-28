"""Exercise deadline scope, single-command status and handover advisories."""
import json
from pathlib import Path
import subprocess
import sys

import replay
from wd15 import encoded, load

ROOT = Path(__file__).resolve().parents[1]


def requests(directory, reference):
    draw = "vectors/dated-draw.plan.json"
    digest = reference(["commit-seeds", str(ROOT / draw)])["commitment"]
    for at in ("0", "3", "4", "5", "6"):
        cmd = ["check-seeds", str(ROOT / draw), digest, at]
        expected = reference(cmd)
        if at == "6":
            assert expected == {"error": "E_SEED"}
        else:
            assert expected["eventAt"] == at
        yield "deadline-" + at, cmd, expected

    book = load("books/linked-release.book.json")
    book["closing"] = []
    path = directory / "wd26-no-heads"
    path.write_bytes(encoded(book))
    receipt = reference(["book", str(path)])
    assert "balances" in receipt
    yield "arithmetic-only", ["book", str(path)], receipt
    plan = str(ROOT / "vectors/festival.plan.json")
    head = str(ROOT / "external/festival-1.journal.json")
    yield "missing-head", ["carry", str(path), plan, head], {"error": "E_CLOSING"}
    grant = load("books/full.book.json")["plans"][0]
    del grant["budget"]
    diagnostics = {}
    assert replay.evaluate(encoded(grant), diagnostics=diagnostics) == {"error": "E_SCHEMA"}
    assert diagnostics["diagnostic"]["pointer"] == "/budget"

    # The CLI prints the portable response on stdout and local advice on stderr.
    for tool in ("replay.py", "independent/reader.py", "portable.py"):
        for at in ("3", "4", "6"):
            option = "--check-seeds" if tool == "replay.py" else "check-seeds"
            p = subprocess.run([sys.executable, "-B", tool, option, draw, digest, at],
                               stdin=subprocess.DEVNULL, cwd=ROOT, capture_output=True, timeout=30)
            assert json.loads(p.stdout) == reference(["check-seeds", str(ROOT / draw), digest, at])
            assert (p.returncode != 0) == (at == "6")
            assert json.loads(p.stderr or b"{}").get("eventBeforeInputs", False) == (at == "3")
    for tool in ("inventory.py", "independent/reader.py", "portable.py"):
        for mode, args, key in (
            ("book", [str(path)], "closingCountMismatch"),
            ("replace", ["books/festival.book.json", "books/partial-release.book.json",
                         "external/festival-0.journal.json"], "blockedByRelease"),
        ):
            flags = ([mode] if tool != "inventory.py" else ["--replace"] if mode == "replace" else [])
            p = subprocess.run([sys.executable, "-B", tool, *flags, *args], stdin=subprocess.DEVNULL,
                               cwd=ROOT, capture_output=True, check=True, timeout=30)
            assert json.loads(p.stderr)[key] is True


def exits(reader):
    runtime = ["node"] if reader.suffix in (".js", ".mjs", ".cjs") else [sys.executable, "-B"]
    if reader.name == "replay.py":
        reader = ROOT / "portable.py"
    for result, status in (("holder-roster", "matched"), ("equal-split", "disagreement")):
        p = subprocess.run([*runtime, reader, "verify", "vectors/holder-roster.plan.json",
                            f"vectors/{result}.result.json"], stdin=subprocess.DEVNULL, cwd=ROOT,
                           capture_output=True, timeout=30)
        assert json.loads(p.stdout)["status"] == status
        assert (p.returncode == 0) == (status == "matched")

"""Cancellation, entrant evidence, local book errors and historical handovers."""
import json
from pathlib import Path
import re

import inventory
import replay

ROOT = Path(__file__).resolve().parents[1]


def requests(directory, reference):
    def load(path):
        return json.loads((ROOT / path).read_bytes())

    def store(name, data):
        path = directory / f"wd24-{name}.json"
        path.write_bytes(json.dumps(data).encode())
        return str(path)

    # Only the seed differs. One winner requests more than the grant cap.
    plan = load("vectors/dated-draw.plan.json")
    rows = plan["inputs"][0]["rows"][:2]
    plan["inputs"][0]["rows"] = rows
    rows[0]["value"], rows[1]["value"] = "1", "5"
    select, draw, grant = plan["steps"]
    select["min"] = draw["count"] = "1"
    del grant["amount"]
    grant.update(quantities="coin", cap="3")
    commitments = set()
    for seed, error in [(0, "E_CAP"), (2, None)]:
        draw["seed"] = f"{seed:064x}"
        path = store(f"draw-{seed}", plan)
        cmd = ["commit-seeds", path]
        committed = reference(cmd)
        pin = committed["commitment"]
        commitments.add(pin)
        yield "projection", cmd, committed
        cmd = ["plan", path]
        result = reference(cmd)
        assert result.get("error") == error
        yield "draw", cmd, result
        for digest, time, failure in [(pin, "4", None), ("0" * 64, "4", "E_SEED"), (pin, "6", "E_SEED")]:
            cmd = ["check-seeds", path, digest, time]
            response = reference(cmd)
            assert response.get("error") == (error or failure)
            yield "check-draw", cmd, response
    assert len(commitments) == 1

    text = (ROOT / "STANDARD.md").read_text(encoding="utf8")
    starter = json.loads(re.search(r"`{3}json\n(.*?)\n`{3}", text, re.S)[1])
    assert starter == load("vectors/sale-time-only.plan.json")
    for roster in (False, True):
        if roster:
            starter["decision"]["population"] = "eligible"
        parent = store(f"starter-{roster}", starter)
        result = reference(["plan", parent])
        assert ("entered" in result["decision"]) == roster
        yield "starter", ["plan", parent], result
        child = load("vectors/consolation.plan.json")
        child["inputs"][0].update(result=result, resultHash=replay.digest(result))
        for metric in ("entries", "losses", "wins"):
            child["steps"][0]["metric"] = metric
            path = store(f"{metric}-{roster}", child)
            allowed = roster or metric == "wins"
            for cmd in (["plan", path], ["verify", path, "--links", parent]):
                out = reference(cmd)
                assert out.get("error") == (None if allowed else "E_RECORD")
                if cmd[0] == "verify":
                    assert out["status"] == ("linked" if allowed else "rejected")
                yield metric, cmd, out

    for case in ("inner", "decision", "both", "evidence", "release", "commitment"):
        book = load("books/full.book.json")
        if case in ("decision", "both"):
            del book["plans"][1]["decision"]
        if case in ("inner", "both"):
            book["plans"][1]["steps"][-1]["cap"] = "1"
        pointer = "/plans/1/decision" if case == "decision" else "/plans/1"
        if case == "evidence":
            book["evidence"].append(book["plans"].pop())
            book["evidence"][0]["steps"][-1]["cap"] = "1"
            pointer = "/evidence/0"
        if case in ("release", "commitment"):
            book = load("books/linked-release.book.json")
            if case == "release":
                book["releases"][0]["amount"] = "3"
                pointer = "/releases/0/amount"
            else:
                book["inventory"][0]["committed"] = "1"
                pointer = "/inventory/0/committed"
        details = {}
        out = inventory.check(json.dumps(book).encode(), report=details)
        nested = case in ("inner", "both", "evidence")
        assert out == {"error": "E_PLAN" if nested else "E_COMMITTED"}, (case, out)
        assert details["diagnostic"]["pointer"] == pointer
        if nested:
            assert details["diagnostic"]["error"] == "E_CAP"
        path = store(case, book)
        yield case, ["book", path], out
        cmd = ["verify-book", path, store(case + "-error", out)]
        response = reference(cmd)
        assert response["status"] == "rejected" and response["error"] == out["error"]
        yield case, cmd, response

    successor = load("books/linked-release.book.json")
    del successor["releases"]
    successor["inventory"][0].update(committed="4", capacity="6")
    path = store("successor", successor)
    journal = load("external/festival-2.journal.json")
    journal["claims"][1]["at"] = "70"
    prefix = dict(journal, claims=[c for c in journal["claims"] if int(c["at"]) <= 60])
    assert prefix == load("external/festival-1.journal.json")
    for name, data, remaining in [("closing", prefix, 1), ("current", journal, 0)]:
        evidence = store(name, data)
        cmd = ["replace", str(ROOT / "books/festival.book.json"), path, evidence]
        out = reference(cmd)
        if remaining:
            assert out["status"] == "reconciled"
        else:
            assert out == {"error": "E_CLOSING"}
        yield name, cmd, out
        cmd = ["carry", path, str(ROOT / "vectors/festival.plan.json"), evidence]
        out = reference(cmd)
        replay.validator("carry").validate(out)
        assert len(out["outstanding"]) == remaining
        yield name, cmd, out

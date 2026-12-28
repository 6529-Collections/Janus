"""Index the scope of each portable example, including intentionally malformed inputs."""
import json
import sys
from pathlib import Path

if not __debug__:
    raise SystemExit("Enable assertions")

D = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(D))
import inventory
import replay


def check_rosters():
    """A replayable claim about entrants may contradict its parent."""
    folder = D / "vectors"
    parent = folder / "holder-roster.plan.json"
    for name, recipients in (("consolation", ["3"]), ("extra-entrant", ["3", "4"]),
                             ("missing-loser", [])):
        plan = folder / f"{name}.plan.json"
        publication = folder / f"{name}.result.json"
        awards = json.loads(publication.read_bytes())["allocations"]
        assert awards == [dict(phase="next", recipient="0x" + c * 40, amount="1") for c in recipients]
        assert replay.report_plan(plan, publication)["ok"], name
        linked = replay.report_plan(plan, publication, parents=[parent])
        assert linked["comparison"] == "matched", name
        assert linked["status"] == ("matched" if name == "consolation" else "disagreement"), name
    reversed_plan = json.loads((folder / "entrants-reordered.plan.json").read_bytes())
    record = reversed_plan["inputs"][0]
    entered = record["result"]["decision"]["entered"]
    assert entered != sorted(entered) and record["resultHash"] == replay.digest(record["result"])
    assert replay.evaluate(json.dumps(reversed_plan).encode()) == {"error": "E_RECORD"}

    sale = folder / "winners-roster.plan.json"
    child = folder / "winners-consolation.plan.json"
    result = folder / "winners-consolation.result.json"
    assert json.loads(result.read_bytes())["allocations"] == []
    linked = replay.report_plan(child, result, parents=[sale])
    assert linked["ok"] and linked["ancestry"] == "verified" and linked["entry"] == "committed"
    parent_hash = replay.digest(json.loads(sale.read_bytes()))
    child_hash = replay.digest(json.loads(child.read_bytes()))
    expected = [dict(planHash=parent_hash, winnersOnly=True), dict(planHash=child_hash, uncheckedUnits=["past"])]
    assert linked["planWarnings"] == sorted(expected, key=lambda row: row["planHash"])


def check_record_units():
    folder = D / "vectors"
    parent = folder / "holder-roster.plan.json"
    for name, status in (("expected-unit", "matched"), ("wrong-unit", "disagreement")):
        plan = folder / f"{name}.plan.json"
        publication = folder / f"{name}.result.json"
        standalone = replay.report_plan(plan, publication)
        assert standalone["ok"] and standalone["ancestry"] == "unchecked", name
        linked = replay.report_plan(plan, publication, parents=[parent])
        assert linked["comparison"] == "matched" and linked["status"] == status, name
    raw = (D / "books" / "wrong-unit.book.json").read_bytes()
    assert inventory.check(raw) == {"error": "E_LINK"}
    book = json.loads(raw)
    book["plans"][0]["inputs"][0]["expectedUnit"] = book["evidence"][0]["unit"]
    assert book["plans"][0] == json.loads((folder / "expected-unit.plan.json").read_bytes())
    assert inventory.check(json.dumps(book).encode()) == {"error": "E_COMMITTED"}
    book["plans"][0]["decision"] = dict(at="6", index="0")
    assert "error" not in inventory.check(json.dumps(book).encode())


def tags(document, book):
    profiles = {"core"}
    clauses = {"STANDARD 3", "STANDARD 7"}
    if book:
        profiles.add("inventory")
        clauses.update({"INVENTORY 1", "INVENTORY 2", "INVENTORY 3", "INVENTORY 4"})
        if isinstance(document, dict) and ("supersedes" in document or "closing" in document):
            clauses.add("INVENTORY 6")
            if any(p.get("claim") for p in document.get("evidence", []) if isinstance(p, dict)):
                clauses.add("INVENTORY 7")
    if not isinstance(document, dict):
        return sorted(profiles), sorted(clauses)
    plans = document.get("plans", []) + document.get("evidence", []) if book else [document]
    if book:
        for stock in document.get("inventory", []):
            if not isinstance(stock, dict):
                continue
            kind = (stock.get("unit") or {}).get("kind")
            chain = str(stock.get("chain"))
            if kind in ("erc20", "erc721", "erc1155", "native"):
                profiles.add("asset")
            if chain.startswith("6529:"):
                profiles.add("6529chain")
            if kind == "right" or chain.startswith("external:"):
                profiles.add("external")
    for p in plans:
        if not isinstance(p, dict):
            continue
        clauses.add("STANDARD 4")
        unit = p.get("unit", {})
        kind = unit.get("kind") if isinstance(unit, dict) else None
        if kind in ("erc20", "erc721", "erc1155", "native"):
            profiles.add("asset")
        if kind == "right" or "claim" in p:
            profiles.add("external")
        if "delivery" in p:
            clauses.add("OPERATIONS 5")
        domains = [p.get("chain")]
        for i in p.get("inputs", []):
            if not isinstance(i, dict):
                continue
            clauses.add("STANDARD 5")
            if i.get("kind") in ("bindings", "record", "history"):
                clauses.add("IDENTITY")
            if "state" in i:
                profiles.add("6529chain")
            if "snapshot" in i or "state" in i:
                clauses.add("STANDARD 5.2")
            snapshot = i.get("snapshot")
            if isinstance(snapshot, dict):
                if "kind" in snapshot:
                    profiles.add("external")
            if i.get("kind") == "bindings":
                domains.append(i.get("network"))
            if i.get("kind") in ("history", "record"):
                clauses.add("OPERATIONS 3.1" if i["kind"] == "history" else "OPERATIONS 3.2")
        if any(str(c).startswith("6529:") for c in domains):
            profiles.add("6529chain")
        if any(str(c).startswith("external:") for c in domains):
            profiles.add("external")
        for step in p.get("steps", []):
            if isinstance(step, dict):
                clauses.add("STANDARD 6")
                sections = {"calc": "1", "measure": "2.1", "breadth": "2.1", "portfolio": "2.2", "time": "3.1",
                            "participation": "3.2", "match": "4.2", "account": "4.3",
                            "grant": "4.3", "split": "4.3"}
                if step.get("op") in sections:
                    clauses.add("OPERATIONS " + sections[step["op"]])
                op = step.get("op")
                if op in ("rank", "take"):
                    clauses.add("STANDARD 6.3")
                if op == "rank" and "tieSeed" in step:
                    clauses.add("OPERATIONS 4.1")
                if op == "draw":
                    clauses.add("STANDARD 6.4")
                if op in ("grant", "split"):
                    clauses.add("STANDARD 6.5")
    if "6529chain" in profiles:
        clauses.add("6529CHAIN")
    if "external" in profiles:
        clauses.add("EXTERNAL")
    return sorted(profiles), sorted(clauses)


def catalogue():
    check_rosters()
    check_record_units()
    draw = (D / "vectors/dated-draw.plan.json").read_bytes()
    commitment = json.loads((D / "vectors/dated-draw.commitment.json").read_bytes())
    assert replay.commit_seeds(draw) == commitment
    assert replay.digest(commitment["projection"]) == commitment["commitment"]
    assert commitment["steps"] == ["invited"]
    assert commitment["commitment"] in (D.parent / "EXAMPLES.md").read_text(encoding="utf8")
    register = {"chain": "1", "inputs": [{"kind": "scores", "snapshot": {
        "kind": "register", "chain": "6529:" + "1" * 64}}]}
    assert tags(register, False)[0] == ["core", "external"]
    assert "OPERATIONS 2.1" in tags({"steps": [{"op": "measure"}]}, False)[1]
    assert "STANDARD 6.4" in tags({"steps": [{"op": "draw"}]}, False)[1]
    assert "OPERATIONS 4.1" not in tags({"steps": [{"op": "rank"}]}, False)[1]
    assert "OPERATIONS 4.1" in tags({"steps": [{"op": "rank", "tieSeed": "0" * 64}]}, False)[1]
    assert "OPERATIONS 4.2" in tags({"steps": [{"op": "match"}]}, False)[1]
    linked = json.loads((D / "books/linked-release.book.json").read_bytes())
    assert {"INVENTORY 3", "INVENTORY 6", "INVENTORY 7"} <= set(tags(linked, True)[1])
    for directory, kind in (("vectors", "plan"), ("books", "book")):
        folder = D / directory
        rows = {}
        seen = {}
        for name, outcome, *counts in json.loads((folder / "index.json").read_bytes()):
            path = folder / f"{name}.{kind}.json"
            raw = path.read_bytes()
            try:
                doc = replay.parse(raw)
            except replay.Reject:
                doc = None
            key = replay.document_hash(doc) or raw
            assert key not in seen, f"Duplicate {kind} inputs: {seen[key]} and {name}"
            seen[key] = name
            if kind == "plan":
                result = json.loads((folder / f"{name}.result.json").read_bytes())
                assert outcome == result.get("error", "OK"), name
                assert counts == [len(result.get("allocations", []))], name
            profiles, clauses = tags(doc, kind == "book")
            assert name not in rows
            rows[name] = dict(profiles=profiles, clauses=clauses, expected=outcome)
        target = folder / "profiles.json"
        content = (json.dumps(rows, indent=2) + "\n").encode()
        if sys.argv[1:] == ["--write"]:
            target.write_bytes(content)
        assert content == target.read_bytes()
        print(len(rows), kind, "profiles checked")


if __name__ == "__main__":
    catalogue()

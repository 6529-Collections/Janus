"""Index the scope of each portable example, including intentionally malformed inputs."""
import json
import sys
from pathlib import Path

if not __debug__:
    raise SystemExit("Enable assertions")

D = Path(__file__).resolve().parents[1]


def tags(document, book):
    profiles = {"core"}
    clauses = {"STANDARD 3", "STANDARD 7"}
    if book:
        profiles.add("inventory")
        clauses.add("INVENTORY 3")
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
                sections = {"calc": "1", "breadth": "2.1", "portfolio": "2.2", "time": "3.1",
                            "participation": "3.2", "rank": "4.1", "match": "4.2", "account": "4.3",
                            "grant": "4.3", "split": "4.3"}
                if step.get("op") in sections:
                    clauses.add("OPERATIONS " + sections[step["op"]])
                if step.get("op") == "split":
                    clauses.add("STANDARD 6.5")
    if "6529chain" in profiles:
        clauses.add("6529CHAIN")
    if "external" in profiles:
        clauses.add("EXTERNAL")
    return sorted(profiles), sorted(clauses)


def catalogue():
    register = {"chain": "1", "inputs": [{"kind": "scores", "snapshot": {
        "kind": "register", "chain": "6529:" + "1" * 64}}]}
    assert tags(register, False)[0] == ["core", "external"]
    assert "OPERATIONS 4.2" in tags({"steps": [{"op": "match"}]}, False)[1]
    for directory, kind in (("vectors", "plan"), ("books", "book")):
        folder = D / directory
        rows = {}
        for name, outcome, *counts in json.loads((folder / "index.json").read_bytes()):
            path = folder / f"{name}.{kind}.json"
            try:
                doc = json.loads(path.read_bytes())
            except ValueError:
                doc = None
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

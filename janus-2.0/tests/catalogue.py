"""Index the scope of each portable example, including intentionally malformed inputs."""
import json
import sys
from pathlib import Path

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
                domains.append(snapshot.get("chain"))
                if "kind" in snapshot:
                    profiles.add("external")
            domains.append(i.get("network"))
        if any(str(c).startswith("6529:") for c in domains):
            profiles.add("6529chain")
        if any(str(c).startswith("external:") for c in domains):
            profiles.add("external")
        for step in p.get("steps", []):
            if isinstance(step, dict):
                clauses.add("STANDARD 6")
                if step.get("op") == "split":
                    clauses.add("STANDARD 6.5")
    if "6529chain" in profiles:
        clauses.add("6529CHAIN")
    if "external" in profiles:
        clauses.add("EXTERNAL")
    return sorted(profiles), sorted(clauses)


def catalogue():
    for directory, kind in (("vectors", "plan"), ("books", "book")):
        folder = D / directory
        rows = {}
        for name, outcome, *_ in json.loads((folder / "index.json").read_bytes()):
            path = folder / f"{name}.{kind}.json"
            try:
                doc = json.loads(path.read_bytes())
            except ValueError:
                doc = None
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

"""Strict Janus CSV import and deferred routing."""
from wire import (VERSION, Reject, address, array, b32, choice, digest, domain,
                  fields, ident, read, require, sha, uint, unique, version)


def csv_cells(line):
    # No scalar in this grammar may contain a comma, double quote or newline.
    # Thus quoted delimiters and escaped quotes cannot appear in valid fields.
    cells = []
    for cell in line.split(","):
        if len(cell) >= 2 and cell.startswith('"') and cell.endswith('"'):
            cell = cell[1:-1]
        require('"' not in cell)
        cells.append(cell)
    return cells


def import_csv(kind, chain, path):
    try:
        choice(kind, "set list scores")
        domain(chain)
        data = read(path)
        decoded = data.decode("utf-8").replace("\r\n", "\n")
        require("\r" not in decoded)
        lines = decoded.removesuffix("\n").split("\n")
        header = ["address", "value"] if kind == "scores" else ["address"]
        require(csv_cells(lines[0]) == header)
        rows, keys = [], []
        for line in lines[1:]:
            parts = csv_cells(line)
            require(len(parts) == len(header))
            address(parts[0], chain)
            keys.append(parts[0])
            if kind == "scores":
                uint(parts[1])
                rows.append({"address": parts[0], "value": parts[1]})
            else:
                rows.append(parts[0])
    except (Reject, UnicodeError):
        raise Reject("E_CSV") from None
    unique(keys)
    return {"evidence": sha(data), "rows": rows}


def check_csv(plan, name, path):
    t = plan.inputs.get(name, {})
    snap = t.get("snapshot", {})
    require(snap.get("kind") == "csv", "E_REF")
    result = import_csv(t["kind"], snap["chain"], path)
    require(result["evidence"] == snap["evidence"] and t["rows"] == result["rows"], "E_EVIDENCE")
    return dict(result, planHash=plan.hash, id=name)


def claims(plan, journal):
    policy = plan.p["claim"]
    version(journal)
    fields(journal, "janus planHash resultHash claims")
    b32(journal["planHash"])
    b32(journal["resultHash"])
    rows = array(journal["claims"], True)
    for row in rows:
        fields(row, "phase subject address at evidence")
        ident(row["phase"])
        address(row["subject"], plan.p["chain"])
        address(row["address"], policy["chain"])
        uint(row["at"])
        b32(row["evidence"])
    require(journal["planHash"] == plan.hash and journal["resultHash"] == plan.result_hash, "E_LINK")
    unique((r["phase"], r["subject"]) for r in rows)
    unique(r["evidence"] for r in rows)
    remaining = {(r["phase"], r["recipient"]): r for r in plan.result["allocations"]}
    routes = []
    time = int(policy["opens"])
    for row in rows:
        key = (row["phase"], row["subject"])
        require(key in remaining and time <= int(row["at"]) < int(policy["until"]), "E_CLAIM")
        time = int(row["at"])
        routes.append(dict(row, amount=remaining.pop(key)["amount"]))
    return {"janus": VERSION, "planHash": plan.hash, "resultHash": plan.result_hash,
            "journalHash": digest(journal), "routes": routes, "unclaimed": list(remaining.values())}


def extend_claims(plan, new, old):
    claims(plan, old)
    n = len(old["claims"])
    require(n < len(new["claims"]) and new["claims"][:n] == old["claims"], "E_PREFIX")

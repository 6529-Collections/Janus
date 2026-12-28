"""Verification report conditions shared between ordinary and replacement reports."""
from copy import deepcopy
import io
from unittest.mock import patch

import external
import inventory
import portable
import replay
from wd15 import ROOT


def checks(reference):
    def raw(name):
        return (ROOT / name).read_bytes()

    schema = replay.validator("verification")
    for mode, group in (("plan", ["planHash", "resultHash"]), ("book", ["bookHash", "receiptHash"]),
                        ("claims", ["planHash", "resultHash", "journalHash", "receiptHash"]),
                        ("replacement", ["previousHash", "bookHash", "receiptHash"])):
        base = replay.review_scope(mode, ok=False, status="limit")
        base["sources"] = [{"id": "example", "planHash": "0" * 64, "status": "unchecked"}]
        full = dict(base, **dict.fromkeys(group, "0" * 64))
        schema.validate(full)
        for name in group:
            partial = dict(full)
            del partial[name]
            assert not schema.is_valid(partial), partial
        if mode == "claims":
            schema.validate(dict(base, planHash="0" * 64, resultHash="1" * 64))
        if mode == "plan":
            assert not schema.is_valid(dict(full, status="unavailable", error="E_CAP"))
    original = replay.digest
    def interrupted_receipt(obj):
        if isinstance(obj, dict) and ("awards" in obj or "balances" in obj or "routes" in obj):
            raise MemoryError
        return original(obj)

    with patch.object(replay, "digest", side_effect=interrupted_receipt):
        reports = [
            inventory.verify_replacement([str(ROOT / name) for name in (
                "books/festival.book.json", "books/linked-release.book.json",
                "books/linked-release.replacement.json", "external/festival-1.journal.json")]),
            inventory.report_book(raw("books/festival.book.json"), raw("books/festival.receipt.json")),
            external.verify_claims(raw("vectors/festival.plan.json"), raw("external/festival-1.journal.json"),
                                   raw("external/festival-1.receipt.json")),
        ]
    for i, value in enumerate(reports):
        schema.validate(value)
        assert value["status"] == "limit" and "comparison" not in value
        assert {k for k in value if k.endswith("Hash")} == ({"planHash", "resultHash"} if i == 2 else set())
        if i < 2:
            assert value["sources"] == []

    rejected = replay.report_plan(ROOT / "vectors/holder-roster.plan.json")
    rejected.update(ok=False, status="rejected", error="E_INVENTORY")
    assert not schema.is_valid(rejected)
    assert not schema.is_valid(dict(rejected, error="E_CAP"))
    for kind in ("claims", "book", "replacement"):
        report = replay.review_scope(kind, status="rejected", ok=False, comparison="matched", error="E_PREFIX")
        assert not schema.is_valid(report)

    projection = replay.validator("commit-seeds")
    for code in ("E_OVERFLOW", "E_REF", "E_SEED"):
        projection.validate({"error": code})
    for code in ("E_MISSING", "E_WEIGHT", "E_DOMAIN", "E_CAP", "E_BUDGET", "E_LIMIT", "E_DELIVERY"):
        assert not projection.is_valid({"error": code})
    replacement = replay.validator("replacement")
    valid = replay.parse((ROOT / "books/linked-release.replacement.json").read_bytes())
    replacement.validate(valid)
    assert not replacement.is_valid(dict(valid, status="disagreement"))
    for flag in ("lineage", "reserves"):
        broken = dict(valid, **{flag: False})
        assert not replacement.is_valid(broken)
        replacement.validate(dict(broken, status="disagreement"))
    for state in ("missing", "routedConflict", "revisionConflict"):
        broken = deepcopy(valid)
        broken["awards"][0]["state"] = state
        assert not replacement.is_valid(broken)
        replacement.validate(dict(broken, status="disagreement"))

    for mode, files in (
        ("verify", ("vectors/dated-draw.plan.json", "vectors/dated-draw.result.json")),
        ("verify-replacement", ("books/festival.book.json", "books/linked-release.book.json",
                                "books/linked-release.replacement.json", "external/festival-1.journal.json")),
    ):
        matched = reference([mode, *(str(ROOT / name) for name in files)])
        assert matched["comparison"] == "matched"
        schema.validate(matched)
        assert not replay.valid_source_reviews(dict(matched, sources=[]))
        assert not schema.is_valid(dict(matched, error="E_CAP"))
        assert not schema.is_valid(dict(matched, ok=False, status="usage"))
        if mode == "verify":
            for status in ("integrity", "unavailable", "unsupported", "inconsistent", "limit"):
                assert not schema.is_valid(dict(matched, ok=False, status=status, comparison="disagreement"))
            for status in ("integrity", "unavailable", "unsupported"):
                assert not schema.is_valid(dict(matched, ok=False, status=status))
            for kind in ("book", "claims"):
                rejected = replay.review_scope(kind, ok=False, status="rejected", error="E_SCHEMA")
                assert not schema.is_valid(rejected)
                schema.validate(dict(rejected, comparison="matched"))
            assert not schema.is_valid(dict(matched, ok=False, status="disagreement"))
            schema.validate(dict(matched, ok=False, status="disagreement", comparison="disagreement"))
        assert not schema.is_valid(dict(matched, suppliedHash="1" * 64))
        reviewed = deepcopy(matched)
        first = reviewed["sources"][0]
        first["status"] = "contradicted"
        assert not schema.is_valid(reviewed)
        reviewed["reviews"] = [dict(id=first["id"], planHash=first["planHash"], reviewer="Example",
                                    evidence="1" * 64, method="Independent register", scope="Balance")]
        schema.validate(reviewed)
        assert replay.valid_source_reviews(reviewed)
        assert not schema.is_valid(dict(matched, reviews=reviewed["reviews"]))

    for fault in (MemoryError, RecursionError):
        with patch.object(replay, "document_hash", side_effect=fault):
            interrupted = replay.report_plan(ROOT / "vectors/holder-roster.plan.json",
                                             ROOT / "vectors/equal-split.result.json")
        assert interrupted["status"] == "limit" and "comparison" not in interrupted
        assert "suppliedHash" not in interrupted and "resultHash" in interrupted
        schema.validate(interrupted)

    plan = ROOT / "vectors/badge-third.plan.json"
    result = ROOT / "vectors/badge-third.result.json"
    parents = [ROOT / ("vectors/badge-" + suffix + ".plan.json") for suffix in ("second", "first")]
    limited = replay.report_plan(plan, result, parents=parents, profiles=set())
    assert (limited["comparison"], limited["status"], limited["ancestry"]) == ("matched", "unsupported", "incomplete")
    schema.validate(limited)
    with patch.object(replay, "verify_links", side_effect=MemoryError):
        exhausted = replay.report_plan(plan, result, parents=parents)
    assert (exhausted["comparison"], exhausted["status"], exhausted["ancestry"]) == ("matched", "limit", "incomplete")
    schema.validate(exhausted)
    assert not schema.is_valid(dict(exhausted, ancestry="unchecked"))
    unrelated = ROOT / "vectors/badge-first.plan.json"
    simple = ROOT / "vectors/dated-draw.plan.json"
    published = ROOT / "vectors/dated-draw.result.json"
    assert replay.report_plan(unrelated, profiles=set())["status"] == "unsupported"
    unused = replay.report_plan(simple, published, parents=[unrelated], profiles=set())
    assert unused["status"] == "matched" and unused["unused"] == 1, unused
    assert not schema.is_valid(dict(limited, ancestry="verified"))
    assert not schema.is_valid(dict(limited, comparison="disagreement"))
    schema.validate(replay.report_plan(plan, parents=parents, profiles=set()))

    with patch.object(replay, "parse", side_effect=MemoryError), patch("sys.stdin") as stream, \
            patch("sys.stdout", new_callable=io.StringIO) as output:
        stream.buffer = [b"[]\n"]
        portable.batch()
        assert output.getvalue() == '{"ok":false,"status":"limit"}\n'

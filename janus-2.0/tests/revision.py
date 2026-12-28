"""Check WD23 verification order, pin roles, attribution and overlapping observations."""

import json
import sys
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory

if not __debug__:
    raise SystemExit("Enable assertions")

D = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(D))
import external
import inventory
import replay


def read(name, folder="vectors", suffix="plan"):
    return json.loads((D / folder / f"{name}.{suffix}.json").read_bytes())


def run(directory, exchange=None):
    jobs = []
    reports = []
    schema = replay.validator("verification")

    def check(name, mode, expected, *args):
        command = [mode]
        for i, value in enumerate(args):
            if isinstance(value, str):
                command.append(value)
                continue
            path = directory / ("absent" if value is None else f"{name}-{i}")
            if value is not None:
                path.write_bytes(value if isinstance(value, bytes) else json.dumps(value).encode())
            command.append(str(path))

        def raw(n):
            return Path(command[n]).read_bytes()

        if mode == "plan":
            result = replay.evaluate(raw(1))
        elif mode == "book":
            result = inventory.check(raw(1))
        elif mode == "extend":
            result = inventory.check(raw(2), lambda: raw(1))
        elif mode == "verify":
            only = command[2].startswith("--")
            result = replay.verification(command[1], None if only else command[2],
                                         command[2:] if only else command[3:])
        else:
            try:
                if mode == "verify-book":
                    pins = replay.pin_options(command[3:], ("book", "receipt"))
                    result = inventory.report_book(lambda: raw(1), lambda: raw(2), **pins)
                else:
                    result = external.main(command)
            except OSError:
                result = {"ok": False, "status": "unavailable"}
            except ValueError:
                result = replay.review_scope("book" if mode=="verify-book" else "claims", ok=False, status="usage")
        if mode.startswith("verify"):
            schema.validate(result)
            for key in ("authority", "settlement"):
                assert result[key] == "unchecked"
            if mode in ("verify-book", "verify-claims"):
                assert result["concurrentAcceptance"] == "unchecked"
            if mode == "verify-book":
                assert result["supplyEvidence"] == "unchecked"
            if mode == "verify-claims":
                assert result["fulfillment"] == result["authorization"] == "unchecked"
            keys = [(row["planHash"], row["id"]) for row in result["sources"]]
            assert keys == sorted(set(keys))
        assert all(result.get(k) == v for k, v in expected.items()), (name, expected, result)
        jobs.append(command)
        reports.append((name, result))
        return result

    def result(name):
        return read(name, suffix="result")

    def book(name):
        return read(name, "books", "book")

    zero = "0" * 64
    first, second, third = [read("badge-" + day) for day in ("first", "second", "third")]
    win = result("badge-third")
    check("mixed", "verify", dict(status="matched", ancestry="verified", entry="partial", parents=2, unused=2),
          third, win, "--links", second, first, first, None)
    check("no-rosters", "verify", dict(entry="uncommitted", status="matched"),
          read("one-winner"), result("one-winner"), "--links", read("prior-1"))
    simple = check("no-links", "verify", dict(entry="none", status="matched"),
                   first, result("badge-first"), "--links")
    assert "ancestry" not in simple
    assert simple["planWarnings"] == []
    check("missing", "verify", dict(status="unavailable", ancestry="incomplete", sources=replay.source_rows([third])),
          third, win, "--links", second)
    changed = deepcopy(third)
    record = changed["inputs"][0]
    record["result"]["grants"][0]["unused"] = "1"
    record["resultHash"] = replay.digest(record["result"])
    different = replay.evaluate(json.dumps(changed).encode())
    assert "error" not in different
    check("standalone", "verify", dict(status="matched", ancestry="unchecked"), changed, different)
    check("wrong-before-missing", "verify",
          dict(status="disagreement", comparison="matched", ancestry="incomplete", sources=replay.source_rows([changed])),
          changed, different, "--links", second)
    for at in ("189", "190"):
        child = book("asserted-position-" + at)["plans"][0]
        actual = replay.evaluate(json.dumps(child).encode())
        expected = dict(status="matched") if at == "190" else dict(status="inconsistent", error="E_RECORD")
        check("cutoff-" + at, "verify", expected, child, actual, "--links", first, second)

    for label, document, error in [("ordinary", "linked-edition", "E_RECORD"),
                                   ("dated", "one-winner", "E_TIMELINE")]:
        p = read(document)
        row = next(i for i in p["inputs"] if i["kind"] == "record")
        row["result"]["chain"] = "8453"
        row["resultHash"] = replay.digest(row["result"])
        check(label + "-chain", "plan", dict(error=error), p)
    for i, raw in enumerate((b"0", b"null")):
        response = check(f"invalid-document-{i}", "verify", dict(status="disagreement"), first, raw)
        assert "suppliedHash" not in response
        check(f"invalid-pin-{i}", "verify", dict(status="integrity"), first, raw,
              "--result-hash", replay.sha256(raw).hexdigest())
    check("absent-and-bad", "verify", dict(status="unavailable"), None, b"{")
    mismatch = check("wrong-result", "verify",
                     dict(status="disagreement", ancestry="unchecked",
                          resultHash=replay.digest(win), suppliedHash=replay.digest({})),
                     third, {}, "--links", first, second)
    check("pin-primary", "verify", dict(status="integrity"), b"{", None, "--plan-hash", zero)
    check("malformed", "verify", dict(status="rejected", comparison="matched", error="E_JSON"),
          b"{", {"error": "E_JSON"})
    check("book-primary", "verify-book", dict(status="integrity"),
          book("later-debit"), None, "--book-hash", zero)
    book_mismatch = check("book-wrong", "verify-book", dict(status="disagreement", suppliedHash=replay.digest({})),
                          book("merge-awards"), {})
    check("rejected-book", "verify-book", dict(status="rejected", comparison="matched"),
          book("later-debit"), {"error": "E_COMMITTED"})
    check("missing-csv", "check-csv", dict(error="E_REF"), read("external-no-route"), "absent", None)
    check("missing-policy", "verify-claims", dict(status="rejected", error="E_REF"),
          read("external-no-route"), None, {"error": "E_REF"})
    check("missing-journal", "verify-claims", dict(status="unavailable", ancestry="unchecked"), second, None, {})
    empty_log = dict(janus=replay.VERSION, planHash=replay.digest(second),
                     resultHash=replay.digest(result("badge-second")), claims=[])
    empty_receipt = external.claims(json.dumps(second).encode(), json.dumps(empty_log).encode())
    claim_report = check("claim-history", "verify-claims", dict(status="matched", ancestry="unchecked"),
                         second, empty_log, empty_receipt)
    for state in ("incomplete", "verified"):
        assert not schema.is_valid(dict(claim_report, ancestry=state))
    assert not schema.is_valid(dict(claim_report, ancestry="verified", entry="committed", parents=1,
                                    parentHashes=[zero], sharedPositions=[], planWarnings=[], unused=0))
    assert not schema.is_valid(dict(claim_report, winnersOnly=True))
    for key in ("sharedPositions", "planWarnings", "openingEvidence", "unlistedEvidence"):
        assert not schema.is_valid(dict(claim_report, **{key: []}))
    claim_mismatch = check("claim-history-wrong", "verify-claims",
                           dict(status="disagreement", ancestry="unchecked"), second, empty_log, {})
    assert not schema.is_valid(replay.review_scope(ok=False, status="disagreement"))
    for response, hashes in [(mismatch, ("planHash", "resultHash")),
                             (book_mismatch, ("bookHash", "receiptHash")),
                             (claim_mismatch, ("planHash", "resultHash", "journalHash", "receiptHash"))]:
        for key in hashes:
            assert not schema.is_valid({k: v for k, v in response.items() if k != key})
    journal = read("festival-1", "external", "journal")
    p = read("festival")
    receipt = read("festival-1", "external", "receipt")
    pins = ["--plan-hash", replay.digest(p), "--result-hash", journal["resultHash"],
            "--journal-hash", replay.digest(journal), "--receipt-hash", replay.digest(receipt)]
    check("four-pins", "verify-claims", dict(status="matched"), p, journal, receipt, *pins)
    for i in range(1, 8, 2):
        bad = pins.copy()
        bad[i] = zero
        check(f"wrong-pin-{i}", "verify-claims", dict(status="integrity"), p, journal, receipt, *bad)
    check("claim-wrong-result", "verify-claims", dict(status="integrity", planHash=replay.digest(p),
          resultHash=journal["resultHash"]), p, None, None, "--result-hash", zero)
    check("claim-absent-receipt", "verify-claims", dict(status="unavailable",
          receiptHash=replay.digest(receipt)), p, journal, None)
    for publication, status in ((None, "unavailable"), (b"{", "integrity")):
        check("receipt-" + status, "verify-book", dict(status=status,
              receiptHash=replay.digest(read("merge-awards", "books", "receipt"))),
              book("merge-awards"), publication)
    journal["claims"][0]["at"] = p["claim"]["until"]
    for label, pin, expected in [
        ("wrong", zero, dict(status="integrity")),
        ("right", journal["resultHash"], dict(status="rejected", comparison="matched", error="E_CLAIM",
                                              resultHash=journal["resultHash"], planHash=replay.digest(p))),
    ]:
        check("late-" + label, "verify-claims", expected, p, journal, {"error": "E_CLAIM"},
              "--result-hash", pin)
    check("late-changed", "verify-claims", dict(status="rejected", comparison="disagreement",
                                               suppliedHash=replay.digest(receipt)),
          p, journal, receipt)

    # These extra inputs do not participate in any step.
    for i, key in [(0, "value"), (0, "decimals"), (1, "quantity"), (2, "value"), (2, "tdhDay")]:
        p = read("6529-all")
        x = deepcopy(p["inputs"][i])
        x["id"] = "copy"
        x["state"]["rules"] = "variant"
        p["inputs"].append(x)
        row = x if key in ("decimals", "tdhDay") else x["rows"][0]
        row[key] = "1" if row[key] != "1" else "2"
        check(f"native-{i}-{key}", "plan", dict(error="E_BINDING"), p)
    p = read("same-round-indexed-control")
    assert p["steps"][0]["records"] != p["steps"][1]["records"]
    assert "bindings" not in p["inputs"][1]
    group = dict(kind="groups", id="merged", method="Later merger", source="Synthetic",
                 rows=[dict(address=p["inputs"][0]["rows"][0]["openingSubject"],
                            representative=p["inputs"][0]["rows"][1]["openingSubject"])])
    p["inputs"].append(group)
    p.update(groups="merged", successor="merged")
    check("calendar-merger", "plan", dict(planHash=replay.digest(p)), p)
    p.pop("successor")
    check("calendar-static", "plan", dict(planHash=replay.digest(p)), p)
    wrong = dict(status="usage", ok=False)
    hit = result("badge-first")
    pin = replay.digest(hit)
    linked = dict(status="linked", resultHash=pin, entry="none")
    check("links-only-pin", "verify", linked, first, "--result-hash", pin, "--links")
    check("links-bad-pin", "verify", dict(status="integrity"), first, "--result-hash", zero, "--links")
    check("pin-before-parent", "verify", dict(status="integrity"), third, "--result-hash", zero, "--links")
    check("wrong-flag", "verify", wrong, first, hit, "--reslt-hash", zero)
    check("repeated", "verify", wrong, first, hit, "--result-hash", zero, "--result-hash", pin)
    check("same-twice", "verify", wrong, first, hit, "--result-hash", pin, "--result-hash", pin)
    check("no-flag-value", "verify", wrong, first, hit, "--plan-hash")
    check("duplicate-links", "verify", wrong, first, hit, "--links", "--links")
    check("usage-before-input", "verify", wrong, None, None, "--journal-hash", zero)
    check("book-links", "verify-book", wrong, book("merge-awards"), {}, "--links")
    check("claim-links", "verify-claims", wrong, first, {}, {}, "--links")
    check("after-usage", "verify", dict(status="matched"), first, hit)
    check("new-charge", "extend", dict(error="E_PREFIX"), book("opening-fixed"), book("opening-backfill"))
    check("same-charge", "extend", read("opening-extra", "books", "receipt"),
          book("evidence-at-opening"), book("opening-extra"))
    changed = book("opening-extra")
    changed["opening"]["index"] = "0"
    changed["opening"]["at"] = "99"
    check("outside-cut", "extend", dict(error="E_COMMITTED"), book("evidence-at-opening"), changed)
    old = book("opening-fixed")
    changed = deepcopy(old)
    changed.pop("opening")
    changed["plans"].append(first)
    check("omitted-opening", "extend", dict(error="E_PREFIX"), old, changed)
    changed["opening"] = {"at":"99","index":"1"}
    check("moved-opening", "extend", dict(error="E_PREFIX"), old, changed)
    for name in ("unlisted-bridge", "evidence-at-opening"):
        b = book(name)
        expected = [] if name == "evidence-at-opening" else [
            dict(planHash=replay.digest(b["evidence"][0]), awarded="2")]
        check("evidence-" + name, "verify-book", dict(status="matched", unlistedEvidence=expected),
              b, read(name, "books", "receipt"))
    merger = check("surviving-source", "verify", dict(status="matched"), read("merger-source"),
                   result("merger-source"))
    assert merger["successorSources"] == ["0x" + "0"*39 + "3"]
    assert "successorSources" not in check("current-group", "verify", dict(status="matched"),
                                            read("merge-now"), result("merge-now"))
    early = check("date-reason", "verify", dict(error="E_SCHEMA", status="rejected"),
                  read("signup-decision-189"), result("signup-decision-189"))
    assert early["diagnostic"]["pointer"] == "/decision"
    for malformed in [dict(ok=True, status="linked"),
                      dict(ok=True, status="matched", comparison="matched"),
                      dict(ok=True, status="linked", planHash=pin, resultHash=pin),
                      dict(ok=True, status="matched", comparison="matched", bookHash=pin, receiptHash=pin)]:
        assert not schema.is_valid(malformed)

    native = read("6529-all")
    day = next(i for i in native["inputs"] if i.get("metric") == "level")
    day.update(rows=[], tdhDay="47")
    day["state"]["rules"] = "other"
    check("empty-day", "plan", dict(error="E_BINDING"), native)
    # No plan alone contains both metrics.
    pair = []
    for metric in ("tdh", "level"):
        p = read("6529-all")
        metric_input = next(i for i in p["inputs"] if i.get("metric") == metric)
        p["inputs"] = [metric_input]
        p["steps"] = [dict(id="award", op="grant", phase="one", cap="3", amount="1",
                           **{"from": metric_input["id"]})]
        p["decision"] = dict(at="100", index=str(len(pair)))
        pair.append(p)
    pool = dict(id="standing", source="Synthetic", janus=replay.VERSION, plans=pair, evidence=[],
                inventory=[dict(chain=p["chain"], unit=p["unit"], capacity="6", committed="0")])
    check("day-book-control", "book", dict(bookHash=replay.digest(pool)), pool)
    metric_input["tdhDay"] = "47"
    check("day-book", "book", dict(error="E_BINDING"), pool)

    # A decision position alone cannot establish entry.
    sale = read("sale-time-only")
    award = result("sale-time-only")
    assert "entered" not in award["decision"]
    check("time-win", "verify", dict(status="matched", entry="uncommitted", parents=1),
          read("time-only-wins"), result("time-only-wins"), "--links", sale)
    for metric in ("entries", "losses"):
        check("time-" + metric, "plan", dict(error="E_RECORD"), read("time-only-" + metric))
    empty = deepcopy(sale)
    empty["decision"]["population"] = "eligible"
    empty["inputs"][0]["rows"] = []
    expected = dict(at="5", index="0", entered=[])
    check("known-empty", "plan", dict(decision=expected), empty)
    empty_report = check("empty-roster", "verify", dict(status="linked", planWarnings=[]), empty, "--links")
    assert "winnersOnly" not in empty_report
    check("profile-between-pin-and-value", "verify", dict(ok=False, status="usage"),
          sale, award, "--plan-hash", "--core-only", replay.digest(sale))
    for field in ("at", "index"):
        for size in (79, 4300, 4301):
            bad_book = book("evidence-at-opening")
            bad_book["opening"][field] = "9" * size
            check(f"long-{field}-{size}", "book", dict(error="E_SCHEMA"), bad_book)
    for label, amount in (("opening-fixed", 0), ("evidence-at-opening", 2)):
        b = book(label)
        totals = [dict(chain=b["inventory"][0]["chain"], unit=b["inventory"][0]["unit"], committed="2", attributed=str(amount), unattributed=str(2 - amount))]
        response = check("scope-" + label, "verify-book", dict(openingEvidence=totals, sharedPositions=[]),
                         b, read(label, "books", "receipt"))
        assert response["sources"] == replay.source_rows(b["evidence"] + b["plans"])
        assert response["planWarnings"] == (
            [dict(planHash=replay.digest(b["plans"][0]), uncheckedUnits=["early"])] if amount else [])
        for key in ("sources", "supplyEvidence", "concurrentAcceptance", "sharedPositions", "openingEvidence", "planWarnings"):
            assert not schema.is_valid({k: v for k, v in response.items() if k != key})
    merged = book("merge-awards")
    x, y = merged["plans"]
    mapping = y["inputs"][-1]
    source = mapping["rows"][0]["address"]
    x["inputs"].append(deepcopy(mapping))
    x["successor"] = y.pop("successor")
    rows = [dict(planHash=replay.digest(x), successorSources=[source], uncheckedUnits=["past"]),
            dict(planHash=replay.digest(y), unmergedSubjects=[source], uncheckedUnits=["past"])]
    warnings = check("book-warnings", "verify-book",
                     dict(status="matched", planWarnings=sorted(rows, key=lambda r: r["planHash"])),
                     merged, inventory.check(json.dumps(merged).encode()))
    for row in (dict(planHash=zero), dict(planHash=zero, successorSources=[])):
        assert not schema.is_valid(dict(warnings, planWarnings=[row]))
    shows = book("simultaneous-shows")
    tied = [dict(at="100", index="3", planHashes=sorted(map(replay.digest, shows["plans"])))]
    check("tie-report", "verify-book", dict(sharedPositions=tied), shows,
          read("simultaneous-shows", "books", "receipt"))
    fp = read("festival")
    report = check("claim-scope", "verify-claims", dict(sources=replay.source_rows([fp])),
                   fp, read("festival-1", "external", "journal"), read("festival-1", "external", "receipt"))
    for key in ("sources", "fulfillment", "authorization", "concurrentAcceptance"):
        assert not schema.is_valid({k: v for k, v in report.items() if k != key})

    for name in ("history-overlap", "history-opening-conflict", "history-index-conflict",
                 "history-missing-network", "output-scale", "output-scale-conflict"):
        check("case-" + name, "plan", result(name), read(name))
    h = read("history-overlap")
    x, y = h["inputs"]
    y["start"], y["end"] = "100", "105"
    y["rows"][0].update(opening="300", changes=[])
    check("history-touch", "plan", dict(planHash=replay.digest(h)), h)
    y["asset"]["decimals"] = "7"
    check("disjoint-scale", "plan", dict(error="E_BINDING"), h)
    y["asset"].update(contract="0x" + "a" * 40)
    check("different-asset", "plan", dict(planHash=replay.digest(h)), h)
    y["asset"] = dict(kind="erc721", contract="0x" + "a" * 40, tokenId="0")
    check("nft-opening", "plan", dict(error="E_SCHEMA"), h)
    y["rows"][0]["opening"] = "1"
    check("nft-valid", "plan", dict(planHash=replay.digest(h)), h)
    check("book-history", "book", dict(error="E_BINDING"), book("history-across-plans"))

    # A review describes a specific input. Changing the label alone proves nothing.
    assessed = deepcopy(report)
    assert replay.valid_source_reviews(assessed)
    src = assessed["sources"][0]
    src["status"] = "matched within scope"
    assert not replay.valid_source_reviews(assessed)
    detail = dict(planHash=src["planHash"], id=src["id"], reviewer="Local reviewer",
                  scope="File and rows", method="Replayed the import", evidence="f" * 64)
    assessed["reviews"] = [detail]
    assert replay.valid_source_reviews(assessed)
    assessed["reviews"].append(detail)
    assert not replay.valid_source_reviews(assessed)
    assessed["reviews"].pop()
    detail["id"] = "other"
    assert not replay.valid_source_reviews(assessed)
    for kind, chain in (("unknown", "1"), ("list", "00")):
        check("bad-import-" + chain, "csv", dict(error="E_CSV"), kind, chain, None)
    check("missing-import", "csv", dict(status="unavailable"), "list", "1", None)
    for j, bad in enumerate((None, 77, False)):
        parent = {"x": bad}
        p = read("time-only-wins")
        row = p["inputs"][0]
        row["result"]["planHash"] = replay.digest(parent)
        row["resultHash"] = replay.digest(row["result"])
        check(f"candidate-{j}", "verify", dict(status="disagreement" if bad is False else "unavailable"),
              p, "--links", parent)
    for j, mode in enumerate(("verify", "verify-book", "verify-claims")):
        args = [{}] + ([None] if j == 2 else [])
        check(f"rejected-absent-{j}", mode, dict(status="unavailable", error="E_SCHEMA"), *args, None)
        check(f"rejected-malformed-{j}", mode, dict(status="integrity", error="E_SCHEMA"), *args, b"{")
    for name in ("wd11-empty-successor", "wd11-current-only", "wd11-winners-only",
                 "wd11-inherited-roster", "wd11-committed-conflict", "wd11-committed-unbound",
                 "wd11-transfer", "wd11-overlap-transfer", "wd11-early-credit", "wd11-two-owners"):
        check(name, "plan", result(name), read(name))
    for is_time in (False, True):
        p = read("wd11-transfer" if is_time else "holder-rank")
        a = "0x" + "0" * 39 + "1"
        if is_time:
            p["steps"][0]["metric"] = "max"
        else:
            p["inputs"].append(dict(id="owners", kind="holdings", source="Separate NFT",
                                    snapshot=deepcopy(p["inputs"][0]["snapshot"]),
                                    asset=dict(kind="erc721", contract="0x" + "d" * 40),
                                    rows=[dict(address=a, tokenId="5", quantity="1")]))
        p["inputs"].append(dict(kind="groups", id="later", source="Synthetic",
                                method="Transfer credit", rows=[dict(address=a, representative="0x" + "f" * 40)]))
        p["successor"] = "later"
        check(f"successor-{is_time}", "verify", dict(status="linked", successorSources=[a]), p, "--links")

    p = read("wd11-current-only")
    subject = p["inputs"][1]["rows"][0]["address"]
    check("current-credit", "verify", dict(unmergedSubjects=[subject]),
          p, result("wd11-current-only"))
    p = read("wd11-prior-0")
    p["decision"]["population"] = "places"
    check("selection-roster", "verify", dict(status="linked", winnersOnly=True,
          planWarnings=[dict(planHash=replay.digest(p), winnersOnly=True)]), p, "--links")

    # A committed roster can contain only the two winners. The follow-up is
    # reproducible, but nobody in the roster lost the original sale.
    parent = read("holder-roster")
    parent["decision"]["population"] = "places"
    award = replay.evaluate(json.dumps(parent).encode())
    child = read("consolation")
    edge = child["inputs"][0]
    edge.update(result=award, resultHash=replay.digest(award), expectedUnit=parent["unit"])
    warning = [dict(planHash=replay.digest(parent), winnersOnly=True)]
    publication = check("winner-child", "plan", dict(allocations=[]), child)
    linked = check("winner-parent", "verify", dict(status="matched", entry="committed", ancestry="verified",
                   planWarnings=warning), child, publication, "--links", parent)
    assert "winnersOnly" not in linked
    child["decision"] = dict(at="7", index="0")
    pair = dict(janus=replay.VERSION, id="sale", source="Synthetic", evidence=[parent], plans=[child],
                inventory=[dict(chain=child["chain"], unit=child["unit"], capacity="5", committed="0")])
    check("winner-evidence", "verify-book", dict(status="matched", planWarnings=warning),
          pair, inventory.check(json.dumps(pair).encode()))

    # A second, unused reference to the same parent has its own unit condition.
    # The standalone check cannot resolve it. A cached parent still must.
    extra = dict(edge, id="other", expectedUnit=dict(kind="spot", id="different"))
    child["inputs"].append(extra)
    local = check("unit-local", "plan", dict(allocations=[]), child)
    failed = check("unit-link", "verify", dict(status="disagreement", comparison="matched", ancestry="incomplete"),
                   child, local, "--links", parent)
    assert "planWarnings" not in failed and "parentHashes" not in failed
    assert not schema.is_valid(dict(failed, planWarnings=warning))
    assert not schema.is_valid(dict(failed, sharedPositions=[]))
    check("unit-book", "book", dict(error="E_LINK"), pair)
    for i, invalid in enumerate((dict(kind="spot"), dict(kind="coin6529", assetId=zero, decimals="6"),
                                 dict(kind="erc721", contract="0x" + "1" * 40, tokenId=str(2**256)))):
        extra["expectedUnit"] = invalid
        check(f"unit-shape-{i}", "plan", dict(error="E_SCHEMA"), child)
    for name in ("wd11-grouped-early-credit", "wd11-bound-early-credit", "wd11-bound-transfer"):
        check(name, "plan", result(name), read(name))
    check("two-destinations", "book", read("wd11-two-destinations", "books", "receipt"),
          book("wd11-two-destinations"))
    for p in (read("merger-source"), read("wd11-current-only")):
        if "successor" in p and p["successor"] == "g":
            p["steps"][0]["min"] = "10"
        p["steps"][-1]["cap"] = "0"
        r = check("rejection-" + p["id"], "verify", dict(status="rejected", error="E_CAP"), p, "--links")
        assert not {"unmergedSubjects", "successorSources", "winnersOnly"}.intersection(r)
    bad = replay.review_scope(ok=False, status="inconsistent", error=17)
    assert not schema.is_valid(bad)
    bad["error"] = "E_BINDING"
    assert not schema.is_valid(bad)
    bad.update(planHash=zero, resultHash=zero, parents=1, parentHashes=["f" * 64], unused=0,
               sharedPositions=[], ancestry="incomplete", planWarnings=[])
    assert not schema.is_valid(bad)
    bad["sources"] = failed["sources"]
    assert schema.is_valid(bad)
    assert not schema.is_valid(replay.review_scope(ok=False, status="rejected", error="E_INVENTED"))
    for key in ("error", "parents", "parentHashes", "unused", "sharedPositions", "ancestry", "planWarnings"):
        assert not schema.is_valid({k: v for k, v in bad.items() if k != key})

    repeated = read("wd11-prior-0")
    repeated["inputs"].append(deepcopy(repeated["inputs"][0]))
    check("duplicate-valid-input", "plan", dict(error="E_ID"), repeated)
    repeated["steps"][0]["from"] = "absent"
    check("duplicate-before-reference", "plan", dict(error="E_ID"), repeated)
    counts = check("integer-counts", "verify", dict(status="linked", parents=1, unused=1),
                   read("wd11-inherited-roster"), "--links", read("wd11-prior-0"), read("wd11-prior-0"))
    assert type(counts["parents"]) is type(counts["unused"]) is int
    for key in ("ancestry", "planWarnings"):
        assert not schema.is_valid({k: v for k, v in counts.items() if k != key})
    for state in ("unchecked", "incomplete"):
        assert not schema.is_valid(dict(counts, ancestry=state))
    assert not schema.is_valid(dict(counts, parents=0))
    assert not schema.is_valid(dict(counts, parents="1", unused="1"))

    for name, status in [("badge-third", "matched"), ("badge-after-opening", "inconsistent")]:
        expected = dict(status=status, ancestry="verified" if status == "matched" else "incomplete")
        if status == "inconsistent":
            expected.update(error="E_RECORD")
        check(name + "-links", "verify", expected, read(name), result(name), "--links",
              read("badge-second"), read("badge-first"))
    check("per-record", "verify", dict(status="linked", parents=2), read("two-historical-groups"),
          "--links", read("attribution-round-2"), read("attribution-round-1"))
    for change, status in ((False, "linked"), (True, "inconsistent")):
        leaf = read("badge-third")
        declaration = deepcopy(read("badge-second")["inputs"][1])
        declaration["id"] = "again"
        if change:
            declaration["rows"].reverse()
        leaf["inputs"].append(declaration)
        expected = dict(status=status)
        if change:
            expected["error"] = "E_BINDING"
        check("csv-graph-" + str(change), "verify", expected, leaf, "--links",
              read("badge-second"), read("badge-first"))
    late = read("badge-after-opening")
    late["inputs"][0]["index"] = "7"
    check("late-index", "verify", dict(status="inconsistent", error="E_RECORD"),
          late, "--links", read("badge-second"), read("badge-first"))
    # Exercise limits without large files or machine-dependent recursion depths.
    from unittest.mock import patch
    with patch.object(replay, "parse", side_effect=RecursionError):
        assert replay.report_plan(jobs[0][1])["status"] == "limit"
        assert external.verify_claims(b"{}", b"{}", b"{}")["status"] == "limit"
    with patch.object(inventory, "parse", side_effect=RecursionError):
        assert inventory.report_book(b"{}", b"{}")["status"] == "limit"
    raw_plan, published = jobs[0][1:3]
    ignored = directory / "limited"
    ignored.write_bytes(b"simulate a local limit")
    original = replay.parse

    def bounded(data):
        if data == ignored.read_bytes():
            raise RecursionError
        return original(data)

    with patch.object(replay, "parse", side_effect=bounded):
        assert replay.report_plan(raw_plan, published, parents=[ignored])["status"] == "limit"
        assert replay.report_plan(raw_plan, published, parents=[ignored, *jobs[0][4:6]])["ok"]
    def data(name):
        return (D / name).read_bytes()

    def limit():
        raise RecursionError

    festival = data("vectors/festival.plan.json")
    journal = data("external/festival-0.journal.json")
    claim = data("external/festival-0.receipt.json")
    opening = data("books/opening.book.json")
    control = external.verify_claims(festival, journal, claim)
    book_control = inventory.report_book(opening, data("books/opening.receipt.json"))

    def retained(report, good, *keys):
        assert good["ok"] and not report["ok"] and report["status"] == "limit"
        schema.validate(report)
        for k in keys:
            assert report[k] == good[k]

    retained(external.verify_claims(festival, limit, claim), control, "planHash", "resultHash")
    with patch.object(replay, "document_hash", side_effect=RecursionError):
        retained(external.verify_claims(festival, journal, b"{}"), control,
                 "planHash", "resultHash", "journalHash", "receiptHash")
        retained(inventory.report_book(opening, b"{}"), book_control, "bookHash", "receiptHash")
    if exchange:
        exchange(jobs, reports)
    return len(jobs)


def check_commands():
    import subprocess
    plan = "vectors/holder-roster.plan.json"
    result = "vectors/holder-roster.result.json"
    pin = replay.digest(read("holder-roster"))
    # Reject misplaced pins before opening even a missing document.
    cases = [
        ["replay.py", "--links", plan, plan, "--plan-hash", pin],
        ["replay.py", plan, "--plan-hash", pin],
        ["replay.py", "absent.json", "--plan-hash", pin],
        ["replay.py", "--verify", plan, result, "--plan-hash", "--core-only", pin],
        ["inventory.py", "books/opening.book.json", "--book-hash", pin],
        ["external.py", "claims", "vectors/festival.plan.json",
         "external/festival-1.journal.json", "--journal-hash", pin],
    ]
    for args in cases:
        outcome = subprocess.run([sys.executable, "-B", *args], cwd=D,
                                 stdin=subprocess.DEVNULL, capture_output=True, timeout=45)
        response = json.loads(outcome.stdout)
        assert outcome.returncode != 0 and response["ok"] is False and response["status"] == "usage", args
    return len(cases)


if __name__ == "__main__":
    print(check_commands(), "invalid commands rejected")
    with TemporaryDirectory() as temp:
        print(run(Path(temp)), "WD23 checks passed")

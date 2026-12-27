"""Check WD9 verification order, pin roles, attribution and overlapping observations."""

import json
import sys
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory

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
                result = {"ok": False, "status": "usage"}
        if mode.startswith("verify"):
            schema.validate(result)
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
    check("mixed", "verify", dict(status="matched", entry="partial", parents=2, unused=2),
          third, win, "--links", second, first, first, None)
    check("no-rosters", "verify", dict(entry="uncommitted", status="matched"),
          read("one-winner"), result("one-winner"), "--links", read("prior-1"))
    check("no-links", "verify", dict(entry="none", status="matched"),
          first, result("badge-first"), "--links")
    check("missing", "verify", dict(status="unavailable"), third, win, "--links", second)
    changed = deepcopy(third)
    record = changed["inputs"][0]
    record["result"]["grants"][0]["unused"] = "1"
    record["resultHash"] = replay.digest(record["result"])
    different = replay.evaluate(json.dumps(changed).encode())
    assert "error" not in different
    check("wrong-before-missing", "verify", dict(status="disagreement", comparison="matched"),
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
    check("wrong-result", "verify",
          dict(status="disagreement", resultHash=replay.digest(win), suppliedHash=replay.digest({})),
          third, {})
    check("pin-primary", "verify", dict(status="integrity"), b"{", None, "--plan-hash", zero)
    check("malformed", "verify", dict(status="rejected", comparison="matched", error="E_JSON"),
          b"{", {"error": "E_JSON"})
    check("book-primary", "verify-book", dict(status="integrity"),
          book("later-debit"), None, "--book-hash", zero)
    check("book-wrong", "verify-book", dict(status="disagreement", suppliedHash=replay.digest({})),
          book("merge-awards"), {})
    check("rejected-book", "verify-book", dict(status="rejected", comparison="matched"),
          book("later-debit"), {"error": "E_COMMITTED"})
    check("missing-csv", "check-csv", dict(error="E_REF"), read("external-no-route"), "absent", None)
    check("missing-policy", "verify-claims", dict(status="rejected", error="E_REF"),
          read("external-no-route"), None, {"error": "E_REF"})
    check("missing-journal", "verify-claims", dict(status="unavailable"), second, None, {})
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
    check("calendar-static", "plan", dict(error="E_GROUP"), p)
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
        pair.append(p)
    pool = dict(id="standing", source="Synthetic", janus=replay.VERSION, plans=pair, evidence=[],
                inventory=[dict(chain=p["chain"], unit=p["unit"], capacity="6", committed="0")])
    check("day-book-control", "book", dict(bookHash=replay.digest(pool)), pool)
    metric_input["tdhDay"] = "47"
    check("day-book", "book", dict(error="E_BINDING"), pool)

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
    if exchange:
        exchange(jobs, reports)
    return len(jobs)


if __name__ == "__main__":
    with TemporaryDirectory() as temp:
        print(run(Path(temp)), "WD9 checks passed")

"""Synthetic WD23 checks. Run from the parent directory and use a private scratch directory."""
import io
import json
import tempfile
import unittest
from contextlib import redirect_stdout
from copy import deepcopy
from pathlib import Path
from unittest.mock import patch

from reader import Allocation, Book, main, request
from engine import draw, match, rounds, split
from wire import VERSION, MAX, Reject, digest, parse, sha

HERE = Path(__file__).parent
A, B, C, D = ["0x" + d*40 for d in "1234"]
NATIVE = "6529:" + "a"*64
P, Q = "b"*64, "c"*64
EXTERNAL = "external:" + "e"*64
SPOT = dict(kind="spot", id="pass")


def grant(ref="people", n="1", cap="10", name="pay"):
    return {"id": name, "op": "grant", "from": ref, "amount": n, "cap": cap, "phase": "start"}


def fixture(*people, label="event"):
    return dict(janus=VERSION, chain="1", unit=SPOT.copy(), id=label,
                inputs=[dict(id="people", kind="set", rows=list(people), source="test")],
                steps=[grant()])


def history(name, rows):
    return dict(kind="history", id=name, start="0", end="10", rows=rows, source="test", method="test")


def change(at, value, index=0):
    return dict(at=str(at), index=str(index), value=str(value))


def rec(plan, at, name="previous", index=0):
    result = Allocation(plan).result
    return dict(kind="record", source="test", method="test", id=name, at=str(at),
                index=str(index), result=result, resultHash=digest(result))


def book(plans, earlier=(), committed=0, capacity=100):
    return dict(janus=VERSION, id="stock", source="test", inventory=[
        dict(chain="1", unit=SPOT.copy(), capacity=str(capacity), committed=str(committed))],
        plans=plans, evidence=list(earlier))


class Tests(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory(dir=HERE)
        self.addCleanup(scratch.cleanup)
        self.scratch = Path(scratch.name)
        self.i = 0

    def save(self, value):
        self.i += 1
        file = self.scratch / str(self.i)
        file.write_bytes(value if isinstance(value, bytes) else json.dumps(value).encode())
        return str(file)

    def reject(self, p, error, fn=Allocation):
        with self.assertRaisesRegex(Reject, "^" + error + "$"):
            fn(p)

    def test_json(self):
        for bad in [b'{"a":"b","\\u0061":"a"}', b'"\x85"', b'\\', b'{}x', b'"\xef\xbb"',
                    b'"\\ud800"', b'{"\\udc00":[]}', b'NaN', b'\xef\xbb\xbf{}']:
            self.reject(bad, "E_JSON", parse)
        self.assertIsNone(digest(parse(b'{"1":[123]}')))
        self.assertIsNone(digest(parse(b'null')))
        self.assertEqual(digest({"\ue000": "a", "\U00010000": "b"}),
                         sha('{"\U00010000":"b","\ue000":"a"}'.encode()))
        self.assertEqual(parse(b'"\\ud83d\\ude00"'), "\U0001f600")
        self.reject(dict(fixture(), janus=None), "E_VERSION")
        self.reject(dict(fixture(), unknown="x"), "E_SCHEMA")

    def test_draw(self):
        s = dict(seed="0"*64, id="pick")
        for weights, order in [([1, 1, 1], "CBA"), ([1, 2, 4], "CAB"), ([1 << 254, 1, 1 << 255], "ACB")]:
            self.assertEqual(draw(s, dict(zip("ABC", weights)), 3), list(order))

    def test_quotas(self):
        seq = dict(one=[A, B], two=[B, C], three=[A, B])
        step = dict(groups=[dict(input=k, seats="1") for k in seq])
        self.assertEqual(match(step, seq)[0], [A, C, B])
        self.assertEqual(rounds({A: MAX, B: MAX}, MAX), {A: 1 << 255, B: (1 << 255)-1})
        self.assertEqual(split({A: 40, B: 1, C: 1}, 100, {A: 50, B: 50, C: 50}),
                         {A: 50, B: 25, C: 25})
        self.assertEqual(split({A: 5, B: 3, C: 1}, 4, None), {A: 2, B: 1, C: 1})

    def test_steps(self):
        p = fixture(A, B, C)
        p["inputs"] += [dict(kind="scores", id="raw", method="test", source="test",
                             rows=[dict(address=a, value=v) for a, v in zip([A, B, C], ["3", "5", "5"])])]
        p.update(budget="3", perRecipient="2", steps=[
            {"id": "pct", "op": "calc", "from": "people", "fn": "percentile", "args": [{"input": "raw"}]},
            {"id": "best", "op": "rank", "from": "people", "by": [{"input": "pct", "direction": "desc"}]},
            {"id": "first", "op": "take", "from": "best", "bps": "5000"},
            grant("first", "2"),
            {"op": "account", "id": "left", "from": "best", "metric": "room"},
            {"op": "filter", "id": "valid", "from": "best", "input": "left", "min": "1"},
            {"op": "take", "from": "valid", "remaining": True, "id": "rest"},
            grant("rest", name="more")])
        ctx = Allocation(p)
        self.assertEqual(ctx.num["pct"], {A: 0, B: 7500, C: 7500})
        self.assertEqual(ctx.totals, {B: 2, C: 1})

    def test_step_errors(self):
        p = fixture(A, B)
        p["inputs"].append(dict(kind="scores", id="raw", method="test", source="test",
                                rows=[dict(address=A, value="0")]))
        p["steps"].insert(0, {"op": "draw", "id": "d", "from": "people", "seed": "a"*64,
                              "weights": "raw", "count": "0"})
        self.reject(p, "E_MISSING")
        p["inputs"][1]["rows"].append(dict(address=B, value=str(MAX)))
        self.reject(p, "E_WEIGHT")
        p["inputs"][1]["rows"][0]["value"] = "1"
        self.reject(p, "E_OVERFLOW")
        p["steps"].append(grant("missing", name="more"))
        self.reject(p, "E_REF")
        p["inputs"].append(dict(kind="list", id="raw", rows=[], source="empty"))
        self.reject(p, "E_ID")

    def test_arithmetic(self):
        p = fixture(A, B)
        p.update(budget="0", perRecipient="0", steps=[grant(n=str(MAX), cap="0")])
        self.reject(p, "E_OVERFLOW")
        p["steps"][0]["amount"] = "1"
        self.reject(p, "E_CAP")
        p["steps"][0]["cap"] = "2"
        self.reject(p, "E_BUDGET")
        p["budget"] = "3"
        self.reject(p, "E_LIMIT")
        p["steps"][0]["rounds"] = True
        self.assertEqual(Allocation(p).total, 0)

    def test_assets_and_native(self):
        p = fixture()
        state = dict(chain=NATIVE, height="9", root=P, at="finalized", rules="test")
        common = dict(source="test", method="test", state=state)
        mapping = [dict(address=A, recipient=P), dict(address=B, recipient=P), dict(address=C, recipient=Q)]
        coin = dict(kind="coin6529", id="coin", assetId=P, decimals="2", walletMin="5", mapping=mapping,
                    rows=[dict(address=a, value=v) for a, v in zip([A, B, C], ["6", "4", "8"])], **common)
        nft = dict(kind="nft6529", id="nft", workId=P, classIndex="1", mapping=mapping, **common,
                   rows=[dict(address=a, quantity="1", serial=str(i)) for i, a in enumerate([A, B, C], 1)])
        rep = dict(kind="metric6529", id="rep", metric="category-rep", category=Q, **common,
                   rows=[dict(address=P, value="-5"), dict(address=Q, value="0")])
        p.update(chain=NATIVE, unit=dict(kind="coin6529", assetId=P, decimals="2"), budget="14",
                 inputs=[coin, nft, rep], steps=[
                     {"op": "measure", "from": "nft", "id": "full", "metric": "sets", "tokenIds": ["1", "2"]},
                     {"op": "breadth", "sources": ["full", "rep"], "id": "all"},
                     {"op": "split", "from": "all", "id": "prize", "weights": "coin", "cap": "14", "phase": "one"}])
        ctx = Allocation(p)
        self.assertEqual(ctx.num["all"], {P: 2, Q: 1})
        self.assertEqual(ctx.totals, {P: 6, Q: 8})
        p["unit"]["decimals"] = "1"
        self.reject(p, "E_BINDING")
        rep["category"] = "f"*64
        self.reject(p, "E_SCHEMA")

    def test_time(self):
        p = fixture()
        t = history("h", [dict(address=A, opening="4", changes=[change(5, 0), change(5, 4, 1)])])
        cal = dict(id="who", kind="bindings", network="2", source="test", method="test", evidence=P,
                   start="0", end="11", rows=[dict(address=A, openingSubject=B,
                        changes=[dict(at="3", index="0", subject=C)])])
        t["bindings"] = "who"
        p["inputs"] = [t, cal]
        p["steps"] = [dict(id=m, op="time", history="h", metric=m,
                            **({"threshold": "1"} if m in ("duration", "continuous") else {}))
                      for m in ("min", "max", "duration", "continuous", "average")] + [grant("min")]
        ctx = Allocation(p)
        self.assertEqual(ctx.num["duration"], {B: 3, C: 7})
        self.assertEqual(ctx.num["continuous"], {B: 0, C: 5})
        self.assertEqual(ctx.num["average"], {B: 1, C: 2})
        self.assertEqual(ctx.num["min"], {B: 0, C: 0})
        cal["end"] = "9"
        self.reject(p, "E_TIMELINE")

    def test_ownership_overlap(self):
        p = fixture()
        h = history("art", [dict(address=A, opening="1", changes=[change(7, 0)]),
                            dict(address=B, opening="0", changes=[change(7, 1)])])
        h.update(network="1", asset=dict(kind="erc721", tokenId="0", contract=D))
        p["inputs"] += [h]
        Allocation(p)
        h["rows"][0]["changes"][0]["index"] = "1"
        self.reject(p, "E_BINDING")

    def test_ancestry(self):
        p = fixture(A, B)
        p["decision"] = dict(at="7", index="0", population="people")
        p["steps"].insert(0, {"op": "take", "id": "one", "from": "people", "count": "1"})
        p["steps"][1]["from"] = "one"
        child = fixture(A, B, label="later")
        child["inputs"].append(rec(p, 7))
        child["steps"] = [{"op": "participation", "records": ["previous"], "id": "lost",
                           "from": "people", "metric": "losses"},
                          {"id": "issue", "op": "grant", "from": "people", "quantities": "lost",
                           "phase": "one", "cap": "2"}]
        ctx = Allocation(child)
        self.assertEqual(ctx.totals, {B: 1})
        cp, pp = self.save(child), self.save(p)
        report = request(["verify", cp, "--links", pp, pp, self.save(b"{")])
        self.assertEqual((report["status"], report["parents"], report["unused"], report["entry"]),
                         ("linked", 1, 2, "committed"))
        self.assertEqual(report["planWarnings"], [dict(planHash=digest(child), undated=True, uncheckedUnits=["previous"])])
        self.assertEqual(request(["verify", cp, "--links"])["status"], "unavailable")
        self.assertEqual(request(["verify", cp, self.save(ctx.result), "--links", pp])["comparison"], "matched")

    def test_winners_only(self):
        p = fixture(A, B)
        p["steps"].insert(0, {"op": "take", "id": "one", "from": "people", "count": "1"})
        p["steps"][1]["from"] = "one"
        p["decision"] = dict(at="7", index="0", population="pay")
        child = fixture(B, label="later")
        child["inputs"].append(rec(p, 7))
        child["decision"] = dict(at="8", index="0", population="people")
        expected = sorted([dict(planHash=digest(p), winnersOnly=True),
                           dict(planHash=digest(child), winnersOnly=True, uncheckedUnits=["previous"])],
                          key=lambda row: row["planHash"])
        cp, pp = self.save(child), self.save(p)
        linked = request(["verify", cp, "--links", pp, pp])
        self.assertTrue(linked["winnersOnly"])
        self.assertEqual(linked["planWarnings"], expected)
        missing = request(["verify", cp, "--links"])
        self.assertTrue(missing["winnersOnly"])
        self.assertNotIn("planWarnings", missing)
        b = book([child], [p], 1)
        b["opening"] = dict(at="7", index="0")
        report = request(["verify-book", self.save(b), self.save(Book(b).receipt)])
        self.assertEqual(report["planWarnings"], expected)
        self.assertNotIn("winnersOnly", report)

        p["decision"]["population"] = "people"
        for people in ([A, B], []):
            p["inputs"][0]["rows"] = people
            report = request(["verify", self.save(p), "--links"])
            self.assertNotIn("winnersOnly", report)
            self.assertEqual(report["planWarnings"], [])

    def test_claim_warning_scope(self):
        p = fixture(A)
        p["decision"] = dict(at="1", index="0", population="people")
        p["claim"] = dict(opens="5", until="9", method="test", chain="1")
        plan = Allocation(p)
        journal = dict(janus=VERSION, planHash=plan.hash, resultHash=plan.result_hash, claims=[])
        paths = [self.save(p), self.save(journal)]
        receipt = request(["claims", *paths])
        report = request(["verify-claims", *paths, self.save(receipt)])
        self.assertTrue(report["ok"])
        self.assertNotIn("winnersOnly", report)
        self.assertNotIn("planWarnings", report)

    def test_expected_unit(self):
        parent = fixture(A)
        child = fixture(B, label="later")
        parent["decision"] = dict(at="1", index="0")
        child["decision"] = dict(at="2", index="0")
        first = rec(parent, 1)
        repeat = dict(first, id="repeat", expectedUnit=dict(id="pass", kind="spot"))
        child["inputs"].extend([first, repeat])
        pp = self.save(parent)
        self.assertTrue(request(["verify", self.save(child), "--links", pp])["ok"])
        self.assertEqual(Book(book([parent, child])).receipt["balances"][0]["awarded"], "2")
        # The first edge passes. Check every later edge to the same parent too.
        repeat["expectedUnit"]["id"] = "other"
        doc = self.save(child)
        outcome = self.save(Allocation(child).result)
        self.assertEqual(request(["verify", doc, outcome])["ancestry"], "unchecked")
        report = request(["verify", doc, outcome, "--links", pp])
        self.assertEqual((report["status"], report["ancestry"]), ("disagreement", "incomplete"))
        self.assertNotIn("planWarnings", report)
        self.reject(book([parent, child]), "E_LINK", Book)
        for invalid in (None, {}, dict(kind="spot"), dict(kind="coin6529", assetId=P, decimals="2")):
            repeat["expectedUnit"] = invalid
            self.reject(child, "E_SCHEMA")
            self.reject(book([parent, child]), "E_PLAN", Book)

    def test_decision_bound(self):
        parent = fixture(A)
        parent["claim"] = dict(opens="5", until="9", method="test", chain="1")
        child = fixture(C)
        child["inputs"].append(rec(parent, 6))
        child["decision"] = dict(at="7", index="0", population="people")
        report = request(["verify", self.save(child), "--links", self.save(parent)])
        self.assertEqual((report["status"], report["error"]), ("inconsistent", "E_RECORD"))
        self.assertEqual(len(report["sources"]), 3)
        self.assertEqual(report["sharedPositions"], [])
        expected = [dict(planHash=digest(parent), undated=True),
                    dict(planHash=digest(child), winnersOnly=True, uncheckedUnits=["previous"])]
        self.assertEqual(report["planWarnings"], sorted(expected, key=lambda row: row["planHash"]))

    def test_successor(self):
        earlier = fixture(A)
        child = fixture(A, B)
        child["inputs"] += [rec(earlier, 1), dict(id="now", kind="groups", method="test", source="test",
                                                   rows=[dict(address=A, representative=B)])]
        child.update(successor="now", steps=[grant("previous")])
        report = request(["verify", self.save(child), "--links", self.save(earlier)])
        self.assertEqual(report["successorSources"], [A])
        self.assertEqual(Allocation(child).totals, {B: 1})

    def test_stock(self):
        p = fixture(A)
        child = fixture(B, label="second")
        child["decision"] = dict(at="9", index="1")
        child["inputs"].append(rec(p, 9))
        b = book([child], [p], 1, 2)
        self.reject(b, "E_COMMITTED", Book)
        b["opening"] = dict(at="9", index="0")
        self.reject(b, "E_COMMITTED", Book)
        p["decision"] = dict(at="9", index="0")
        child["inputs"][-1] = rec(p, 9)
        receipt = Book(b).receipt
        report = request(["verify-book", self.save(b), self.save(receipt)])
        self.assertEqual(report["openingEvidence"][0]["attributed"], "1")
        self.assertEqual(report["entry"], "uncommitted")
        self.assertEqual(receipt["balances"][0]["remaining"], "0")
        b["inventory"][0]["capacity"] = "1"
        self.reject(b, "E_INVENTORY", Book)
        b["inventory"][0]["capacity"] = "0"
        self.reject(b, "E_STOCK", Book)
        b["inventory"][0]["capacity"] = "00"
        self.reject(b, "E_SCHEMA", Book)

    def test_append(self):
        self.reject(book([fixture(A)]), "E_COMMITTED", Book)
        first = dict(fixture(A), decision=dict(at="1", index="0"))
        second = dict(fixture(B), decision=dict(at="2", index="0"))
        old = book([first])
        new = book([first, second])
        self.assertEqual(request(["extend", self.save(old), self.save(new)]), Book(new).receipt)
        self.assertEqual(request(["extend", self.save(old), self.save(old)]), {"error": "E_PREFIX"})
        self.assertEqual(request(["extend", "missing", self.save(b"null")]), {"error": "E_SCHEMA"})
        new["plans"][1]["janus"] = "2.0-wd1"
        self.reject(new, "E_PLAN", Book)

    def test_csv(self):
        alias = "x:" + Q
        csv = f'"address",value\r\n"{alias}",4\n'.encode()
        path = self.save(csv)
        rows = [{"address": alias, "value": "4"}]
        self.assertEqual(request(["csv", "scores", EXTERNAL, path]), {"rows": rows, "evidence": sha(csv)})
        t = dict(kind="scores", id="people", source="test", method="test", rows=rows,
                 snapshot=dict(kind="csv", at="1", chain=EXTERNAL, evidence=sha(csv)))
        p = dict(fixture(), chain=EXTERNAL, inputs=[t])
        self.assertEqual(request(["check-csv", self.save(p), "people", path])["planHash"], digest(p))
        self.assertEqual(request(["csv", "scores", EXTERNAL, self.save(csv + csv)]), {"error": "E_CSV"})
        t2 = deepcopy(t)
        t2["id"] = "other"
        t2["rows"][0]["value"] = "3"
        p["inputs"].append(t2)
        self.reject(p, "E_BINDING")

    def test_claims(self):
        p, j = [str(HERE / "examples" / name) for name in ("tickets.json", "claims.json")]
        journal = parse(Path(j).read_bytes())
        receipt = request(["claims", p, j])
        self.assertEqual(receipt["routes"][0]["amount"], "2")
        self.assertEqual(len(receipt["unclaimed"]), 2)
        old = self.save(dict(journal, claims=[]))
        self.assertEqual(request(["extend-claims", p, old, j]), receipt)
        self.assertEqual(request(["extend-claims", p, j, j]), {"error": "E_PREFIX"})
        report = request(["verify-claims", p, j, self.save(receipt), "--result-hash", journal["resultHash"]])
        self.assertTrue(report["ok"])
        bad = request(["verify-claims", p, "bad", "bad", "--result-hash", Q])
        self.assertEqual(bad["status"], "integrity")
        self.assertEqual(bad["planHash"], journal["planHash"])

    def test_compare(self):
        bad = self.save(b"{")
        report = request(["verify", bad, self.save({"error": "E_JSON"})])
        self.assertEqual(report["comparison"], "matched")
        self.assertEqual(report["status"], "rejected")
        self.assertEqual(request(["verify", bad, bad, "--plan-hash", P])["status"], "integrity")
        self.assertEqual(request(["verify", bad, bad])["error"], "E_JSON")
        p = self.save(fixture(A))
        mismatch = request(["verify", p, self.save(b"123")])
        self.assertEqual(mismatch["status"], "disagreement")
        self.assertNotIn("suppliedHash", mismatch)
        wrong = self.save({"error": "E_CAP"})
        for fault in (MemoryError, RecursionError):
            with patch("reader.digest", side_effect=fault):
                interrupted = request(["verify", p, wrong])
            self.assertEqual(interrupted["status"], "limit")
            self.assertIn("resultHash", interrupted)
            self.assertNotIn("comparison", interrupted)
            self.assertNotIn("suppliedHash", interrupted)
        self.assertEqual(request(["verify", p, "--result-hash", P, "--links"])["status"], "integrity")
        for argv in [["plan", p, "--links"], ["verify", "missing"], ["verify", p, "--links", "--links"],
                     ["verify", p, p, "--plan-hash", P, "--plan-hash", P],
                     ["verify-book", "missing", p, "--receipt-hash", "--links"]]:
            self.assertEqual(request(argv)["status"], "usage")

    def test_batch(self):
        path = self.save(fixture(A))
        lines = ["!", "null", '["plan"]', json.dumps(["plan", path])]
        class Input:
            buffer = io.BytesIO(("\n".join(lines) + "\n").encode())
        with patch("sys.stdin", Input()), redirect_stdout(io.StringIO()) as output:
            self.assertEqual(main(["batch"]), 0)
        answers = [json.loads(line) for line in output.getvalue().splitlines()]
        self.assertEqual(len(answers), len(lines))
        self.assertEqual(answers[-1]["allocations"][0]["recipient"], A)

    def test_portfolio(self):
        p = fixture()
        asset = dict(kind="erc20", contract=D, decimals="2")
        t = dict(id="token", kind="balances", source="test", asset=asset,
                 snapshot=dict(chain="1", number="1", hash="0x"+P), rows=[dict(address=A, value="99")])
        other = dict(t, id="coin", snapshot=dict(chain="2", number="1", hash="0x"+Q),
                     asset=dict(kind="native", decimals="1"), mapping=[dict(address=A, recipient=A)])
        p.update(inputs=[t, other], steps=[
            {"id": "sum", "op": "portfolio", "sources": ["coin", "token"], "policy": "test"},
            {"id": "both", "op": "intersect", "sources": ["sum", "coin"]},
            {"id": "either", "op": "union", "sources": ["both", "sum"]},
            {"id": "neither", "op": "exclude", "from": "either", "remove": ["both"]},
            grant("neither")])
        ctx = Allocation(p)
        self.assertEqual(ctx.num["sum"], {A: 1089})
        self.assertEqual(ctx.total, 0)
        p["inputs"][1] = dict(t, id="coin")
        self.reject(p, "E_PORTFOLIO")
        p["inputs"][1]["rows"] = [dict(address=A, value="100")]
        self.reject(p, "E_BINDING")

    def test_record_specific_groups(self):
        p = fixture(A)
        q = fixture(A, label="second")
        child = fixture(B, C)
        first = dict(rec(p, 1), historicalGroups="then")
        second = dict(rec(q, 2, name="next"), historicalGroups="later")
        then = dict(kind="groups", source="test", method="test", id="then",
                    rows=[dict(address=A, representative=B)])
        later = dict(then, id="later", rows=[dict(address=A, representative=C)])
        child["inputs"] += [first, second, then, later]
        child["steps"] = [grant("previous"), grant("next", name="second")]
        self.assertEqual(Allocation(child).totals, {B: 1, C: 1})
        child["inputs"].append(dict(first, id="again", historicalGroups="later"))
        self.reject(child, "E_RECORD")

    def test_syntax_mutations(self):
        p = fixture(A, B)
        p["inputs"] += [rec(fixture(A), 2)]
        p["steps"].insert(0, {"id": "test", "op": "calc", "fn": "sqrt", "args": [{"constant": "1"}],
                              "from": "people"})

        def mutate(obj):
            if isinstance(obj, dict):
                for k, value in obj.items():
                    for replacement in (None, {}, [], True):
                        yield {**obj, k: replacement}
                    for child in mutate(value):
                        yield {**obj, k: child}
            elif isinstance(obj, list):
                for i, value in enumerate(obj):
                    for replacement in (None, {}, [], True):
                        yield [*obj[:i], replacement, *obj[i+1:]]
                    for child in mutate(value):
                        yield [*obj[:i], child, *obj[i+1:]]

        for doc in mutate(p):
            try:
                Allocation(doc)
            except Reject as err:
                self.assertIn(str(err), ["E_VERSION", "E_SCHEMA", "E_RECORD"])

    def test_scale(self):
        p = fixture(*(f"0x{i:040x}" for i in range(1, 10001)))
        p["steps"] = [grant(cap="10000")]
        self.assertEqual(Allocation(p).total, 10000)
        plan = fixture(A)
        files = []
        for i in range(1, 100):
            files.append(self.save(plan))
            child = fixture(A, label=f"n{i}")
            child["inputs"].append(rec(plan, i))
            plan = child
        report = request(["verify", self.save(plan), "--links", *files])
        self.assertEqual(report["parents"], 99)
        self.assertTrue(report["ok"])


if __name__ == "__main__":
    unittest.main(verbosity=2)

# Janus WD23 cross-language trial

A fresh GPT-6.3 Astra agent at high reasoning effort built the [JavaScript reader](reader.cjs) from the [six normative texts](standard.json) alone. The agent also wrote [its own tests](test.cjs) and froze both files before comparison. Both programs here match the submitted bytes. The reader required no corrections.

## Reproduce the comparisons

Use revision `bc0730f063097841719801566648ed5fa5eef10f` with Node.js 22.12.0 and [Python 3.12](../../README.md#check-a-sale-and-its-follow-up). Run these commands from `janus-2.0/`.

```sh
python tests/standard.py
python tests/interop.py trials/wd23/reader.cjs
python tests/stock_matrix.py trials/wd23/reader.cjs
python tests/reciprocal.py
python formal/check.py --reader trials/wd23/reader.cjs
```

All 3,874 [portable requests](../../tests/interop.py) and 112 [raw batch lines](../../tests/wd23.py) agreed. The [inventory matrix](../../tests/stock_matrix.py) added 793 matching comparisons. The [formal comparisons](../../formal/README.md) include 1,511 plans. The adapters rejected 139 before Lean evaluated the others.

## Reverse comparison

The independent tests recorded 193 requests. Their setup also issued 100 plan commands and 100 digest commands to construct an ancestry chain. The [capture script](capture.cjs) intercepts the synchronous calls in a temporary directory and saves their inputs at the time of each call. Both Python readers agreed on all 393 commands. The tests include an award to 10,000 recipients and two successive replacements.

The [boundary checks](../../tests/reciprocal.py) supply a file containing spaces as a plan and as a potential parent. They test 16 and 64 MiB and one byte beyond each size. Above 64 MiB the standalone Python reader reports its local limit. At 64 MiB plus one byte the other two readers still report `E_JSON` for the plan and `unavailable` for the missing parent.

## Additional local evidence

Four overlapping sets covered 12,642 requests. They comprise the 3,874 portable requests, 304 boundary cases, 1,028 generated plans and 7,436 variations. All required fields agreed on the first comparison. These counts include repeated documents and several commands on the same inputs.

All three readers agreed on 689 additional raw lines, 7,004 command variations and 512 opening cases. They detected 3,759 changes to 242 publications. These checks extend the published suite.

## Limits and provenance

The reader uses local files and holds documents in memory. A process failure gives no verdict. The comparison checks offline computation. It cannot establish source authenticity, approval, concurrent acceptance or settlement.

| File | SHA-256 with LF line endings |
| --- | --- |
| `reader.cjs` | `f2f6ca9fda0e6cd0e62a0fa3875d2480388f08bdc466dc6017b930ba294c2bd0` |
| `test.cjs` | `062014c53cda65defd9d8e4d015645e2106115b1a67e64e8eeff579ca7461bc6` |

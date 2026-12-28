# Janus WD21 cross-language trial

A fresh GPT-6.3 Astra agent at high reasoning effort built the [JavaScript reader](reader.cjs) from the [six normative texts](standard.json) alone. The agent wrote its [own tests](test.cjs) and froze the submission before seeing any comparison. The tests passed 254 assertions, including a 10,000-recipient grant and 100 linked parents. The submitted reader required no corrections.

## Later findings

The WD21 reference reader reported `linked` with unchecked ancestry when a caller supplied only a matching digest after the plan path. It also omitted required fields on verification requests with a non-string argument. The original comparisons did not exercise those requests. The independent reader rejected the incomplete command. [WD22](../../README.md#migrating-from-working-draft-21) corrects the reference reader and adds regression cases.

## Reproduce the comparisons

Use revision `eb0248131630059e4d80af3dbc7ac0344c8444ea` with Node.js 22.12.0 and [Python 3.12](../../README.md#check-a-sale-and-its-follow-up). Run these commands from `janus-2.0/`.

```sh
python tests/standard.py
python tests/interop.py trials/wd21/reader.cjs
python tests/stock_matrix.py trials/wd21/reader.cjs
python tests/reciprocal.py
python formal/check.py --reader trials/wd21/reader.cjs
```

The [portable suite](../../tests/interop.py) compared 3,316 requests. The [stock matrix](../../tests/stock_matrix.py) compared another 793. The [formal checks](../../formal/README.md) compared 1,495 plans, including 139 that both adapters rejected before Lean ran. The [capture script](capture.cjs) records the independent suite’s commands and inputs for replay through both Python readers.

## File size limit

Of the 366 reverse requests, 364 gave matching verdicts. Two supplied the same whitespace file of 16 MiB plus one byte. The JavaScript reader reported `limit` before parsing. Both Python readers reported `E_JSON` for direct replay and `unavailable` for the missing parent during ancestry verification. The [reciprocal test](../../tests/reciprocal.py) checks each response separately. It repeats both commands with exactly 16 MiB, where all readers agree.

## Additional local evidence

Four overlapping sets yielded 12,084 matching requests. They comprise the portable suite, 1,028 generated plans, 304 boundary cases and 7,436 additional variations. These counts include repeated documents and different commands on the same document. The local variation sets extend the published suite.

A separate local check changed 242 publications in 3,759 ways. It removed fields, replaced values with null, changed shapes, added fields, duplicated rows and reversed arrays. All three readers reported disagreement in every case.

## Scope and provenance

The trial tests offline computation. It assumes trusted local paths. It leaves source authenticity, approval and settlement unchecked. The file limit applies separately to each document.

| File | SHA-256 with LF line endings |
| --- | --- |
| `reader.cjs` | `ab80019952cc1a27a7ee31c3033c35a8f84467a0b4e300ef25fb50099480dfcc` |
| `test.cjs` | `21881fe1272f35aeb5719d6c4e4f63e527fed3f69990b790cce6f3c7f9b9547a` |

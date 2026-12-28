# Janus WD22 cross-language trial

A fresh GPT-6.3 Astra agent at high reasoning effort built a JavaScript reader from the [six normative texts](standard.json) alone. The agent wrote its [own tests](test.cjs) and froze the submission before the comparison. Those tests exercised 366 calls across 17 commands, including 10,000 recipients and a chain with 100 parents.

## One correction after the comparison

The submitted reader used the input table name as part of a 6529chain coin’s identity. Two tables named `coins` and `another` can describe the same asset. The [display scale rule](../../STANDARD.md) identifies that coin by network and `assetId`.

The error affected five requests in four overlapping sets. Three exercised [the same coin twice in a portfolio](../../vectors/same-native-asset.plan.json). The plan must fail with `E_PORTFOLIO`. Two exercised conflicting decimal scales and must fail with `E_BINDING`. The original reader accepted both plans.

The [reader in this directory](reader.cjs) uses `id` only for spots and rights. To reproduce the submitted reader, reverse this change in `key`.

```diff
- return [c,kind,id,contract,tokenId,assetId,workId,classIndex,serial].join('/');
+ return [c,kind,one(kind,'spot right')?id:undefined,contract,tokenId,assetId,workId,classIndex,serial].join('/');
```

## Reproduce the comparisons

Use revision `b9234cd262cb5c1bb7fe936d2f6d4d7a542fd5b1` with Node.js 22.12.0 and [Python 3.12](../../README.md#check-a-sale-and-its-follow-up). Run these commands from `janus-2.0/`.

```sh
python tests/standard.py
python tests/interop.py trials/wd22/reader.cjs
python tests/stock_matrix.py trials/wd22/reader.cjs
python tests/reciprocal.py
python formal/check.py --reader trials/wd22/reader.cjs
```

The corrected reader agreed on all 3,865 [portable requests](../../tests/interop.py) and 793 [inventory checks](../../tests/stock_matrix.py). The [formal checks](../../formal/README.md) compared 1,511 plans, including 139 that both adapters rejected before Lean ran.

The [capture script](capture.cjs) records the commands and files from the independent tests. Both Python readers agreed on all 366 calls before and after the correction. The [reciprocal test](../../tests/reciprocal.py) also checks a whitespace file at and one byte above 16 and 64 MiB. Both standalone readers report a local limit above 64 MiB per file. The reference reader still parses those inputs.

## Additional local evidence

Four overlapping sets covered 12,633 requests. They comprise the portable suite, 1,028 generated plans, 304 boundary cases and 7,436 variations. The corrected reader agreed on every required field. The counts include repeated documents and different commands on the same document.

All three readers detected 3,759 changes to 242 published results and receipts. They also agreed on 7,004 command variations and 512 initial books. These local checks extend the published suite.

## Scope and provenance

The trial assumes trusted local paths. It checks offline computation. It leaves source authenticity, approval and settlement unchecked.

| File | SHA-256 with LF line endings |
| --- | --- |
| Submitted reader | `c12b50fe46906c37c6873e0c360c96b5bf0292b1a622f312f0829d8902ac020c` |
| Corrected `reader.cjs` | `b5c4d1c0a0fa4195eaadc97d9b8da24aa120f5fd4edbd19f6b3c9c12507dc0a0` |
| `test.cjs` | `0bfd9f4eb1dee3e889851189c09b300792e013cf65d6016757d0cb758e3642aa` |

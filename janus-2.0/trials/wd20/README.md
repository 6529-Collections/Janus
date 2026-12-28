# Janus WD20 cross-language trial

A fresh GPT-6.3 Astra agent at high reasoning effort wrote the JavaScript reader using the [six normative texts](standard.json) alone. It had no access to other readers, schemas, fixtures or earlier reviews. It finished its own tests and froze the implementation before comparison. The first submission required no changes.

## Later findings

A later review found two cases outside the original comparisons. The WD20 JavaScript reader rejects different scores at the same block with `E_BINDING`. It also disagrees with the Python readers on the first error for an EVM asset history without a calendar on a non-EVM destination. The WD20 text gave conflicting address rules. The archived code preserves those results. [WD21](../wd21/README.md) distinguishes scores from asset facts and checks wallet syntax before network compatibility.

## Reproduce the comparisons

Use revision `3ca940baf494c86c9c6361064529a5a3912d3258` with Node.js 22.12.0 and [Python 3.12](../../README.md#check-a-sale-and-its-follow-up). Run these commands from `janus-2.0/`.

```sh
python tests/standard.py
python tests/interop.py trials/wd20/reader.cjs
python tests/stock_matrix.py trials/wd20/reader.cjs
python tests/reciprocal.py
python formal/check.py --reader trials/wd20/reader.cjs
```

The last command requires the [Lean tools](../../formal/README.md#run-the-allocation-checks). The [capture script](capture.cjs) replays the JavaScript tests in a temporary directory. Running `node trials/wd20/test.cjs` directly leaves synthetic data in the ignored `cases/` folder.

## Results

| Comparison | Requests | Required differences |
| --- | ---: | ---: |
| Portable suite | 2,950 | 0 |
| Generated plans | 1,028 | 0 |
| Earlier cases adapted to WD20 | 7,436 | 0 |
| Unit and limit checks | 304 | 0 |
| Stock matrix | 793 | 0 |
| JavaScript cases replayed in both Python readers | 569 | 0 |

The first four sets overlap. The 7,436 adapted cases and 304 unit checks came from separate local review runs. The repository includes the other suites. The [formal comparison](../../formal/README.md#results) counts the generated plans again.

A local review also changed 241 publications in 3,744 ways. It removed fields, replaced values with null, changed shapes, added fields, duplicated rows and reversed arrays. All three readers reported disagreement in every case.

The JavaScript suite covers all 16 commands and includes a 10,000-row grant and a chain of 100 plans. Each file has a 64 MiB limit. Finite agreement does not establish complete conformance, independent maintenance or the accuracy of the source data.

## File identity

| File | SHA-256 |
| --- | --- |
| [Reader](reader.cjs) | `b739381fd824b1dc7794c3fec56648241379cac958d61653666018ac77f9fb4a` |
| [Tests](test.cjs) | `e4c803c34452d184ed0f0af2750204bdd04790879bcd9e06e4ad1ffa90506e2e` |

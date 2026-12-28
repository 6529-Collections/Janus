# Janus WD18 cross-language trial

This historical record covers WD18. Use revision `103fd71d2bec7f4ad92766b1685ac4d858acf4fc` for the packaged documentation and the tested revision below for reproduction.

A fresh GPT-6.3 Astra agent implemented the [six frozen texts](standard.json) in JavaScript at high reasoning effort. The agent received a command interface and no other reader, schema, fixture or comparison output. The first submission needed no corrections. The comparisons cover revision `2d73b766dd91dcef2b466ea6ce32bab07828a250`. The [reader](reader.cjs) retains its original bytes. The [test file](test.cjs) drops a trailing blank line.

| File | SHA-256 |
| --- | --- |
| `reader.cjs` | `04989b937ddbc1bf31f273c4a3de7f0eb954be3a3ffbe52ae46d343b0952306d` |
| Original `test.cjs` | `7e40ec6d96d52013012400c85a22e6e028ced95d4598a578ced2ddd54e7773e6` |
| Repository `test.cjs` | `37b32d1db1df87e5dc5c01445ce58e54ecb7e9ddf41e4bdf27c308f68c4d51c4` |

## Forward comparison

Run from `janus-2.0` after [setting up the checks](../../STRESS.md#run-the-checks). The trial used Node.js 22.12.0.

```sh
python tests/interop.py trials/wd18/reader.cjs
python tests/stock_matrix.py trials/wd18/reader.cjs
python formal/check.py --reader trials/wd18/reader.cjs
```

The first reader agreed on 2,754 portable requests, 1,028 generated plans, 7,436 adapted cases and 304 unit checks. These sets overlap. The last two came from local review runs. The inventory matrix added 793 comparisons. See the [formal results](../../formal/README.md#results) for the scope of the Lean comparison.

## Reverse comparison

```sh
python tests/reciprocal.py
```

The [capture script](capture.cjs) runs the submitted tests in a temporary directory. It records each request and its input bytes. Both Python readers agreed on all 312 requests across 14 commands, including a 10,000-row plan and 100 parents plus the root.

The reader limits each file to 32 MiB. It holds the candidate pool in memory without an aggregate byte limit. These comparisons cover required results and report fields. They cannot establish conformance on every possible input or authenticate external observations.

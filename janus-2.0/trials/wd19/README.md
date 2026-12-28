# Janus WD19 cross-language trial

This historical trial covers WD19. Use its recorded revision to reproduce the commands below.

A fresh GPT-6.3 Astra agent at high reasoning effort wrote a JavaScript reader from the [six normative texts](standard.json) alone. The command interface is part of the standard. The agent had no access to another reader, schemas, fixtures or previous comparisons. It froze the reader and tests before the first exchange.

## Reproduction

Use revision `1ffdbacac351634753e27928d037a3bd99e6364f` with Node.js 22.12.0 and the [Python setup](../../README.md#check-a-sale-and-its-follow-up). Run these commands from `janus-2.0/`.

```sh
python tests/interop.py trials/wd19/reader.cjs
python tests/stock_matrix.py trials/wd19/reader.cjs
python tests/reciprocal.py
python formal/check.py --reader trials/wd19/reader.cjs
```

The last command requires the [Lean setup](../../formal/README.md#run-the-allocation-checks). The [capture script](capture.cjs) runs the JavaScript tests in a temporary directory. Running `node trials/wd19/test.cjs` directly leaves synthetic inputs in the ignored `cases/` directory.

## Results

| Comparison | Requests | Required differences |
| --- | ---: | ---: |
| Portable suite | 2,840 | 0 |
| Plans from the Lean harness | 1,028 | 0 |
| Earlier cases adapted to WD19 | 7,436 | 0 |
| Unit and limit checks | 304 | 0 |
| Stock matrix | 793 | 0 |
| JavaScript cases replayed in Python | 288 | 0 |

The first four sets overlap. The 7,436 adapted cases and 304 unit checks came from local review runs. The repository includes the other suites. A separate [formal comparison](../../formal/README.md#results) counts the generated plans again.

A separate local run changed 240 published results and receipts in 3,726 ways. It omitted fields, substituted nulls, changed shapes, duplicated rows, reversed arrays and added fields. All three readers reported disagreement in every case.

The JavaScript tests supplied `book` without a path. The Python comparison harness tried to read a missing argument. The harness now returns `usage` and checks missing and extra arguments before file access. The reader submission required no changes to its logic.

## File identity

The repository copies use LF line endings and omit trailing whitespace. The digests identify those copies.

| File | SHA-256 |
| --- | --- |
| [Reader](reader.cjs) | `d76b9cbc547cfd95639049b5f7786d2f58138b9e869f232b3d68ec5b1b66ac88` |
| [Tests](test.cjs) | `2338c207b83f9ff076661c55ad1b86f906bfa0985704bdb0ae11ad8c11101308` |

Each input file has a 64 MiB limit. The reader assumes trusted local paths and sufficient memory. This trial checks agreement on supplied documents. It cannot establish input completeness, authorization or settlement. Separate authorship by a coding agent leaves independent maintenance and external review open.

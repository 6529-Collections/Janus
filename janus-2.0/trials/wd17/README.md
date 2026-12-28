# Janus WD17 cross-language trial

This historical record covers WD17. Revision `5274f2090287` added the review record to the tested revision below. The commands, tests and normative texts are identical in both revisions.

A fresh coding agent implemented Janus 2.0 in JavaScript from the [six frozen texts](standard.json) and a command interface. The agent received no other implementation, schemas, fixtures or comparison results. The first submission passed all 879 of its own assertions. It needed no changes after comparison.

The files in this directory use LF line endings and omit trailing blank lines. The SHA-256 digests below identify those bytes. The [manifest](standard.json) identifies the normative inputs in the same encoding.

| File | SHA-256 |
| --- | --- |
| [Reader](reader.cjs) | `52c7b4c017fd4177f896fe0767aa44953bac9715566925982084a09d6f594c46` |
| [Tests](test.cjs) | `ca4e1afd1614026ce7df4abbde1dd901170beb09363153b6c373cd2697d8a9ff` |

## Reproduce the checks

Use revision `ed9aeab49750e83d380f073efc5b56252274e60d` with Node.js 22.12.0 and the [Python setup](../../README.md#check-a-sale-and-its-follow-up). From `janus-2.0/` run the following commands.

```sh
node trials/wd17/test.cjs
python tests/interop.py trials/wd17/reader.cjs
python tests/stock_matrix.py trials/wd17/reader.cjs
python tests/reciprocal.py
```

With the [Lean toolchain](../../formal/README.md#run-the-allocation-checks) installed, run `python formal/check.py --reader trials/wd17/reader.cjs`. This compares 1,492 plans, including rejected inputs. Lean evaluates the 1,353 that pass preparation.

## Forward comparison

The [portable suite](../../tests/interop.py) compares complete execution results, errors and required verification fields. The two Python readers and this reader agreed on all 1,937 requests, including the [72 WD17 cases](../../tests/wd17.py). The [stock matrix](../../tests/stock_matrix.py) adds 793 comparisons of balances and rejection codes.

A claim at second 70 illustrates the change. The registrar carries the original award at 60. The award expires at 100. A second correction at 200 accepts the journal that includes the claim at 70. Replacing the entry at 51 with one at 50 fails the prefix check, even though both times fall within the original claim window.

## Reverse comparison

The [capture script](capture.cjs) records the bytes supplied to each direct command before the tests overwrite or remove their temporary files. The [reverse test](../../tests/reciprocal.py) replays all 971 distinct requests, including invalid commands, a 10,000-recipient grant and a chain of 100 parents.

Both Python readers agreed on all 971. JavaScript returned the same verdict on 966. Five requests used a file containing 32 MiB plus one byte of zeros. The JavaScript reader declined that file with `limit`. The Python readers parsed it as malformed input.

| Role of the oversized file | Python outcome |
| --- | --- |
| Plan | `E_JSON` |
| Parent candidate with no usable match | `unavailable` |
| Published allocation | `integrity` |
| Journal with an unreadable publication | `unavailable` |
| Published replacement report | `integrity` |

At exactly 32 MiB all three readers agreed on all five requests. The 128-container JSON rule applies independently of local resource limits.

## Scope

The reader covers the core, asset outputs, 6529chain, external identities, claims and inventory. It uses only Node.js built-ins. It limits each file to 32 MiB and a JSON document to 500,000 values. It allows a million CSV separators and line feeds combined, a million cumulative sequence entries per plan and four million candidate and argument pairs per calculation. It also bounds combined entries in `sources` or `remove` at four million per operation. Unexpected exceptions stop the reader without a verdict.

This trial checks agreement on supplied data. It cannot establish who controls an account, when a commitment became public or whether a registrar has supplied the latest journal. A separate implementation by a coding agent also leaves independent maintenance and outside review open.

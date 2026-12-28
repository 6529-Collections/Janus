# Janus WD16 cross-language trial

This historical record covers WD16. Use revision `97bc4feb77f2` for its commands, tests and normative texts.

A separate coding agent implemented WD16 in JavaScript from the six normative texts and a command interface. It had no access to the maintained readers, earlier trials, fixtures, schemas or conformance tests. The [manifest](standard.json) gives the SHA-256 digest of each input text with LF line endings.

## First submission

The first reader passed 251 of its own assertions. It reproduced all allocation decisions, inventory transitions and rejection codes in the comparison. It omitted required review fields on nine invalid verification commands. The same commands appeared in two suites.

The interface instructions had specified a two-field usage error. [Review scope](../../STANDARD.md#review-scope) requires the verifier to identify the unchecked evidence even on failure. The implementer received that clarification without comparison data. The revision changed failure reporting and added tests. It left allocation and inventory calculations unchanged.

| Reader | SHA-256 |
| --- | --- |
| First submission | `2a58a62868aec608d184ffdd96fda5b47d770fe0685f3800ce59b3f90c742a7e` |
| Revised submission before Git line conversion | `a79dbfa947a02f6bc406d7617b67090d6c7623dfb2d20a1f7c6b10bf82931a56` |
| [Revised reader with LF line endings](reader.cjs) | `38ceddccea897b97a85e7a4e7d5aabdfc71f43aa26ef6809df61f353c95ca866` |

## Reproduce the comparison

Use Node.js 22.12 and the [Python setup](../../README.md#check-a-sale-and-its-follow-up). Start in `janus-2.0/`. The [reverse test](../../tests/reciprocal.py) runs the [implementer’s tests](test.cjs) and captures the generated documents before cleanup.

```sh
python tests/interop.py trials/wd16/reader.cjs
python tests/reciprocal.py
python tests/stock_matrix.py independent/reader.py trials/wd16/reader.cjs
```

The revised reader passed 257 assertions, including a 10,000-account grant and 100 distinct ancestors. It matched all 1,819 portable requests and all 793 inventory and timestamp cases. See the [comparison record](../../STRESS.md#wd16-independent-trial) for the larger review runs.

## Differences at the depth limit

Both Python readers agreed with 337 of 340 distinct non-usage requests from the JavaScript tests. Three requests supply an array nested 260 levels deep. The JavaScript reader stops at depth 256.

| Document | JavaScript | Both Python readers |
| --- | --- | --- |
| Plan | `limit` | `E_SCHEMA` |
| Sole parent candidate | `limit` | `unavailable` |
| Published result | `limit` | `disagreement` |

The reverse test checks each difference. At depth 256 all three readers agree on the same three requests. A local refusal cannot establish a document’s validity.

The JavaScript reader also limits files to 64 MiB, parsed values including keys to two million per document and CSV lines to two million. It permits two million cumulative step output rows per plan and 50 million candidate scans per matching step. Use trusted paths and separate process limits for untrusted workloads. Replay cannot authenticate the closing journal, the authority to release inventory or settlement.

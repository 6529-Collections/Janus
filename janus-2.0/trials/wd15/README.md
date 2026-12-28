# Janus WD15 cross-language trial

An independent coding agent wrote a JavaScript reader from the [six normative texts](standard.json) and a command interface. It had no access to either Python implementation, the schemas, the conformance suite or prior trials. The manifest records the SHA-256 digest of each input text with LF line endings. Use revision `65d0fb6b23403af19698645464d6733a97ba34a3` to reproduce those bytes. The subsequent edit to [deferred claims](../../EXTERNAL.md#4-deferred-claims) split the opening time rule into shorter sentences.

The [JavaScript reader](reader.cjs) and [original tests](test.cjs) each omit one trailing blank line from the first submission. Restoring that final LF gives the original reader's SHA-256 digest `c3816de1011dc1818ca17c93dc22ab3b88331ec7d371c5de1884df42a32dae09`. The separate [capture script](capture.cjs) records requests for comparison in the other direction. This directory preserves evidence for WD15. Use the [maintained readers](../../README.md) for ongoing development.

## Reproduce the trial

Use the WD15 checkout at `5c69ff7ea344dfbb28787374ec3c71c68147d0f8` for these commands. Later readers reject this wire version. Run from `janus-2.0/` with Node.js 22.12 and the [Python dependencies](../../README.md#check-a-sale-and-its-follow-up). The JavaScript reader uses only Node.js built-ins.

```sh
node trials/wd15/test.cjs
python tests/interop.py trials/wd15/reader.cjs
python tests/reciprocal.py
python tests/stock_matrix.py independent/reader.py trials/wd15/reader.cjs
```

The original tests passed 448 assertions. The portable suite found no differences in required fields across 1,758 requests. All three readers agreed on 768 combinations of releases, commitments and capacity and on 25 pairs of block timestamps. The [stock tests](../../tests/stock_matrix.py) calculate expected balances and rejection codes separately.

## Where the readers differ

Both Python readers matched 542 of 545 distinct requests from the JavaScript tests. The other three use the same JSON value nested 200 levels deep. The JavaScript reader stops at its local depth limit of 192.

| Role of the nested document | JavaScript | Both Python readers |
| --- | --- | --- |
| Plan | `limit` | `E_SCHEMA` |
| Only candidate for a required parent | `limit` | `unavailable` |
| Published result | `limit` | `disagreement` |

The [reverse comparison](../../tests/reciprocal.py) checks each difference and repeats the requests at depth 100. All three readers then agree. A local refusal leaves the document unclassified. An issuer cannot treat that refusal as evidence that the document is invalid.

## Limits of the evidence

The JavaScript reader limits each file to 32 MiB. It allows 500,001 CSV line feeds, one million parsed JSON values and one million current table rows plus step output entries per request. Input bytes and selected loops share a budget of 60 million work units. These limits belong to this implementation. Use trusted local paths and isolate untrusted workloads.

The [full comparison record](../../STRESS.md#wd15-independent-trial) distinguishes the portable checks from additional review runs. Agreement cannot establish source authenticity, authority to release inventory or settlement. Two implementations can also share an interpretation error.

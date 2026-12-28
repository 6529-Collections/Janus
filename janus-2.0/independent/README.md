# Janus 2.0 standalone reader

Use this reader to calculate an allocation from a local plan or compare a publication with an independent replay. Supply the parent plans to check earlier decisions. The reader never follows references from document text, signs requests or submits transactions.

This implementation began as a separate reader of the WD12 specification. It supports the core, asset output, 6529chain, external identities and claims, and shared inventory. WD21 checks carried awards, replacement reports and the rules committed before a draw. See the [standard](../STANDARD.md) for conformance. See the [WD21](../STRESS.md#wd21-independent-trial) and [WD15](../trials/wd15/README.md) trials for independent JavaScript implementations.

**Working Draft 21** · `2.0-wd21` · Python 3.12 · Standard library only

## Try the synthetic ticket queue

Run these commands from `janus-2.0/independent/` with Python 3.12.

```sh
python -B reader.py plan examples/tickets.json
python -B reader.py claims examples/tickets.json examples/claims.json
python -B test_reader.py
```

The [queue](examples/tickets.json) has three people and five tickets. Each asks for two. The first round gives everyone one ticket. The second round gives one more to the first two people. Compare queue order with result order.

| Queue position | Address | Tickets | Position in `allocations` |
| ---: | --- | ---: | ---: |
| 1 | `0x33…` | 2 | 3 |
| 2 | `0x22…` | 2 | 2 |
| 3 | `0x11…` | 1 | 1 |

The result lists amounts in ascending address order, so it reads **1, 2, 2**. The [journal](examples/claims.json) routes both tickets for `0x33…` to `0x44…` at second 101, exactly when claims open. The other two allocations remain unclaimed.

## Verify a publication

The [two-round sale](../../EXAMPLES.md#who-gets-a-second-chance) gives one spot to an entrant who lost the first round. From the same directory, compare the published result and supply the original sale as a parent.

```sh
python -B reader.py verify ../vectors/consolation.plan.json ../vectors/consolation.result.json --links ../vectors/holder-roster.plan.json
```

Expect `status` to be `matched` and `ancestry` to be `verified`. Omit the parent and the entire `--links` option to reproduce the follow-up alone. The status still reads `matched`, but ancestry is now `unchecked`. Neither run authenticates the issuer or establishes that every eligible holder entered.

## Interface

Pass a command to `python -B reader.py` from this directory. Use paths to local documents. An extension takes the old path first and validates the candidate first.

```text
plan PLAN
digest FILE
commit-seeds PLAN
book BOOK
extend OLD_BOOK NEW_BOOK
replace OLD_BOOK NEW_BOOK [JOURNAL ...]
carry BOOK PLAN JOURNAL
verify-replacement OLD_BOOK NEW_BOOK REPORT [JOURNAL ...] [PINS]
check-seeds PLAN DIGEST [EVENT_AT]
csv KIND CHAIN CSV
check-csv PLAN ID CSV
claims PLAN JOURNAL
extend-claims PLAN OLD_JOURNAL NEW_JOURNAL
verify PLAN RESULT [PINS] [--links PARENT ...]
verify PLAN [PINS] --links [PARENT ...]
verify-book BOOK RECEIPT [PINS]
verify-claims PLAN JOURNAL RECEIPT [PINS]
batch
```

### Pinning approved documents

Obtain the expected digests independently. Place the optional pins after document paths and before any `--links`. Each option consumes one literal digest.

| Verification command | Accepted options |
| --- | --- |
| `verify` | `--plan-hash`, `--result-hash` |
| `verify-replacement` | `--previous-hash`, `--book-hash`, `--receipt-hash` |
| `verify-book` | `--book-hash`, `--receipt-hash` |
| `verify-claims` | `--plan-hash`, `--result-hash`, `--journal-hash`, `--receipt-hash` |

For claims, the result pin identifies the underlying allocation. The receipt pin identifies the published routing outcome. See the [comparison order](../STANDARD.md#verification-reports) for failures involving several documents.

### Exit status and batch processing

Single commands write one JSON value and return zero on success. An invalid document gives an error object. Incomplete processing or invalid usage gives a status. Verification reports separate execution, comparison and ancestry.

Batch takes one UTF-8 JSON array of strings per line on standard input. For example, the following requests can share a stream.

```jsonl
["plan","examples/tickets.json"]
["verify","examples/tickets.json","--links"]
["claims","examples/tickets.json","examples/claims.json"]
```

A batch writes one response per line and exits zero after processing all requests. Check each response.

Use `digest FILE` to hash canonical JSON. A parsed number or null anywhere in the document gives `E_DIGEST`. Use `commit-seeds PLAN` to prepare the zero-seed projection and its digest before a draw. Static validation still applies. No award step runs.

The `carry` report includes the checked book digest, the original receipt and an `outstanding` row for each unrouted award. A successful `verify-book` reports `continuity` as `unchecked`. Compare the handover separately with `verify-replacement`.

For `check-seeds`, supply the last event’s availability second as a decimal integer. After a matching commitment, a missing decision, an invalid second or a late event gives `E_SEED`. Omit the argument to check only the commitment. See [event timing](../STANDARD.md#checking-a-seed-commitment).

### Resource limits

Local file input is limited to 64 MiB per document or CSV. The reader holds replay data in memory. The wire format permits 128 open containers. Opening a 129th gives `E_JSON`. Python recursion and memory limits are separate constraints on processing large graphs. Use a resource-bounded worker for untrusted inputs.

## Scope and tests

`wire.py` handles byte parsing and digests. `shape.py` enforces the static checks through mapping coverage. `identity.py` handles historical attribution, graph facts and time. `engine.py` evaluates steps and accounts for awards. `inventory.py` calculates stock receipts. `external.py` imports CSV and routes claims. `reader.py` controls file access order, comparisons and ancestry traversal.

The synthetic tests include a 10,000-row exact grant and a 100-plan chain with one winner per plan. They also cover native standings, historical changes, ordinary and successor attribution, weighted selection, inventory, claim windows, malformed documents, pin failures and batch isolation.

These tests give local evidence only. Offline replay leaves provenance, authority, concurrent acceptance, fulfillment and settlement unchecked. See [implementation assumptions](ASSUMPTIONS.md).

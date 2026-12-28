# Janus 2.0 WD14 offline reader

This Python 3.12 implementation executes and verifies `2.0-wd14` plans. It supports core, asset output, 6529chain, external identities and claims, and shared inventory. It uses only the standard library. It never follows references from document text, signs requests or submits transactions.

This reader began as a separate implementation of WD12. The WD14 revision adds unit checks on parent links and reports warnings for every reached decision.

## Try the synthetic ticket queue

Run these commands from `janus-2.0/independent/` with Python 3.12.

```sh
python -B reader.py plan examples/tickets.json
python -B reader.py claims examples/tickets.json examples/claims.json
python -B test_reader.py
```

The queue has three people and five tickets. Each asks for two. The first round gives everyone one ticket. The second round gives one more to the first two people. Results are sorted by address, so the final amounts read 1, 2, 2. The example journal routes the first person's two tickets to another address at the exact opening time. The other two allocations remain unclaimed.

## Interface

Pass a command to `python -B reader.py` from this directory. Use paths to local documents. An extension takes the old path first and validates the candidate first.

```text
plan PLAN
book BOOK
extend OLD_BOOK NEW_BOOK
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

The verification commands take optional digest pins after document paths, before any `--links`. Each option consumes one literal digest. Plan verification accepts `--plan-hash` and `--result-hash`. Book verification accepts `--book-hash` and `--receipt-hash`. Claim verification accepts `--plan-hash`, `--result-hash`, `--journal-hash` and `--receipt-hash`. The result pin for claims identifies the underlying allocation.

Single commands write one JSON value and return zero on success. An invalid document gives an error object. Incomplete processing or invalid usage gives a status. Verification reports separate execution, comparison and ancestry.

Batch takes one UTF-8 JSON array of strings per line on standard input. For example, the following requests can share a stream.

```jsonl
["plan","examples/tickets.json"]
["verify","examples/tickets.json","--links"]
["claims","examples/tickets.json","examples/claims.json"]
```

A batch writes one response per line and exits zero after processing all requests. Check each response. Local file input is limited to 64 MiB per document or CSV. The reader holds replay data in memory. Deep JSON and large graphs can hit Python recursion or memory limits. Use a resource-bounded worker for untrusted inputs.

## Scope and tests

`wire.py` handles byte parsing and digests. `shape.py` enforces the static checks through mapping coverage. `identity.py` handles historical attribution, graph facts and time. `engine.py` evaluates steps and accounts for awards. `inventory.py` calculates stock receipts. `external.py` imports CSV and routes claims. `reader.py` controls file access order, comparisons and ancestry traversal.

The synthetic tests include a 10,000-row exact grant and a 100-plan chain with one winner per plan. They also cover native standings, historical changes, ordinary and successor attribution, weighted selection, inventory, claim windows, malformed documents, pin failures and batch isolation. These tests give local evidence only. Offline replay leaves provenance, authority, concurrent acceptance, fulfillment and settlement unchecked. See [implementation assumptions](ASSUMPTIONS.md).

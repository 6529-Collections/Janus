# Janus 2.0 formal verification

A recipient can win twice and still have one personal limit across both phases. Lean checks a proof of that limit for every accepted allocation in the model. It also checks the plan budget and the total after combining awards.

Two issuers can each see one place left. The TLA+ model specifies how a single authority compares the current inventory and records a decision in one action. The second issuer must then check its request against the updated register. TLC explores every reachable state in the [four finite configurations](#state-space).

The [property register](PROPERTIES.md) links each claim to its assumptions and evidence. The [standard](../STANDARD.md) governs conformance. To reproduce the results, run the [allocation checks](#run-the-allocation-checks) and the [acceptance checks](#run-the-acceptance-checks) separately.

**Working Draft 14** · `2.0-wd14`

## Results

The plan comparisons cover 351 examples, 99 distinct plans from books and 1,028 generated plans. Together they account for the 1,478 inputs described [below](#where-the-proof-begins). Book and claim comparisons also check the receipts the Python readers produce from the allocations.

| Check | Observed result |
| --- | --- |
| Lean | Compiled all modules and checked the axiom dependencies of 47 declarations. |
| [Plan examples](../vectors/index.json) | All 351 matched. Both adapters rejected 119 during validation. Lean evaluated 232 covering all 17 operations. |
| [Inventory books](../books/index.json) | All 91 receipts matched. Of 99 distinct embedded plan inputs, both adapters rejected four and Lean evaluated 95. |
| [Claim journals](../external/) | All 14 receipts matched. |
| [Generated plans](cases.py) | All 1,028 matched. Both adapters rejected 12 unknown references. Lean evaluated 1,016 plans, including 36 expected rejections. The generator varies calendars, participation, signed calculations, matching, splitting, grants and draws. |
| Second reader | The second WD14 reader agreed on all 1,478 plan comparisons, including embedded and generated cases. |
| [Lifecycle](tla/Lifecycle.tla) | All eight invariants held in four bounded runs. All 17 negative controls detected their target violations across 15 distinct faults. The runner also reached all 11 witness histories. |

## Run the allocation checks

Use Python 3.12 and [Lean 4.24.0](https://github.com/leanprover/lean4/releases/tag/v4.24.0).
Run these commands from `janus-2.0/formal/` with `lean` on the path.

```sh
python -m pip install jsonschema==4.25.1
python -B check.py --reader ../independent/reader.py
```

[The runner](check.py) copies the Lean sources and the toolchain pin to a
temporary directory. It treats warnings as errors. For the declarations in
[Proofs.lean](lean/Proofs.lean), the runner allows Lean’s standard `propext`,
`Classical.choice` and `Quot.sound` axioms. Any other axiom fails the check.

A run without `--reader` compares the model against the checked-in examples and
[Python reader](../replay.py). To repeat the additional comparison, pass a
separate Python reader with `--reader path/to/reader.py`. The runner invokes
it with `batch` and sends one JSON array `["plan", "path"]` per line. Each
response is one complete result or error object on its own line. The [second reader](../independent/README.md) uses only the Python standard library.

### Where the proof begins

The [reference adapter](bridge.py) and a [second adapter](independent_bridge.py) each prepare all 1,478 plans. The first uses the reference reader’s tables. The second uses the other reader’s parser and reconstructs historical balances by recounting the wallets at each event. The runner requires both to produce the same prepared input or the same preflight rejection. It also confirms that disabling grouping or calendar projection in one adapter causes a mismatch.

Across these cases, 135 plans failed during preparation. The [Lean evaluator](lean/Engine.lean) ran on the remaining 1,343 agreed inputs. Python supplies the plan digest and SHA-256 samples. The proofs begin after preparation. Two adapters help detect errors in that step, but agreement on a finite test set cannot establish its correctness for every input.

The [evaluator](lean/Engine.lean#L310) uses the maximum unsigned 256-bit integer, `2²⁵⁶ − 1`, for an omitted budget or recipient ceiling. Only a specified limit gives a tighter bound. Step caps still apply.

The [numeric accessor](lean/Selection.lean#L19) also returns its fallback if it cannot parse a field. The adapters must reject invalid amounts before evaluation. The proof of the ledger bounds assumes that preparation succeeded.

Lean can ask for more draw samples. The runner starts at 128 per draw and
doubles the stream up to 8,192. Exhaustion at that limit stops the test.
It produces no WD14 verdict. The model favors readable lists and small inputs.
Use the [scale checks](../STRESS.md) to assess the Python implementation.

The Python book and claim readers use the model’s allocation results during
receipt checks. Python still validates the documents and computes the receipts.
Tests compare the full JSON objects. They cannot prove equivalence between the
English rules, the adapter and the two implementations.

## Run the acceptance checks

Use Java 21 and the `tla2tools.jar` asset from
[TLA+ tools 1.8.0](https://github.com/tlaplus/tlaplus/releases/tag/v1.8.0).
The SHA-256 digest of the jar used here was
`660e7b331afbf57249801377f8352d12d953c838bf94e1dedd6b4c42bc6766c8`.
Set `TLA2TOOLS` to the jar’s absolute path, then run the following command.

```sh
python -B tla/check.py
```

The [base configuration](tla/Lifecycle.cfg) has one supply pool, three distinct
one-unit obligations and capacity two. The runner also varies the bound on corrections and the claim windows. A paused request can span several completed transactions.
A key identifies an obligation across revisions. A claim records an accepted
route. It says nothing about payment.

A proposal specifies the current heads, releases and disputed keys. Intake
closes before approval. If the heads have changed, the issuer must replace
the stale proposal. Approval binds the proposed terms to the captured heads.
The correction consumes that approval and reopens intake. An issuer can withdraw an unapproved proposal and reopen intake without advancing the revision.

### State space

Each configuration has capacity two. A claim records the time and the revision that accepted it. A later correction leaves that evidence intact.

| Clock and claim windows | Keys | Maximum corrections | Distinct states | Depth |
| --- | ---: | ---: | ---: | ---: |
| Fixed at 0 | 3 | 2 | 112,235 | 15 |
| Fixed at 0 | 3 | 3 | 433,678 | 19 |
| Shared window [1, 3) | 2 | 2 | 79,988 | 17 |
| First [50, 100), then [101, 200) | 3 | 1 | 177,156 | 17 |

The shared window tests decisions at times 0 through 3. The [issuer handover](../ISSUER.md) uses times 49, 50, 99, 100, 101, 199 and 200. It combines competition for a final place with a change of windows. A request prepared during the old window must pass the current checks at the time of acceptance.

[The runner](tla/check.py) checks the jar digest, state counts and depths.
Separate runs confirm that 11 histories are reachable.

### Competing requests and corrections

- A claim already exists when another claim pauses and a correction releases its key.
- A correction puts a paused claim’s key in dispute.
- An offer goes stale before closure.
- Three corrections dispute a key, resolve the dispute and release the key.
- The issuer withdraws a current proposal during closure.
- Intake reopens without a correction.

### Decisions at the claim window boundaries

- A claim succeeds at the opening time.
- A pending claim expires while its predecessor stays current.
- Intake refuses a claim at time 100 without changing the old head.
- A pending claim from the earlier revision fails at 101 even though a new submission would qualify.
- One claim succeeds at 99. The authority releases a different obligation and accepts its replacement at 101.

### Assumptions about the issuer

The model assumes one authority can serialize writes. It abstracts each head
as a revision and append counts along a single history. It does not check
consensus, signatures, progress, partial payments or a deployed service.
Run these checks manually when allocation or acceptance rules change.

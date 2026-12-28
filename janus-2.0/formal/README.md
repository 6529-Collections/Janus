# Janus 2.0 formal checks

A recipient who wins twice still has one personal limit across both phases.
Lean checks a proof of that limit for every accepted allocation in the model.
It also checks the plan budget and the total after combining awards.

Two issuers can each see one place left. TLA+ models their competing requests.
The accepting authority compares the current head and commits in one action.
The second issuer must then check the request against the updated register.

The [property register](PROPERTIES.md) links each claim to its evidence.
The [WD13 text](../STANDARD.md) governs conformance. These checks use
the proposed wire version `2.0-wd13`.

## Results

| Check | Observed result |
| --- | --- |
| Lean | Compiled all modules and checked the axiom dependencies of 39 declarations. |
| [Plan examples](../vectors/index.json) | All 347 matched. Python rejected 119 during validation. Lean evaluated 228 covering all 17 operations. |
| [Inventory books](../books/index.json) | All 90 receipts matched. Of 97 distinct embedded plan inputs, Python rejected four and Lean evaluated 93. |
| [Claim journals](../external/) | All 14 receipts matched. |
| [Generated plans](cases.py) | All 1,028 matched. Python rejected 12 unknown references. Lean evaluated 1,016 plans, including 36 expected rejections. The generator varies calendars, participation, signed calculations, matching, splitting, grants and draws. |
| Second reader | The second WD13 reader agreed on all 1,472 plan comparisons, including embedded and generated cases. |
| [Lifecycle](tla/Lifecycle.tla) | TLC explored 97,856 distinct states to depth 15 with two revisions and 354,598 to depth 19 with three. A timed run reached 67,884 states at depth 17. All eight invariants held. Thirteen deliberate changes each broke the expected invariant. |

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

[The adapter](bridge.py) uses the WD13 reader for wire validation, references,
source tables, wallet calendars and the plan digest. Python supplies SHA-256
values for ties and draws. The [Lean evaluator](lean/Engine.lean) starts from
these observations. It calculates historical credit, executes the steps and
builds the result. The reference evaluator supplies comparison results only.

Lean can ask for more draw samples. The runner starts at 128 per draw and
doubles the stream up to 8,192. Exhaustion at that limit stops the test.
It produces no WD13 verdict. The model favors readable lists and small inputs.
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

The [configuration](tla/Lifecycle.cfg) has one supply pool, three distinct
one-unit obligations and capacity two. The runner checks both two and three
revisions. A paused request can span several completed transactions.
A key identifies an obligation across revisions. A claim records an accepted
route. It says nothing about payment.

A proposal specifies the current heads, releases and disputed keys. Intake
closes before approval. If the heads have changed, the issuer must replace
the stale proposal. Approval binds the proposed terms to the captured heads.
The correction consumes that approval and reopens intake. An issuer can withdraw an unapproved proposal and reopen intake without advancing the revision.

The large runs keep the clock fixed. The timed run uses two keys, capacity two and two revisions. A single window spans revisions. An authority can accept a claim at time 1 or 2. At time 3 it must refuse even a request prepared on time.

[The runner](tla/check.py) checks the jar digest, state counts and depths.
Separate runs confirm that eight histories are reachable.

- A claim already exists when another claim pauses and a correction releases its key.
- A correction puts a paused claim’s key in dispute.
- An offer goes stale before closure.
- Three corrections dispute a key, resolve the dispute and release the key.
- The issuer withdraws a current proposal during closure.
- Intake reopens without a correction.
- A claim succeeds at the opening time.
- A pending claim expires while its predecessor stays current.

The model assumes one authority can serialize writes. It abstracts each head
as a revision and append counts along a single history. It does not check
consensus, signatures, progress, partial payments or a deployed service.
Run these checks manually when allocation or acceptance rules change.

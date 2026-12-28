# Janus 2.0 formal checks

A recipient who wins twice still has one personal limit across both phases.
Lean checks a proof of that limit for every accepted allocation in the model.
It also checks the plan budget and the total after combining awards.

Two issuers can each see one place left. TLA+ models their competing requests.
The accepting authority compares the current head and commits in one action.
The second issuer must then check the request against the updated register.

The [property register](PROPERTIES.md) links each claim to its evidence.
The [WD11 text](../STANDARD.md) governs conformance. These checks use
`2.0-wd11` at commit `b43e8296b7662890c4b0933518172ae411383236`.

## Results

| Check | Observed result |
| --- | --- |
| Lean | Compiled all modules and checked the axiom dependencies of 23 declarations. |
| [Plan examples](../vectors/index.json) | All 330 matched. Python rejected 109 during validation. Lean evaluated 221 covering all 17 operations. |
| [Inventory books](../books/index.json) | All 85 receipts matched. Of 87 distinct embedded plan inputs, Python rejected four and Lean evaluated 83. |
| [Claim journals](../external/) | All 14 receipts matched. |
| [Generated plans](cases.py) | All 839 matched. They include 343 three-group overlaps, 216 capped splits, 216 repeated grant plans and 64 weighted draws. |
| Second reader | The independent WD11 reader agreed on all 1,256 plan comparisons, including embedded and generated cases. |
| [Lifecycle](tla/Lifecycle.tla) | TLC explored 19,890 distinct states to depth 13. All seven invariants held. Six deliberate changes each broke the expected invariant. |

## Run the allocation checks

Use Python 3.12 and [Lean 4.24.0](https://github.com/leanprover/lean4/releases/tag/v4.24.0).
Run these commands from `janus-2.0/formal/` with `lean` on the path.

```sh
python -m pip install jsonschema==4.25.1
python -B check.py
```

[The runner](check.py) copies the Lean sources and the toolchain pin to a
temporary directory. It treats warnings as errors. For the declarations in
[Proofs.lean](lean/Proofs.lean), the runner allows Lean’s standard `propext`,
`Classical.choice` and `Quot.sound` axioms. Any other axiom fails the check.

The default run compares the model against the checked-in examples and
[Python reader](../replay.py). To repeat the additional comparison, pass a
separate Python reader with `--reader path/to/reader.py`. The runner invokes
it with `batch` and sends one JSON array `["plan", "path"]` per line. Each
response is one complete result or error object on its own line. The separate
reader used for this review lives outside this repository.

### Where the proof begins

[The adapter](bridge.py) uses the WD11 reader for wire validation, references,
source tables, wallet calendars and the plan digest. Python supplies SHA-256
values for ties and draws. The [Lean evaluator](lean/Engine.lean) starts from
these observations. It calculates historical credit, executes the steps and
builds the result. The reference evaluator supplies comparison results only.

Lean can ask for more draw samples. The runner starts at 128 per draw and
doubles the stream up to 8,192. Exhaustion at that limit stops the test.
It produces no WD11 verdict. The model favors readable lists and small inputs.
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
one-unit obligations, capacity two and up to two revisions. One request can
pause between reading and committing while other transactions complete.
A key identifies an obligation across revisions. A claim records an accepted
route. It says nothing about payment.

[The runner](tla/check.py) also looks for two specific histories. In one,
a claim already exists when a second claim pauses and a correction releases
the second key. In the other, a correction puts the paused claim’s key in
dispute. TLC reached both. These runs establish that the model can reach
the races it needs to check.

The model abstracts approval, release and the identity of the current head.
It assumes one authority can serialize writes. It does not check consensus,
signatures, progress, partial payments or a deployed service. No change to
WD11 followed from this review. Run these checks manually when the allocation
or acceptance rules change.

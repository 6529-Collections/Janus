# WD11 property register

The [standard](../STANDARD.md) defines conformance. This register records what
each check establishes and where its assumptions enter.

## Allocation proofs

Lean checks these statements over the model functions for all inputs satisfying
their hypotheses. [Proofs.lean](lean/Proofs.lean) lists the declarations whose
axioms the test runner inspects.

| ID | Claim | Evidence and scope |
| --- | --- | --- |
| A1 | Two successful runs on identical prepared input have the same result. | [deterministic](lean/Engine.lean) follows from function evaluation. The input includes the draw stream, tie digests and source observations. |
| A2 | Accepted batches respect their caps, the budget and the unsigned 256-bit total. Combining phases and recipients preserves the total. | [accepted_safe](lean/Core.lean), [ledger_total](lean/Ledger.lean) and [ledger_budget](lean/Engine.lean) cover every accepted prefix through the final numeric ledger. |
| A3 | Each recipient stays within one ceiling across all phases. | [ledger_balance](lean/Ledger.lean) preserves each balance through aggregation and removal of zeros. [ledger_ceiling](lean/Engine.lean) transfers the batch limit to the ledger. |
| A4 | Relabeling preserves total quantity. Deduplication keeps exactly the original members, each once. | [credit_conserves, unique_mem and unique_once](lean/Core.lean) concern lists. Python prepares current source groups. |
| A5 | Dated attribution ignores static groups. An identity successor leaves historical credit intact. | [dated_ignores_static and empty_successor](lean/Core.lean) concern supplied functions. The model applies the successor after attribution. The source dates and mappings need separate evidence. |
| A6 | A split with positive total weight spends its cap. With positive individual weights, a capped split spends the smaller of the cap and total room. | [split_exact, constrained_exact, redistribute_bound and saturation_paid](lean/Distribution.lean) also bound each returned row by room and give a saturated row its full room. Interpret row bounds as personal bounds on a unique candidate list. Examples check which tied remainders win. |
| A7 | Fair rounds spend the smaller of the cap and bounded demand. Nobody exceeds demand. | [rounds_exact, rounds_band and rounds_fair](lean/Distribution.lean) establish a common level. Unfilled demands receive that level or one more. A later award cannot exceed an earlier unsatisfied award. |
| A8 | A certified match uses eligible recipients and seats at most once and fills the maximum possible number of seats. | [certified and maximum](lean/Matching.lean) require a covering set of people and seats as small as the assignment. The search can report certificate failure. The proof covers accepted answers on the expanded graph. Tests check search order. |
| A9 | A successful draw returns the requested number of distinct candidates from the input. | [draw_valid](lean/Selection.lean) assumes a supplied list of samples. It makes no distributional claim. |
| A10 | The Lean functions terminate for finite inputs and a finite stream. | Lean checks recursive definitions. [draw](lean/Selection.lean) can request more samples. No bound on WD11 rejection sampling or host resources follows. |

The proofs stop at the numeric ledger. Tests compare the rendered JSON,
the error codes and the order in which the reader applies the rules.

## Acceptance model

[TLC](tla/Lifecycle.cfg) checks each reachable state of the finite
[model](tla/Lifecycle.tla). The rules cover
[inventory acceptance](../INVENTORY.md#5-accepting-a-new-plan) and
[claim corrections](../EXTERNAL.md#6-current-awards-and-corrections).

| ID | Invariant | Deliberate change that violates it |
| --- | --- | --- |
| `P1` | `Supply` keeps charged keys within capacity. | Commit a paused append after another append fills the pool. |
| `P2` | `Once` permits one accepted claim route per key. | Commit a second claim for the same key. |
| `P3` | `Current` compares the predecessor of a committed write with the head at commit time. | Accept a request prepared before a correction. |
| `P4` | `Serialized` keeps both captured heads stable during closure. | Commit a claim while intake is closed. |
| `P5` | `Carry` preserves obligations through a correction except for explicit releases. Claimed and disputed keys stay charged. | Drop the old book. |
| `P6` | `Authorized` requires one approval for each new revision. | Advance the revision on publication alone. |

`Shape` also checks that the book has distinct known keys, that released keys
occur in the book and that revisions stay in range. The model assumes a
serialized authority and an atomic approval step. It cannot establish that a
real operator followed those rules.

## Evidence outside the proofs

- **C1.** [Replay](check.py) compares complete results with WD11 examples and
  the reference reader. The optional second reader exercises a separate
  implementation. Finite agreement leaves other inputs open.
- **C2.** Issuers must establish balances, participation, identity, approval,
  supply and settlement from original evidence. A recipient can check the
  math even when the issuer has yet to supply that evidence.

# Janus 2.0 property register

The [standard](../STANDARD.md) defines conformance. This register distinguishes three kinds of evidence.

- **Allocation and inventory proofs `A1`–`A42` and [policy proofs](#policy-decisions)** apply to the Lean functions under the hypotheses of each theorem. The proofs begin with [prepared inputs](README.md#where-the-proof-begins).
- **Acceptance invariants `P1`–`P7` and `Shape`** hold over the reachable states of the [6 checked configurations](README.md#state-space). Each deliberate change in the table below gives the model checker a way to detect a violation.
- **Checks `C1` and `C2`** identify what still depends on implementation comparisons and the issuer’s evidence.

Here *settlement* in a Lean claim means recording an amount in the allocation ledger. Actual transfers and the exercise of rights require separate evidence.

**Working Draft 42** · Core `2.0-wd23` · Policy `2.0-wd42`

## Allocation proofs

Lean checks these statements over the model functions for all inputs satisfying their hypotheses. The test runner inspects the axiom dependencies of each declaration in [Proofs.lean](lean/Proofs.lean).

| ID | Claim | Evidence and scope |
| --- | --- | --- |
| A1 | Two successful runs on identical prepared input have the same result. | [deterministic](lean/Engine.lean) follows from function evaluation. The input includes the draw stream, tie digests and source observations. |
| A2 | Accepted batches respect their caps, the budget and the unsigned 256-bit total. Combining phases and recipients preserves the total. | [accepted_safe](lean/Core.lean), [ledger_total](lean/Ledger.lean) and [ledger_budget](lean/Engine.lean) cover every accepted prefix through the final numeric ledger. |
| A3 | Each recipient stays within one ceiling across all phases. | [ledger_balance](lean/Ledger.lean) preserves each balance through aggregation and removal of zeros. [ledger_ceiling](lean/Engine.lean) transfers the batch limit to the ledger. |
| A4 | Relabeling preserves total quantity. Deduplication keeps exactly the original members, each once. | [credit_conserves, unique_mem and unique_once](lean/Core.lean) concern lists. Python prepares current source groups. |
| A5 | Dated attribution ignores static groups. An identity successor leaves historical credit intact. | [dated_ignores_static and empty_successor](lean/Core.lean) concern supplied functions. The model applies the successor after attribution. The source dates and mappings need separate evidence. |
| A6 | A split with positive total weight spends its cap. With positive individual weights, a capped split spends the smaller of the cap and total room. | [split_exact, constrained_exact, redistribute_bound and saturation_paid](lean/Distribution.lean) bound each row by room. The payment lemma fills rows saturated against the initial cap and total weight. Personal bounds assume unique candidates. [remainder_order and bonus_prefix](lean/Settlement.lean) check the sort order and prefix receiving extra units. |
| A7 | Fair rounds spend the smaller of the cap and bounded demand. Nobody exceeds demand. | [rounds_exact, rounds_band and rounds_fair](lean/Distribution.lean) establish a common level. Unfilled demands receive that level or one more. A later award cannot exceed an earlier unsatisfied award. |
| A8 | A certified match uses eligible recipients and seats at most once and fills the maximum possible number of seats. | [certified and maximum](lean/Matching.lean) require a covering set of people and seats as small as the assignment. The search can report certificate failure. The proof covers accepted answers on the expanded graph. Tests check search order. |
| A9 | A successful draw returns the requested number of distinct candidates from the input. | [draw_valid](lean/Selection.lean) assumes a supplied list of samples. It makes no distributional claim. |
| A10 | The Lean functions terminate for finite inputs and a finite stream. | Lean checks recursive definitions. [draw](lean/Selection.lean) can request more samples. No bound on rejection sampling or host resources follows. |
| A11 | Every stored member sequence has distinct addresses. Reordering split results preserves their total. | [table_unique](lean/Engine.lean) checks the table invariant. [listed_split](lean/Settlement.lean) proves coverage and conservation after reordering. |
| A12 | Successful settlement of a split or round payment adds its certified total. | [paid_exact](lean/Engine.lean) transfers [splitPayment and roundPayment](lean/Settlement.lean) to the accepted ledger. |
| A13 | Ranking preserves the input multiset and orders every pair by the specified keys, digest and address. Filtering uses inclusive bounds. | [ranked_sorted and filter_exact](lean/Order.lean) operate on supplied scores and digests. |
| A14 | For successful history calculations over a positive interval, the mean stays between the extrema and continuous time never exceeds total qualifying time or the window. | [tick_exact, observe_exact, metric_exact and history_bounds](lean/Selection.lean) connect each update to the five metric outputs. Ordering and calendar projection remain input assumptions. |
| A15 | Wins plus consecutive losses never exceed entries. A win resets the streak. Absence changes no counters. | [participation_bound, streak_reset and absent_unchanged](lean/Engine.lean) apply to the supplied event sequence. |
| A16 | For fair rounds and funded splits, `pay` succeeds under the stated bounds. | [Settlement proofs](lean/Engine.lean) require distinct recipients, a bounded budget, a bounded ceiling for rounds and positive split weights. For a nonempty split, fund the cap or the smaller total available room. |
| A17 | For one seat the number of accepted samples electing a recipient equals the recipient’s weight times the number of full blocks of total weight. | [draw_count](lean/Selection.lean) counts actual calls to `draw`. The `draw_rejected` and `draw_accepted` lemmas describe sample consumption and winner removal. These statements leave seed selection to the issuer. |
| A18 | An absent limit defaults to the Uint maximum. A present field that fails numeric parsing gives `E_SCHEMA`. | [limit_malformed and limit_omitted](lean/Engine.lean#L349) check the two cases. The parser returns a bounded natural number on success. |
| A19 | For each accepted stock key, opening commitments and new debits fit in capacity. Outstanding units plus releases equal the original awards. | [stock_conservation, releases_exact and book_capacity](lean/Inventory.lean) apply to prepared stock rows. The proof assumes correct grouping and one release amount per award. |
| A20 | For any phase and recipient the final ledger amount equals the sum of that recipient’s awards in that phase. Each key occurs at most once. | [ledger_phase_rows](lean/Ledger.lean#L165) projects one phase. [ledger_phase_balance](lean/Ledger.lean#L197) and [ledger_phase_unique](lean/Ledger.lean#L201) prove the amount and uniqueness. |
| A21 | When the limit parser accepts a present field, its numeric value and canonical decimal representation agree with the input text. | [limit_success](lean/Engine.lean#L360) starts with a field in the prepared document. |
| A22 | Every successful Lean execution returns the allocations of a ledger bounded by the input budget and personal ceiling. | [execute_bounds](lean/Engine.lean#L467) identifies the field in the Lean JSON value. Byte encoding and the other fields remain outside this proof. |
| A23 | A missing stock quantity or one that fails numeric parsing gives `E_SCHEMA`. | [stock_missing and stock_malformed](lean/Inventory.lean) apply to each required amount after grouping. |
| A24 | When search gives a valid matching and an equal-size vertex cover, the checker returns that matching with its maximum-size proof. | [certified_of_tight](lean/Matching.lean) assumes both witnesses. [Finite checks](lean/MatchingChecks.lean) test those assumptions on small graphs. |
| A25 | Reading a natural number from its decimal representation recovers the original amount. The decoders recover each emitted allocation and grant. | [decimal_roundtrip](lean/Output.lean#L39), [decode_allocation](lean/Output.lean#L63) and [decode_grant](lean/Output.lean#L78) apply to model output. |
| A26 | Decoded allocations respect both limits and sum to the total granted. Each decoded grant ID and the sum of its awarded and unused amounts match the corresponding input step ID and cap. | [execute_accounting](lean/Output.lean#L107) assumes a successful execution and reads fields from Lean JSON. |
| A27 | Every successful evaluation produces exactly one batch per grant or split in input order, preserving the ID, phase and cap. | [evaluation_trace](lean/Trace.lean#L174) follows the step list in the prepared plan. |
| A28 | A canonical stock quantity above the Uint maximum gives `E_STOCK` during reconciliation. | [stock_spelling and stock_range](lean/Inventory.lean) separate decimal syntax from the range check. Asset-specific limits still require preparation. |
| A29 | If the capacity or committed quantity fails parsing, the stock command returns `E_SCHEMA`. | [account_bad_capacity and account_bad_committed](lean/Inventory.lean) follow the parser in field order. |
| A30 | Once the stock rows parse, the command returns the reconciliation outcome. An oversized capacity or commitment gives `E_STOCK`. | [account_reconcile and account_range](lean/Inventory.lean) include the actual command. |
| A31 | The final effective change fixes the subject at the cutoff. Later changes leave it unchanged. A successful checked run uses the same calendar owners. | [last_effective, later_ignored, checked_execution and calendar_owner](lean/Preparation.lean) assume the supplied schedule and cutoff. The guard rejects partial calendar fields. |
| A32 | A recorded entrant or winner belongs to the prepared table exactly when a source entrant or award maps to that recipient. Calendar attribution takes precedence over historical groups. The successor mapping applies last. | [record_entrants and record_awards](lean/Preparation.lean) use the initial table constructed by the evaluator. |
| A33 | Each successful grant or split checks membership in its source table and a canonical cap within the Uint range. The model preserves earlier batches. | [execute_eligible](lean/Trace.lean#L221) links the checked path to both output arrays. It relies on a run-time check against the prepared table. |
| A34 | A successful exact grant appends the requested rows in source order. | [grant_exact](lean/Trace.lean#L100) proves the result directly for a constant amount or prepared quantities without rounds. |
| A35 | Before the eligibility check, a successful grant or split returns exactly the source names in order, including zero rows. | [award_members](lean/Origin.lean) covers exact grants, partial rounds and both split variants. |
| A36 | With canonical in-range award caps, checking recipient origin and cap spelling leaves the calculation unchanged, including errors. | [guard_passes, guard_transparent and fold_transparent](lean/Origin.lean) compare the raw and checked steps and their folds from any prepared state. |
| A37 | A successful grant with rounds pays the ordered rows calculated from individual demand, remaining room and supply. | [grant_round_rows and ordered_rounds](lean/Origin.lean) identify the actual batch and establish fairness and a common payment band. |
| A38 | A successful split pays the distribution under its ceiling policy. Without a ceiling, the bonus goes to a prefix in remainder order. | [split_rows and ordered_split](lean/Origin.lean) connect the batch to the sorted floors and bonus calculation. |
| A39 | A successful draw creates the sampler’s ordered result for the prepared stream, with the requested size and distinct members from its source. A successful match creates the recipient table of a certified maximum matching. | [draw_rows and match_rows](lean/Origin.lean) apply to the actual steps, conditional on success. |
| A40 | The same execution path supplies those step results and the serialized allocations and grant summaries. | [execute_effects](lean/Origin.lean) follows every step from prepared tables and an empty ledger with the budget and personal ceiling read from the plan. |
| A41 | With a declared population, every allocation recipient appears in the returned `decision.entered` array. | [execute_covered](lean/Coverage.lean) reads the serialized recipients and entrant names. The issuer must establish that the population is complete. |
| A42 | With a delivery list, the returned delivery subjects equal the sorted list of distinct allocation recipients. | [execute_covered](lean/Coverage.lean) proves coverage, order and membership of every returned row in the supplied delivery list, including the wallet. It cannot establish control of a destination. |

The proofs cover the numeric ledger, its allocation field and the additional execution properties listed above in Lean. The two [adapters](README.md#where-the-proof-begins) check input preparation by comparison. Tests compare the rendered JSON, the error codes and the order in which the reader applies the rules.

The [settlement theorems](lean/Engine.lean#L132) apply to payment within an award step. They leave open whether the enclosing step or the complete plan succeeds.

The Python readers check `expectedUnit` against a supplied parent and compute `winnersOnly` from a recorded roster. Both checks fall outside the Lean and TLA+ models. In the [worked example](../../EXAMPLES.md#6-check-the-unit-of-an-earlier-award), a unit mismatch leaves the allocation unchanged and causes the link check to fail.

## Policy decisions

The [policy model](lean/Policy.lean) works on prepared quantities, candidate portfolios and rejection certificates. The following claims depend on the supplied inputs.

| Decision | Lean result | Assumption or limit |
| --- | --- | --- |
| [Carried credit](../POLICY.md#carry-between-rounds) | `close_exact` closes exactly the open balance. `close_preserves_receipts` keeps gross awards. `close_idempotent` leaves closed rows unchanged. `no_repeated_credit` leaves only the balance from fresh rows. | Supply all covered rows for one person and resource, with used at most received. Closing the rows assumes the issuer has authority to do so. |
| Atomic bundle | `bundle_conserves` accounts for every accepted debit. `bundle_atomic` rejects the entire vector when one component exceeds capacity. | The caller supplies every resource and applicable limit. |
| Portfolio | `preference_dominates` orders objective scores ahead of bounded tie bits. `best_portfolio` and `choose_feasible` establish maximality over the supplied alternatives. | Enumeration and the quota predicate require separate checks. |
| Proportional share | `share_bounds` preserves personal ceilings and bounds the remaining supply along a valid trace. | The theorem does not select the next person or prove the rounding algorithm. |
| Offer | `acceptance_preserves` preserves the reserve when a hold becomes an award. `expiry_precedes_acceptance` excludes responses at or after expiry. | The caller supplies the time and qualification status. |
| School place | `no_blocking_pair` rules out a vacancy or a lower priority occupant for each certified challenge. | A stability claim requires accurate occupant ranks and all preferred, mutually acceptable places where the applicant had personal room at the start of the step. |

The [credit invariants](tla/Credit.cfg) cover when retirement can occur, the available balance at activation, full retirement, gross amounts and the credit left in the following history. The [finite model](README.md#policy-checks) treats activation and retirement as one action. It assumes an external ledger can enforce that action. It takes the proposed award as an input and abstracts the apportionment calculation.

The [offer invariants](tla/Offers.cfg) cover capacity, deadlines, qualification, a single offer per person, order within a pool and release to fallback applicants. They hold for the [finite configuration](README.md#policy-checks). The model abstracts the parser, evidence and real passage of time.

## Acceptance model

[TLC](tla/Lifecycle.cfg) checks each reachable state of the finite [model](tla/Lifecycle.tla). The rules cover [inventory acceptance](../INVENTORY.md#5-accepting-a-new-plan) and [claim corrections](../EXTERNAL.md#6-current-awards-and-corrections).

| ID | Invariant | Deliberate change that violates it |
| --- | --- | --- |
| `P1` | `Supply` keeps charged keys within capacity. | Commit a paused append after another append fills the pool. |
| `P2` | `Once` permits one accepted claim route per key. | Commit a second claim for the same key. |
| `P3` | `Current` compares the predecessor of a committed write with the head at commit time. | Accept a request prepared before a correction. |
| `P4` | `Serialized` keeps both captured heads stable during closure. | Commit a claim while intake is closed. |
| `P5` | `Carry` preserves obligations through a correction except for explicit releases. Claimed and disputed keys stay charged. | Drop the old book, ignore approved releases, accept a disputed claim or release a claimed key. |
| `P6` | `Authorized` requires one approval for each new revision. | Advance on publication alone or approve a stale predecessor. |
| `P7` | `Timely` keeps claim decisions in order and within the original award window, including its opening and excluding its end. | Accept early, at expiry or in a gap. Backdate to the cutoff. Replace the grant window with the first or latest window after a correction. Reopen a claim after expiry. |

`Shape` also checks that the book has distinct known keys, that released keys occur in the book and that revisions stay in range. Its control appends a duplicate key. The model assumes a serialized authority. Approval and application are separate steps. It cannot establish that a real operator followed those rules.

The transition property `KeepRoutes` preserves the entire accepted journal as a prefix. The negative control erases it on correction.

### Draw timing and finality

In the [draw model](tla/Draw.tla), `Fixed` and `Future` order inputs, publication and events. `Bound` and `Fresh` constrain observations and separate attempts. `Timely` checks the decision transition after the evidence cutoff. `Cancellation` requires observation of every output in the frozen record. The policy checks derive permission from the individual event times and values independently of the transition rule. `Policy` distinguishes late outputs at the cutoff from missing outputs beyond it. `Cancellation` excludes event gaps and limits restarts to timely cancellations. `Triggered` checks both directions of the sampled restart policy. `Honored` preserves the obligation to report a binding verdict. `Absorbing` forbids changes to a terminal state. `WaitForRecord` keeps eligible late and uncertain cancellations pending through the fallback cutoff. `Policy` requires prior permission for all causes and `Advance` puts the next decision after the notice deadline. `Scheduled` checks publication timing and distinguishes expiry from unresolved notice evidence after the fallback cutoff. `Determined` and `Published` check the verdict and its report. `NoDiscard` protects usable pairs. `NoRetry` prevents restarts after a decision, lapse, closure or publication. `Held` checks reserve status at every stage. `GapClosed` requires a gap and a completed cutoff for unresolved closure. A successful `check-seeds` alone establishes none of the actual event times.

### Opening release model

The [release model](tla/Release.tla) checks a replacement with one two-unit historical award and a separate one-unit commitment.

| Invariant | Condition |
| --- | --- |
| `Captured` | The registrar captures claim status before releasing units. |
| `Dated` | A replacement uses evidence with a recorded decision. |
| `Authorized` | The quantity agrees with approval. The award remains unclaimed. A replacement cannot finalize the release of a disputed award. |
| `Single` | One historical row has at most one release. |
| `Quantity` | A release cannot exceed the original two units. |
| `Conserved` | The replacement carries all outstanding units and cannot overdraw supply. |

The transition property `CheckDispute` rejects a release proposed on a disputed award. A dispute after capture can block an otherwise authorized proposal. If it arrives after the proposal but before acceptance, `Authorized` prevents completion with that release. Resolving the dispute lies outside the model.

### Replacement model

`KeepRoute` preserves an accepted route and its original acceptance position. The [combined model](tla/Handover.tla) keeps one issued quantity across two handovers. `CurrentHead` and `Window` restrict a pending claim to the current open revision and the acceptance interval. `Prefix` puts a new route strictly after the opening second. `Binding` forbids both a release after a route and a route after any release. `Cumulative` prevents a lower release total on the next revision. `Capacity` counts unreleased and reissued units against two places.

### Closing two journals

The [two-journal model](tla/Journals.tla) checks three properties. `Complete` requires both heads at approval after closure. `Current` compares both accepted heads with the current prefixes. `Bound` preserves the order and identity of the approved heads. A claim can arrive between captures. A fork can replace the final claim before closure. The length-only control accepts a stale branch and violates `Current`.

### Competing replacements

`KeepHeads` prevents either journal head from moving backward. The [joint model](tla/Joint.tla) checks the state immediately before acceptance. `BookCurrent` compares the predecessor with the book head. `JournalsCurrent` compares both journal heads. `Sealed` requires closed intake and `Winner` checks the identity of the accepted proposal. Two approvals can name the same predecessor, but only the first can advance it. A second acceptance requires a new approval against the changed book. `ClaimCurrent` checks that intake was open and a pending claim still named the current book and its own journal head at commit. `NoReleasedRoute` prevents an award from having both a release and a route. `KeepReleases` checks that later steps preserve the set of previous releases. `Terms` compares the resulting set with the prior releases and the exact terms of the accepted proposal.

## Evidence outside the proofs

- **C1.** [Replay](check.py) compares complete results with the current examples and the reference reader. The optional second reader exercises a separate implementation. Finite agreement leaves other inputs open.
- **C2.** Issuers must establish balances, participation, identity, approval, supply and settlement from original evidence. A recipient can check the calculation even when the issuer has yet to supply that evidence.

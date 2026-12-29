# Janus 2.0 formal verification

A recipient can win twice and still have one personal limit across both phases. Lean checks a proof of that limit for every accepted allocation in the model. It also checks the plan budget and the total after combining awards.

Two issuers can each see one place left. The TLA+ model specifies how a single authority compares the current inventory and records a decision in one action. The second issuer must then check its request against the updated register. TLC explores every reachable state in the [6 lifecycle configurations](#state-space).

The [property register](PROPERTIES.md) links each claim to its assumptions and evidence. The [standard](../STANDARD.md) governs conformance. To reproduce the results, run the [allocation checks](#run-the-allocation-checks) and the [acceptance checks](#run-the-acceptance-checks) separately.

**Working Draft 42** · Core `2.0-wd23` · Policy `2.0-wd42`

## Results

TLC completed 13 state spaces with 2,115,193 distinct states summed across configurations, 108 negative controls and 63 witness checks. The [WD23 reader](../trials/wd23/README.md) used an earlier edition of the texts and the same document format. The Replay workflow runs Lean for changes under `janus-2.0/` or to the workflow itself. TLC runs on changes to the workflow, `formal/tla/`, `STANDARD.md`, `POLICY.md`, `INVENTORY.md` or `EXTERNAL.md` and on manual dispatch.

The plan comparisons cover 361 examples, 122 distinct plans from books and 1,030 generated plans. Together they account for the 1,513 inputs described [below](#where-the-proof-begins). Book and claim comparisons also check the receipts the Python readers produce from the allocations.

| Check | Observed result |
| --- | --- |
| Lean | Compiled all modules and checked the axiom dependencies of 131 declarations. |
| [Matching](lean/MatchingChecks.lean) | Lean certified all 149,926 small graphs and group variants and compared the count in every proper seat prefix with a search on that prefix. |
| [Plan examples](../vectors/index.json) | All 361 matched. Both adapters rejected 123 during validation. Lean evaluated 238 covering all 17 operations. |
| [Inventory books](../books/index.json) | All 104 receipts matched. Of 122 distinct embedded plan inputs, both adapters rejected four and Lean evaluated 118. |
| [Claim journals](../external/) | All 14 receipts matched. |
| [Generated plans](cases.py) | All 1,030 matched. Both adapters rejected 12 unknown references. Lean evaluated 1,018 plans, including 36 expected rejections. The generator varies calendars, participation, signed calculations, matching, splitting, grants and draws. |
| Second reader | Both the second Python reader and the independent JavaScript reader agreed on all 1,513 plan comparisons, including embedded and generated cases. |
| [Stock and limits](lean/Inventory.lean) | All 46 stock rows from accepted books, 2,400 generated arithmetic cases, 55 amount and limit checks and 64 stock boundary pairs matched. |
| [Credit retirement](tla/Credit.tla) | Six invariants held across 141 states. Seven negative controls and four witness histories reached their targets. |
| [Policy offers](tla/Offers.tla) | Six invariants held across 25,424 states. Five faulty variants and two witness histories reached their targets. |
| [Draw timing](tla/Draw.tla) | Nine invariants and ten transition properties held across 147,412 states. Thirty-six controls and twenty-one witnesses reached their targets. |
| [Opening releases](tla/Release.tla) | Six invariants and a transition property held across 58 states. Nine controls and three witnesses cover authorization, reuse and a late dispute. |
| [Successive replacements](tla/Handover.tla) | Six invariants and route preservation held across 1,049 states. Eight controls and four witness histories reached their targets. |
| [Competing proposals](tla/Joint.tla) | Seven invariants and two transition properties held across 20,790 states. Thirteen faulty variants failed and ten witness histories reached their targets. |
| [Two journals](tla/Journals.tla) | Three invariants held across 7,062 states. Five controls and four witness histories reached their targets. |
| [Lifecycle](tla/Lifecycle.tla) | Eight invariants and journal preservation held in six bounded runs. All 25 negative controls detected their target violations across 21 distinct faults. The runner also reached all 15 witness histories. |

## Policy checks

The [13 policy theorems](lean/Policy.lean) cover selected properties of bundles, constrained portfolios, shares, credit retirement, matching and offers. See the [assumptions](PROPERTIES.md#policy-decisions) before applying them to an implementation. For 1,000 generated admissions problems, [Lean](lean/PolicyChecks.lean) checked 1,077 rejection certificates and detected two invalid controls.

The [credit model](tla/Credit.tla) starts with three hours, one already consumed. An issuer previews a new award of up to one hour plus any carried credit. The holder can use more of the old award before activation. A change to the balance blocks activation in this model. After activation the holder can use the new award. TLC reached 141 states to depth 7. The checks detect retirement on preview or ranking alone, a stale balance, partial retirement, a reduced gross award and two consequences of omitting the retirement from the next history. Witnesses reach a zero award, a new unused balance, an abandoned preview after competing use and a ranking that leaves credit open.

The [offers model](tla/Offers.tla) gives four people two places in separate pools. One pool requires qualification. Both can reach the same fallback applicant from second 2. The clock ranges from 0 through 5 and offers last two seconds. TLC explored 25,424 states to depth 20. The controls admit a late acceptance, skip qualification, overbook a pool, repeat an offer or skip a higher priority applicant. Witnesses reach a promotion and a fallback offer.

## Run the allocation checks

Use Python 3.12 and [Lean 4.24.0](https://github.com/leanprover/lean4/releases/tag/v4.24.0). Run these commands from `janus-2.0/formal/` with `lean` on the path.

```sh
python -m pip install jsonschema==4.25.1
python -B check.py --reader ../independent/reader.py
python -B check.py --reader ../trials/wd23/reader.cjs
```

[The runner](check.py) copies the Lean sources and the toolchain pin to a temporary directory. It treats warnings as errors. For the declarations in [Proofs.lean](lean/Proofs.lean), the runner allows Lean’s standard `propext`, `Classical.choice` and `Quot.sound` axioms. Any other axiom fails the check.

A run without `--reader` compares the model against the checked-in examples and [Python reader](../replay.py). To repeat the additional comparison, pass a separate Python or Node.js reader with `--reader path/to/reader.py`. The runner invokes it with `batch` and sends one JSON array `["plan", "path"]` per line. Each response is one complete result or error object on its own line. The [second reader](../independent/README.md) uses only the Python standard library.

### Where the proof begins

The [reference adapter](bridge.py) and a [second adapter](independent_bridge.py) each prepare all 1,513 plans. The first uses the reference reader’s tables. The second uses the other reader’s parser and reconstructs historical balances by recounting the wallets at each event. The runner requires both to produce the same prepared input or the same preflight rejection. It also confirms that disabling grouping or calendar projection in one adapter causes a mismatch.

Across these cases, 139 plans failed during preparation. The [Lean evaluator](lean/Engine.lean) ran on the remaining 1,374 agreed inputs. Python supplies the plan digest and SHA-256 samples. The proofs assume validated inputs. Lean checks the projected calendar for recorded entrants and requires each dated award recipient to appear among them. Two adapters help detect errors in that step, but agreement on a finite test set cannot establish its correctness for every input.

The [preparation check](lean/Preparation.lean) reads each recorded entrant’s opening subject and ordered changes. It includes events at the exact decision second and index. A later change leaves the decision unchanged. Before execution the runner checks every supplied entrant projection. The binding ID, calendar, wallet schedules and position must appear together. Fourteen controls remove each nonempty proper subset. The checks cannot detect loss of all four fields together. Removing a calendar entry, removing its underlying schedule or substituting an incorrect subject causes a model disagreement. The proof assumes complete, ordered changes and the correct decision position. Source selection and historical balance aggregation remain outside it.

The [stock checker](lean/Inventory.lean) propagates invalid capacity or commitment syntax as `E_SCHEMA`. Once the evidence and debit rows parse, the proof relates `accountStock` directly to reconciliation, including `E_STOCK` for an oversized quantity.

The [limit parser](lean/Engine.lean#L338) distinguishes absence from malformed input. An omitted budget or ceiling defaults to the maximum unsigned 256-bit integer. A noncanonical, unreadable or out-of-range value gives `E_SCHEMA`. Step caps still apply. Other input fields still require preparation by the adapters.

The [accounting theorem](lean/Output.lean#L107) decodes the returned `allocations` and `grants` fields. The decoded allocations respect both limits and sum to the total granted. The [execution trace](lean/Trace.lean#L174) relates every batch to the ID, phase and cap in the corresponding prepared `grant` or `split` step. The decoder recovers the phase and recipient of each allocation. For each award step in input order, the amount granted plus the unused amount equals its input cap. It stops at the Lean JSON value. Serialization to bytes and parsing by the readers still require comparison.

The [eligibility proof](lean/Trace.lean#L221) follows the actual sequence of prepared tables. Each successful step preserves earlier batches. For every grant or split, the model checks that each recipient belongs to the source table and that the cap matches its canonical decimal text within the Uint range. The proof uses that check. Controls reject an outsider and six invalid caps, including an omitted cap on an empty award.

The [recipient proof](lean/Origin.lean) starts before that check. For an exact grant, a partial round or a split, the sequence of recipient names in a successful batch equals the source sequence, including rows with zero amounts. For every step with a canonical cap in range, the extra check preserves the result of the original step. By induction the checked and original calculations agree on both successes and rejections. This assumes prepared inputs. It does not imply a plan can pay more than its budget.

The [exact grant theorem](lean/Trace.lean#L100) follows the grant calculation directly. Without rounds, a successful step pays each source member the requested amount or the value from the quantities table, in order. The [execution theorem](lean/Origin.lean) relates the serialized allocations and grant reports to one path of successful steps. For each partial grant, the payment rows equal the round calculation after applying per-recipient room and remaining supply. They satisfy the fairness and band properties. For each split, the rows equal the distribution under the selected ceiling policy. In the uncapped case, the floor calculation follows remainder order and only the first recipients receive a bonus.

On the same path, a successful draw installs the exact ordered selection returned by the sampler for the supplied stream. Its members are distinct, belong to the source and have the calculated count. A successful match installs the recipients of a certified maximum matching. These statements assume prepared tables, interpreted amounts and the supplied draw samples. They do not show that an arbitrary sample stream suffices or that the search always returns a certificate.

The [matching checks](lean/MatchingChecks.lean) enumerate every adjacency matrix with zero to four seats and zero to four people. Each runs once with separate groups and once with identical rows grouped. Each search returned a maximum matching certified by an equal-size vertex cover. A proof that search always produces such a certificate for arbitrary graphs remains open.

The [runner](lean/Main.lean) takes `plan` or `stock` explicitly. The stock path rejects an absent capacity as well as a null one. The [inventory model](lean/Inventory.lean) receives rows grouped by stock key. Each historical allocation has a release amount, zero when absent. For every accepted key, committed units plus new debits plus the remaining balance equal capacity. The proof also relates gross awards to released and outstanding quantities. Python checks dependencies, recipients and unit identity before supplying these rows. The model cannot establish the issuer's authority to release them.

Lean can ask for more draw samples. The runner starts at 128 per draw and doubles the stream up to 8,192. Exhaustion at that limit stops the test. It produces no allocation verdict. The model favors readable lists and small inputs. Use the [scale checks](../STRESS.md) to assess the Python implementation.

The Python book and claim readers use the model’s allocation results during receipt checks. Python still validates the documents and computes the receipts. Tests compare the full JSON objects. They cannot prove equivalence between the English rules, the adapter and the two implementations.

## Run the acceptance checks

Use Java 21 and the `tla2tools.jar` asset from [TLA+ tools 1.8.0](https://github.com/tlaplus/tlaplus/releases/tag/v1.8.0). GitHub lists v1.8.0 as a release on 27 December 2026. Its [asset record](https://api.github.com/repos/tlaplus/tlaplus/releases/assets/949717512) identifies the jar. Preserve the verified jar with the execution record. The SHA-256 digest of the jar used here was `660e7b331afbf57249801377f8352d12d953c838bf94e1dedd6b4c42bc6766c8`. Verify the digest before use. The runner refuses a different binary. Set `TLA2TOOLS` to the jar’s absolute path, then run the following command.

```sh
python -B tla/check.py
```

The [base configuration](tla/Lifecycle.cfg) has one supply pool, three distinct one-unit obligations and capacity two. The runner also varies the bound on corrections and the claim windows. A paused request can span several completed transactions. A key identifies an obligation across revisions. A claim records an accepted route. It says nothing about payment.

A proposal specifies the current heads, releases and disputed keys. Intake closes before approval. If the heads have changed, the issuer must replace the stale proposal. Approval binds the proposed terms to the captured heads. The correction consumes that approval and reopens intake. An issuer can withdraw an unapproved proposal and reopen intake without advancing the revision.

### State space

Capacity is two except in the final run, where two keys compete for one place. A claim records the time and the revision that accepted it. A later correction leaves that evidence intact.

| Clock and claim windows | Keys | Maximum corrections | Distinct states | Depth |
| --- | ---: | ---: | ---: | ---: |
| Fixed at 0 | 3 | 2 | 112,235 | 15 |
| Fixed at 0 | 3 | 3 | 433,678 | 19 |
| Shared window [1, 3) | 3 | 2 | 595,013 | 18 |
| First [50, 100), then [101, 200) | 3 | 1 | 261,999 | 17 |
| [1, 7), [2, 5), [6, 7) | 2 | 2 | 492,310 | 20 |
| Same three windows, capacity one | 2 | 2 | 18,022 | 19 |

The last three configurations use distinct windows across revisions. An append in these runs must occur by the opening of its claim window. Within a second, transition order can place the cutoff before a new grant and its first claim. The model omits document indices. In the last two, the first correction occurs at second 1. The second occurs at 3, 5 or 6. These cutoffs fall before, at and after the expiry of revision 1 awards. The model samples integer seconds 1 through 7. TLC reached a history with a release, a grant in revision 1 and a claim at second 4 in revision 2. It also reached a history where revision 2 accepts claims for grants from both earlier revisions. Two deliberate errors apply the first or the latest window to every key. Each violates `Timely`. The invariant reads the grant revision, window bounds and acceptance cutoff directly. It also catches a modified transition that revives an expired claim.

The shared window tests decisions at times 0 through 3. The [issuer handover](../ISSUER.md) uses times 49, 50, 99, 100, 101, 199 and 200. It combines competition for a final place with a change of windows. A carried award keeps the window of its original grant. A request prepared under an earlier revision fails even within that window. The disjoint schedule also records the cutoff second. Claims on carried awards must come strictly later. The fixed and shared schedules abstract that cutoff.

[The runner](tla/check.py) checks the jar digest, state counts and depths. Separate runs confirm that 15 histories are reachable.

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
- A pending claim from the earlier revision fails at 99 even though a new submission would qualify.
- One claim succeeds at 99. The authority releases a different obligation and accepts its replacement at 101.

### Successive corrections

- Revision 2 accepts a claim at second 4 on a revision 1 award after a release.
- Revision 2 accepts claims against awards from both earlier revisions.
- A correction at second 5 leaves a revision 1 award reserved after its claim window closes.
- A correction at second 6 permits a claim on a new award while a revision 1 award remains unavailable.

### Draw timing

[Draw](tla/Draw.tla) fixes inputs at second zero. The clock runs through second 15. Each commitment names two future events. The first notice can appear at second 1, so only seconds 2 through 8 can supply events in a valid run. Events 2 and 3 represent malformed outputs when visible. Event 8 represents a gap in evidence regardless of its position. Among usable pairs, `{4,6}` and `{5,6}` yield execution errors. The others yield awards. Observation can lag behind availability. Event times and evidence classifications are fixed.

For decision `d` the cutoff is `d + 1` and publication is due at `d + 2`. The schedule permits a fallback only after first decisions through second 4. The model explores all eight subsets of permission for late, missing and malformed outcomes. Each failed event contributes its causes. The policy applies the same permission to every source with that cause. Before cancellation the model requires observation of every output present by the cutoff, including late and malformed outputs. An output at `d + 1` is late. Beyond that cutoff, the record shows absence unless there is a gap.

For an eligible cancellation, a proven timely publication permits a new commitment in second `d + 2`. The next decision is `d + 4` and its cutoff is `d + 5`. The model holds supply through that cutoff even after a late cancellation. Pair `{2,7}` represents an unproven cancellation time. Pair `{2,4}` represents inconclusive notice evidence after timely cancellation. With other pairs, the absence of a new commitment after timely cancellation represents a proven missed notice.

A verified award charges the reserve. Other verified terminal dispositions free it. The model combines publication, verification and supply update in one transition. TLC reached 147,412 states to depth 25. Thirty-six negative controls include reversal of a final decision, abandonment of a binding result, and suppression of an authorized fallback. Other controls test a late notice, premature expiry and confusion between absent and unresolved notices. Two witnesses distinguish absence from a malformed output at the cutoff. A third shows that permission for malformed and missing outputs cannot authorize a late malformed output. The other eighteen include late and unproven cancellation times and partial and complete permission for two causes. Other cases reach both kinds of notice closure, a gap together with a late event, readiness after malformed output and failure on the second attempt.

The model assumes authentic positions, accurate evidence classification and a fixed verdict for usable pairs. It abstracts approvals, projection equality, conversion, actual execution and the inventory book. It omits a single-event draw, events public before notice, subsecond timing, malformed replacement events, disputes over log contents and uncertain timing of known values. It samples a four-second shift. It checks neither the issuer’s actual schedule nor eventual publication or fairness across commitments.

### Claims across successive replacements

[Handover](tla/Handover.tla) combines two replacements, a queued request, the window [1, 3) and an original two-unit award. One branch closes intake while a route is pending. Another records a route before closure. Authorized releases are cumulative. At each revision the number of new units issued must fit within the latest cumulative total.

TLC reached 1,049 states to depth 12. One control erases an accepted route. Three mutations allow stale intake, a route outside the original window or a route at the cutoff. Four allow a claim after a release, a release after a claim, a decrease in the cumulative amount or double counting. Four witnesses reach a second reuse, a stale pending request, a carried route and a fresh claim between corrections. In the last history the first correction closes at 1. The winner claims at 2 and the next correction retains that route. The model abstracts journal contents and signatures. Parsing and validating the replacement documents remain outside this model.

### Closing two journals

The [two-journal model](tla/Journals.tla) represents each journal as a sequence of up to two claims with two possible identities per claim. The issuer captures the heads separately. Before closure, a claim can arrive or a competing branch can replace the last claim. After closure, the issuer must compare both approved sequences with the current sequences. `Refresh` clears a stale approval. The model permits another approval using the same captures. Acceptance still requires both current heads.

TLC reached 7,062 states to depth 11. It reached an accepted interleaving, a stale approval, two full journals and a stale branch with the same length as its replacement. It detected a missing second head, comparison of only one head, a write after closure, swapped heads and a comparison by length alone.

### Competing replacements

[Joint](tla/Joint.tla) models two issuers proposing changes to one book with two journals. This model permits approval before intake closes. The lifecycle model requires closure first. Both require closure at acceptance. A proposal binds its predecessor book and both journal heads. A competing proposal can advance the book without changing either journal. After closure, a second acceptance must still check the book. Reapproval can then bind a new proposal to the updated state.

One pending claim can compete with either proposal or an immediate write. The pending claim records its target journal, the current head of that journal and the book revision. At commit, the issuer must still be taking claims and both recorded values must match. A write to the other journal alone leaves the request valid.

Each journal represents one award. A proposal can release any subset of awards that have no route and no earlier release. `NoReleasedRoute` keeps the routed and released sets disjoint. `KeepReleases` requires each step to retain all previous releases. The model abstracts amounts and partial releases.

TLC reached 20,790 states to depth 12. One control erased the journal heads. Another ignored approved releases. `Terms` caught the resulting difference from the approved set. Five controls allowed a stale predecessor, either outdated journal, open intake during replacement or the wrong proposal. Three more permitted a pending claim against an obsolete book, a changed journal or closed intake. Three controls allowed a released award to gain a route, a routed award to be released or a previous release to disappear. Three witnesses show a route alongside a release, a pending claim blocked after release and both awards released after two acceptances. The other seven witnesses exercise competing approvals, a journal change, two successive replacements, both forms of stale claim, an unrelated write and a fresh claim after two replacements.

The model allows two book revisions after the initial state, one append per journal and one pending claim at a time. The separate journal model covers forks. Testing a live service would also require evidence that its commits implement these transitions.

### Assumptions about the issuer

The model assumes one authority can serialize writes and choose the authoritative branch before closure. Sequence identity represents the contents the issuer approves. Consensus, signatures, progress, partial payments and deployed services remain outside these checks. Run the models again when allocation or acceptance rules change.

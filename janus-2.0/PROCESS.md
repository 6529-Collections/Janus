# Janus 2.0 review and proposed release process

Independent readers can agree on every published example and still interpret an untested case differently. The proposed process pairs implementation comparisons with public review, explicit decisions on objections and a record of the evidence for each profile.

Maintainers have yet to approve a release or governance process. The [draft decisions](#wd42-review-decisions) below explain how the texts evolved. The [promotion criteria](#promotion-criteria) describe what the proposal would require for each stage.

**Working Draft 42** · Core `2.0-wd23` · Policy `2.0-wd42` · Experimental

## Status and scope

The `janus` value identifies the document format. Core plans use `2.0-wd23` and policy plans use `2.0-wd42`. During review, cite the exact draft archive digest or immutable revision along with the format. A release requires explicit approval. Janus is implementable offline without a 6529 account, EMMA, a hosted service or a particular programming language.

## Who decides

Under this proposal, maintainers would name the editors and profile owners and keep a public decision log in the [Janus repository](https://github.com/6529-Collections/Janus). Anyone can suggest a change, contribute a vector, build a reader or raise an objection. The proposal recommends publishing contributor terms and a disclosure process for material interests, patent claims and security reports before accepting proposals. The repository uses the [Apache 2.0 license](../LICENSE). Its scope does not grant rights to an issuer's data or art.

Editors would maintain the text and examples, with maintainers publishing each decision and its evidence. The proposal recommends that editors with a conflict abstain. An unresolved objection goes to a maintainer who did not write the proposal. Record reasons for accepting or rejecting the objection before advancement. If no independent reviewer is available, keep the issue open.

## A change request

Start with the smallest plan that illustrates the issue. Give reviewers enough information to reproduce the current behavior and assess the proposed change.

1. **Identify the rule.** Describe the use case, affected profile, exact draft revision and proposed text.
2. **Show the outcome.** Supply plans before and after the change and the expected allocations or errors. Flag any difference in validity or who receives an award.
3. **Explain the tradeoffs.** Cover compatibility, data exposure, operating cost and alternatives.

For example, the [two versions of the sale](../EXAMPLES.md#who-gets-a-second-chance) produce the same immediate awards. Only the follow-up reveals who lost an opportunity. Include dependent plans when the effect appears in a later decision.

Every accepted behavioral change requires updated normative text, schema review, positive and negative fixtures, and a proposed migration.

## Promotion criteria

| Stage | Required evidence |
|---|---|
| Working draft | Proposed semantics, machine-readable shapes and reproducible examples. Working drafts carry no release approval. |
| Public candidate | Publish the complete package, change log, open decisions, test instructions and a public review window of at least 30 days. Address substantive objections and restart review for material changes. |
| Stable core | Two independent implementations in separate codebases reproduce every applicable result, error and digest and agree on additional cases supplied by the other implementer. Publish exact versions and reports, record limitations, resolve contradictory examples, then record the maintainers' decision. |
| Stable profile | Meet the same interoperability bar for that profile. For chain bindings, also demonstrate a replay from a publicly checkable finalized historical view and a failed evidence check. Profiles can advance independently. |

A second wrapper around one interpreter does not count as an independent implementation. Arithmetic replay, input coverage, identity authority and settlement need separate evidence. An independently authored small reader that covers only some operations provides useful review evidence but does not meet the stable criterion.

## Versions and registry

Reserve wire versions for specific behavior. Readers reject unknown versions and fields. After publication, change the document version for any change to document validity, execution or digests. Change the report revision for incompatible verification fields or verdicts. Change the batch revision for incompatible transport rules. A change affecting several interfaces advances each affected identifier. Keep archived plans and their interpreter versions available. Never overwrite a previous normative release. Editorial errata preserve every previous result and rejection.

The registry consists of the field names, operations and profile errors in the [seven normative texts](README.md#specification). Later proposals must supply a unique name, responsible editor, status, version and test corpus. Do not silently assign meaning to arbitrary extra fields. Experiments use a separate declared version.

## Decisions to settle before a release

1. **Profile scope.** Require fungible balances for eligibility in the core. Offer EVM asset awards and 6529chain as explicit profiles in the first release. Verify additional network families under separate profiles.
2. **Tie policy.** The current draft defaults to the lower canonical ID and allows a seeded tie order. Decide whether to require an independently sourced tie seed for every public sale.
3. **Release evidence.** Seek independent third-party replication, select a public historical fixture and confirm native snapshot availability. Avoid requiring archival access from every person checking a plan.
4. **Shared decisions.** Specify who records the current accepted book digest and how updates are serialized. Verify time-indexed wallet transitions against independently accessible source records before a live history claim.
5. **Legacy support.** Preserve historical outputs and actual dependencies. Never silently rerun an old draw under the new sampler. Require an explicit review of changed winners in any migration.
6. **External claims.** Publish alias management, data retention and evidence review rules. Identify who serializes claims, how a recipient disputes an incorrect link and how an issuer reconciles a cancellation.

## WD42 review decisions

A single award unit cannot describe a proposal that needs both funding and time. The policy profile adds a separate plan version. Earlier approvals, claims and inventory records keep their original semantics. Exact portfolio search has a fixed input bound. Neither an infeasible plan nor one beyond the bound can silently fall back to a greedy result.

## WD41 review decisions

A log complete through the decision can still lack the last second of evidence. Without that second, an observer who saw no qualifying seal cannot distinguish a late seal from a missing one. The example now requires unresolved closure in that case. The draw model checks the cancellation evidence and tests the permission for each cause separately from the transition rule.

## WD40 review decisions

A known event schedule gives no evidence of an outcome after the cutoff. Missing and late outputs can lead to different replacement decisions. An interruption during the replacement digest exposed two hashes without the third. Readers now publish the group together. The Lean adapter checks detect loss of any proper subset of the four calendar fields. The proof still assumes the adapter chose the right source.

## WD39 review decisions

The accepting system cannot reuse an eligible reserve early on proof that publication was late. The model now checks that boundary and a missing cancellation timestamp. Expected event availability belongs to notice review before commitment. It cannot override the frozen evidence later. Inventory scale checks against the original asset remain an issuer duty under `2.0-wd23`.

## WD38 review decisions

A cancellation can have multiple causes. A missing entry can prevent proof of the first authorized notice. Check all causes and the entire relevant sequence before accepting a replacement or releasing supply. Resource limits during publication hashing interrupt comparison. The draw and inventory models now test mutations that discard a verdict or an accepted claim.

## WD37 review decisions

A fallback cannot expire before the preceding publication deadline or invalidate a successful attempt. The revised procedure gives notice evidence the same cutoff as replacement event evidence. The model and example distinguish a missing notice from missing proof. The late-event diagnostic now directs issuers to check all sources before cancelling.

## WD36 review decisions

A fallback can fail before its notice appears. The original schedule now sets the last position for that notice. A pending fallback retains the reserve. Only verified termination permits reuse. The model checks one such schedule. Profile checks follow the actual ancestry traversal. An unused candidate cannot change the result merely because it requires another profile.

## WD35 review decisions

A result can match before a verifier reaches a parent it cannot execute. Preserve that comparison and report incomplete ancestry. A source failure and an unresolved source in one draw require a single disposition. Unresolved evidence takes precedence. Apply the same cutoff and supply rules in the standard, example and finite model. The notice and the source evidence still require independent review.

## WD34 review decisions

A draw has a finite, preannounced window for evidence. A gap at the cutoff closes the draw without a retry. The [inventory rules](INVENTORY.md#6-reconciling-a-replacement) separate the temporary hold from the charge for an accepted award.

## WD33 review decisions

An unused draw cannot support an independent-selection claim. The [timing table](STANDARD.md#event-time-and-delay) sets out the effect of uncertain evidence. [Six cases](tests/wd33.py) demonstrate the difference between a seed that changes recipients and one that changes only the plan digest.

## WD32 review decisions

The [replacement check](compare_draw.py) rejects an index-only change. The [timing rules](STANDARD.md#event-time-and-delay) separate external availability from the time of calculation. The [schema checks](tests/wd32.py) cover ordinary and replacement reports.

## WD31 review decisions

All valid outputs in the decision second count as timely for finality. The [draw rules](STANDARD.md#event-time-and-delay) require separate proof of order before endorsement. The [local comparison](compare_draw.py) checks projection fields without giving an approval verdict.

## WD30 review decisions

The [selection procedure](STANDARD.md#checking-a-seed-commitment) accepts every valid final source value. A replacement must follow a predetermined schedule and preserve the allocation rules. The [draw model](formal/tla/Draw.tla) checks the published verdict and prevents restarting after publication or lapse.

## WD29 review decisions

A timely execution failure ends the draw. Only unavailable, late or invalid randomness can support a replacement under the announced policy. The [draw model](formal/tla/Draw.tla) separates the decision position from the reporting deadline. The [command tests](tests/wd28.py) check the notices visible to an issuer.

## WD28 review decisions

The notice binds fixed seeds that the projection clears. A valid timely outcome binds the issuer. The [draw model](formal/tla/Draw.tla) separates lateness from failure to act. The [replacement rules](INVENTORY.md#6-reconciling-a-replacement) explain which corrections require a separate opening register. The readers retain the same portable responses.

## WD27 review decisions

The [issuer checks](README.md#which-entrants-count) distinguish early, coincident and missing times. The [draw model](formal/tla/Draw.tla) now separates publication, observation, decision and cancellation. Local diagnostics leave document validity unchanged. An incompatible CSV declaration calls for an evidence review. Expanding the portable binding rule to reject it across different table kinds would require a new document version.

## WD26 review decisions

A deadline comparison cannot authenticate an independent draw. The [event rules](STANDARD.md#event-time-and-delay) specify the evidence to inspect. Static plan checks also leave adjacent histories and grouping policies to the issuer. The readers preserve the document rules and expose local notices outside the committed results.

## WD25 review decisions

The [preparation guidance](STANDARD.md#checking-a-seed-commitment) distinguishes a valid commitment from a plan that can pay every possible winner. The [history rules](OPERATIONS.md#history-rows-and-time-metrics) explain how observation frequency affects the facts supplied. The [inventory procedure](INVENTORY.md#6-reconciling-a-replacement) describes the limits of standalone receipts. These are evidence and interpretation clarifications. They change no document, error precedence or portable report.

The [reader tests](tests/wd25.py) check local warnings and wallet assignments. The [Lean runner](formal/lean/Main.lean) selects the stock parser explicitly, including when capacity is missing. The [release model](formal/tla/Release.tla) checks that capture precedes release.

## WD24 review decisions

The [version policy](STANDARD.md#profile-selection-and-version-policy) separates the text edition from document, report and batch compatibility. WD24 preserves every WD23 interface. Keep `parents` and `unused` as JSON integer counters. A report containing them is outside the Janus digest domain. Changing those counters to strings would require a report revision.

The [cancellation procedure](../EXAMPLES.md#auditing-a-cancellation) preserves execution error precedence. The [issuer guide](ISSUER.md#a-winner-returns-after-a-correction) distinguishes closing evidence from current claims. The [regressions](tests/wd24.py) cover both distinctions, roster choices and nested book errors.

## WD23 review decisions

The [transport rules](STANDARD.md#batch-transport) separate JSON decoding from argument checks. Readers can validate numeric syntax without converting the value. They must preserve review fields for recognized verification commands with invalid argument types. The [raw-line tests](tests/wd23.py) include invalid UTF-8, duplicate names and a valid request after malformed lines.

The reference reader now locates late failures at the delivery list or decision roster. The waiting-list book records the opening and later decision in the order the issuer describes. An earlier decision on an appended plan triggers a local warning. These changes preserve the ordering and payment rules.

The [current manifest](standard.json) pins the text under review. The [trial manifest](trials/wd23/standard.json) preserves what the independent author received. If an editorial change affects a hash, update the current manifest and document the difference. Preserve the trial as submitted. A change in meaning requires new conformance evidence.

## WD22 review decisions

A book must preserve the decision position of every active plan from first admission. A replacement needs that evidence to carry earlier awards. Adding the position later changes the plan digest. This rule also covers empty awards so that admission has one test for all active plans. An uncharged historical record can still use an asserted position under the existing evidence rules.

Keep address order for equal split remainders. Seeded ranking changes order within a rank, while splitting recomputes a priority from weights and addresses. A seeded split would change entitlements and require a new commitment rule. Make the existing choice explicit in the plan review.

Keep the common draft identifier while this revision changes book admission. Before a stable release, separate report evolution from changes to allocation semantics and define how readers negotiate report versions. Keep published rule references attached to the exact draft. The [verification matrix](tests/wd22.py) tests valid pin combinations and malformed arguments across all portable commands.

## WD21 review decisions

Use raw EVM addresses for structured histories. Check block identity across score inputs, but keep each method’s scores independent. A handover discloses every capacity before and after replacement. The issuer retains responsibility for supply approval.

Keep replay within a single draft. A future version bridge would need to pin each earlier evaluator and preserve the meaning of its errors, participant identities and committed results. An unrestricted mapping on participation records would also need a rule for historical ownership changes. Use dated EVM attribution where it applies.

Keep the draw procedure in an independently approved publication with the projection digest. An embedded procedure would need a portable description of events, conversion and recovery across issuers. A digest alone cannot establish the publication date or enforce the failure policy.

## WD20 review decisions

Keep award semantics unchanged. Give issuers a way to calculate commitments without running a placeholder draw. The final seed check still executes the plan. Retain `E_SEED` for compatibility across checks and distinguish the reasons in issuer diagnostics.

A matched book can coexist with a stale handover. Require an explicit `unchecked` continuity field. Bind the carried claim report to its book and retain the journal receipt intact. The [two-journal model](formal/tla/Journals.tla) tests stale closing heads when a claim arrives between snapshots.

## WD19 review decisions

Keep partial releases. An issuer can return part of an obligation to inventory. Require `blockedByRelease` so a verifier can distinguish the retained liability from an award the original journal can still route.

Keep deterministic address order. Warn issuers when a selection depends on it. A change to a draw or tie rule requires approval of a different plan. A missing numeric observation still gives `E_MISSING`. The [three-source plan](../EXAMPLES.md#combine-three-sources) now expresses its intended population through an intersection.

The [proof register](formal/PROPERTIES.md) distinguishes stock syntax from range checks and links grant accounting to the prepared input steps. The lifecycle invariant checks original claim windows independently of the transition guard. The [reader trial](STRESS.md#wd19-independent-trial) uses the command interface in the standard.

## WD18 review decisions

A publication comparison preserves the type of every value. Some languages compare `false` and `0` as equal. That equality would let two distinct reports pass the same comparison.

An undated parent can omit a block time that another plan supplies. A record cannot place that parent before the latest known block it read. This check uses the full graph so the order in which the verifier receives the plans cannot change the answer.

A seed commitment binds a decision time. Moving that time after the outcome becomes known would let the issuer choose whether to keep the outcome. A late event requires cancellation or a fresh commitment to a future event.

## WD17 review decisions

A frozen journal proves which claims preceded a correction. Requiring the same digest at every later correction also prevented a later correction from recording a valid new claim on an intact award. WD17 preserves the exact [opening prefix](INVENTORY.md#7-claiming-a-carried-award). A new route requires a fresh request and the original window still governs it. Each later correction commits to the longer history.

The [replacement verifier](INVENTORY.md#8-verifying-a-replacement-report) distinguishes agreement with the publication from agreement between the two books. A reviewer can reproduce a conflict exactly. Authority, evidence and settlement remain separate questions.

Readers now use one [seed projection](STANDARD.md#checking-a-seed-commitment) and one JSON depth limit. Verifiers still need independent evidence of when the issuer published the rules.

## WD16 review decisions

A [replacement report](INVENTORY.md#6-reconciling-a-replacement) binds two books and accounts for prior allocations row by row. Releases give cumulative totals. The issuer retains the authorization history and freezes final journal heads. The book receipt alone cannot establish continuity.

Omitting a block time leaves the time open. Any supplied time for the same block still constrains all relevant plans. The `undated` warning identifies awards that cannot become charged evidence.

The result continues to identify the plan by digest. For a standalone display, fetch the exact plan and show its unit alongside the amount. The parent’s unit and the child’s expected unit answer different questions. Preserve both checks. The active dependency rule also remains explicit. Chronology alone cannot establish every intermediate edge through undated evidence.

A fresh implementation by a coding agent provides interoperability evidence. It does not by itself satisfy the independent maintenance and outside review requirements for stable release.

## WD15 review decisions

A missing document, a parent that fails to execute and an award in the wrong unit call for different responses. A verifier now identifies the [first failed edge](STANDARD.md#replaying-parent-plans). The [portable report corpus](vectors/verification.jsonl) records outcomes for implementations in other languages.

WD14 allowed a later plan to supply the time of an undated award charged at opening. Require the original decision in a book. The [undated example](books/undated-opening.book.json) now fails. Optional block times supply a lower bound on decision times. They require independent confirmation.

An approved [opening release](INVENTORY.md#opening-releases) reduces the outstanding obligation while preserving the earlier result. A later append cannot change a release. Replacing the inventory book still requires issuer approval and reconciliation.

## WD14 review decisions

### Entrants and award units

A verified roster can exclude every losing applicant. The [alternative sale](vectors/winners-roster.plan.json) illustrates this case. Report a nonempty roster equal to the winners with `winnersOnly`. A completed link traversal reports the warnings for the root and every reached plan. The condition is informational because all entrants can legitimately win.

A numeric award can represent a spot or an asset quantity. The result commits to its plan by digest. WD14 lets a child require an exact unit by supplying `expectedUnit` on the relevant record. Check it on every parent edge, even for repeated citations. An omitted field leaves earlier behavior intact. A standalone execution cannot certify the unit.

### Implementation evidence

The [error matrix](tests/precedence.py) combines pairs of failures. The [Replay workflow](../.github/workflows/replay.yml) now runs the second reader and the comparison suite on pull requests. At WD14, Lean and TLC ran manually. The [property register](formal/PROPERTIES.md) distinguishes the allocation proofs from the bounded model of claim acceptance.

For the [WD14 comparison](STRESS.md), both maintained readers agreed on all 1,610 requests. The [formal checks](formal/README.md) compared separate adapters on 1,478 plans, including 135 preflight rejections.

A third implementer received the six WD14 texts and the command interface before seeing any comparison cases or other implementation. The first submission agreed on all 1,610 requests. Both maintained readers also matched the 738 requests derived from the third implementer’s tests. The [trial record](STRESS.md#wd14-independent-trial) identifies the submitted reader and the limits of that evidence.

## WD13 review decisions

A child can incorrectly award a spot to an [extra entrant](vectors/extra-entrant.plan.json) and still reproduce the published result. Link verification detects that the original roster excludes that entrant. The report now distinguishes the two checks. Publishers can review old subjects that still appear under current groups, including in individual plans inside a book.

The [catalogue](tests/catalogue.py) checks distinct input digests for 347 plans and 90 books. The corrected examples cover reversed rosters, omitted entrants and conflicting copies. Independent events with the same rules and population now use distinct IDs in the sale and attribution examples.

We adapted both WD12 readers for WD13. The [comparison](tests/interop.py) found no differences in required behavior across 1,329 requests. It checks for unexpected fields as well as missing ones, with explicit exceptions for optional details. This run reused the second implementation. A fresh implementation from the WD13 texts would supply additional evidence.

The [proofs](formal/PROPERTIES.md) now cover successful settlement under stated conditions and count accepted samples by weight. The lifecycle model includes a closing time and a way to reopen intake without approving a correction. Calendar projection still uses the Python adapter.

**Question raised in WD13.** A record can contribute numeric weights. The result identifies its plan by digest. Reviewers need that plan to recover the unit. Before adding a unit to every result, decide how a child would declare which units it accepts and how to handle intentional conversions. WD13 keeps the existing allocation format.

## WD12 review decisions

The same wallet can represent different groups in [two rounds](books/two-historical-groups.book.json). Moving the mapping to each record allows both attributions. Repeated citations of the same parent still have to agree. Removing the record’s extra entrant list leaves one source of roster evidence.

One issuer can open claims before a second issuer publishes a follow-up. Check an asserted decision against the original claim opening whenever the original plan is available. Readers can also detect inconsistent CSV declarations before they obtain the original bytes.

These changes affect document shape and acceptance. The [migration steps](README.md#migrating-from-working-draft-11) require new approvals. The [formal checks](formal/README.md) document proof boundaries and test competing decisions. The [second reader](independent/README.md) started from the six WD12 texts and the command interface.

### WD12 independent implementation

The second implementer received the six texts and the command interface. The submitted reader passed 22 local tests. It agreed with the reference reader on allocation amounts and rejection codes. Three failed book comparisons omitted optional details. Three rejected claims listed source rows that the reference report omitted. The reference reader now includes the source rows once the underlying claim plan succeeds.

The WD12 [comparison suite](tests/interop.py) checked 1,323 requests, including examples from both implementations. It checked required report fields and compared optional book details when both readers supply them. The [formal run](formal/README.md) separately checked the 1,467 plan results against the second reader. The suites overlap.

## WD11 review decisions

A past award can support a win count without a roster. WD11 allowed records to disagree about unconfirmed entrants. They must agree on the attribution of every [committed entrant](vectors/wd11-committed-conflict.plan.json). An ordinary record uses `historicalGroups` only when named. A calendar record uses the event binding. Both precede any successor lookup.

Check overlapping calendars, structured histories, token scales and ERC-721 owners across all linked evidence. Keep the evidence behind a review separate from the replayed result. A [CSV check](EXTERNAL.md) identifies the plan and input that matched the submitted rows.

### WD11 independent implementation

The independent reader initially interpreted two verification report counts as strings. Section 8 specifies JSON integers for those counts. The reader also counted input IDs after building a dictionary, so it missed duplicate names. The [revision tests](tests/revision.py) check both rules. The comparison copy now keeps computed inventory details on a failed publication check. Those extra details are optional.

## WD10 review decisions

The [dated sale](vectors/sale-time-only.plan.json) records two awards without claiming the winners were the only entrants. The second plan can count wins. A loss requires a [committed roster](vectors/holder-roster.plan.json). Verify roster completeness and publication time separately.

[Asset histories](OPERATIONS.md#asset-histories) identify raw EVM holdings. Check the balances at the start of an overlap and the events that change them. A history without an asset can describe a derived quantity. [Book reports](STANDARD.md#review-scope) distinguish commitments attributed to recorded awards from reservations still requiring an explanation.

### Source lists on incomplete ancestry

In the WD10 trial, one reader listed inputs from a parent whose result failed comparison. Report only the root inputs if traversal stops early. Report the complete set after traversal, including when the subsequent graph checks find a conflict.

## WD9 review decisions

The [opening cutoff](INVENTORY.md#3-replay-and-debit) applies even when an award has no dependency on the first active plan. The issuer must establish the underlying obligations independently. Check that the cutoff and the charged evidence remain fixed when appending plans.

The [TDH and level example](vectors/level-day-before.plan.json) fails because the same view cannot both precede the first TDH day and represent day 48. [Verification options](STANDARD.md#verification-options) now have explicit failure behavior. The checker distinguishes local resource limits from missing documents and reports awards on unlisted stock separately.

## WD8 review decisions

A decision cannot predate its cited observations. A positive award on listed stock that depends on an active plan cannot count toward the opening balance. Two observations at the same view must agree where they overlap.

The [indexed control](vectors/same-round-indexed-control.plan.json) now compares an ordinary record with a calendar record at the same position. The [two grouping rules](ISSUER.md#current-balances-and-earlier-wins) separate an earlier winner from a later merger. The [verification rules](STANDARD.md#verification-reports) define which digest a report names, including after disagreement.

### Clarifications after the WD8 implementation trial

A well-formed ordinary record on the wrong chain gives `E_RECORD`. A conflict with the selected calendar network gives `E_TIMELINE`. A document containing null or JSON numbers has no Janus digest. The [regression checks](tests/revision.py) exercise both distinctions.

## WD7 review decisions

The review of WD6 reproduced a consolation award for someone absent from the original sale. A decision now names the sequence that counts as entry. The [eligible roster](vectors/holder-roster.plan.json) qualifies one losing applicant for the [consolation award](vectors/consolation.plan.json). The [missing roster](vectors/unearned-loss.plan.json) and [omitted winner](vectors/absent-player.plan.json) both fail with `E_RECORD`.

WD7 added a successor lookup for later consolidation, indices without calendars, explicit history networks, snapshot consistency across evidence, cutoff checks and verification reports for published errors. Evidence can depend on an earlier active debit when all active descendants follow that debit. Opening commitments and prior book prefixes remain fixed. The core retains history to keep a single interpretation of past awards.

### Clarifications after independent implementation

The final WD7 texts clarify that the external register rule applies across all evidence and that a claim verification report includes the underlying award digest. A supplied pin that cannot be computed gives `integrity`. See the [documentation history](../CHANGELOG.md) and [offline checks](STRESS.md).

## Decisions retained from WD6

| WD6 decision | Evidence |
|---|---|
| Compare the effective index, including implicit zero | [Position conflict](vectors/ordinary-vs-nonzero.plan.json) |
| Compare each entrant in each destination | [Changed loser](vectors/wd11-committed-conflict.plan.json), [matching owners](vectors/same-attribution.plan.json) |
| Compare all reachable decisions across branches | [Different positions](books/positions-branches.book.json), [different owners](books/calendars-branches.book.json) |
| Keep execution, comparison, ancestry and source checks distinct | [Verification rules](STANDARD.md#8-reproduction-and-proof) |
| Preserve simultaneous prizes with consistent evidence | [Two awards](books/two-consistent-prizes.book.json) |

## Earlier decisions retained from WD5

| Issue | Decision | Examples |
|---|---|---|
| Prior round recorded at two times or with different entrants | One event per plan digest. Compare every reference before use, including evidence and unused inputs. | [Conflict](vectors/two-winners.plan.json), [two valid prizes](books/two-consistent-prizes.book.json) |
| Matching and arithmetic | Preserve the first path, bound the initial weight total, check history totals when sampled and keep the wider grouped coin range. | [Matching](vectors/paths.plan.json), [sum limit](vectors/draw-weight-1.plan.json), [timing](vectors/domain-first.plan.json), [coin grouping](vectors/native-grouped.plan.json) |
| Shape and consistency | Check the complete embedded result shape before references. Preserve the specific match recipient exception. | [Range](vectors/record-unused.plan.json), [priority](vectors/record-precedence.plan.json), [match](vectors/reject-wrong-match-domain.plan.json) |
| Inventory precedence | Traverse all record edges. Check evidence metadata before commitment totals. One counter per exact stock key. | [Evidence](books/past-confirmed.book.json), [separate counters](books/two-domains.book.json) |
| Native, external and mixed profiles | State which capabilities a reader needs, permit explicit in-plan score transformations and distinguish a signer change from a different owner. | [Transformed score](vectors/computed-weight.plan.json), [later view](books/later-membership.book.json) |
| Timing and corrections | Add the required claim opening, reject early decisions and reconcile old obligations before activating a replacement. | [Early opening](vectors/before-cutoff.plan.json), [operator exercise](tests/closeout.py) |
| Identity, appeals, public links and waitlists | Check disclosures as a whole, confirm each assignment privately, and label the scope of independently checkable evidence. Preserve conservative stock accounting. | [Issuer walkthrough](ISSUER.md) |

A public candidate still needs an outside review. Require a historical replay, a negative source-evidence test and an issuer rehearsal against the actual acceptance system before using the relevant profiles for a live event.

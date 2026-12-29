# Janus 2.0 draft guide

A plan records the inputs and rules of a distribution. Its result identifies the plan by digest and states who earned what in each phase. A verification report tells you which parts of that decision a reader reproduced and which still need evidence.

Run the commands below with the [reference reader](replay.py). The [worked examples](../EXAMPLES.md) use the [standalone reader](independent/README.md) to check the same sale. Both run offline after setup. The [applications guide](../APPLICATIONS.md) includes decisions that require no wallet. The [WD23 trial](STRESS.md#wd23-independent-trial) compares their answers with a separate JavaScript reader. The [WD22 record](trials/wd22/README.md) distinguishes the original submission from the corrected reader.

**Working Draft 42** · Core `2.0-wd23` · Policy `2.0-wd42` · 28 December 2026 · Experimental

[Read the standard](STANDARD.md) · [Find a profile](#specification)

[Check a publication](#check-a-publication) · [Run the full test suite](STRESS.md)

[Use WD23 documents](#using-working-draft-23-documents) · [Migrate from WD22](#migrating-from-working-draft-22)

## Compare two admissions rules

The [policy interface](POLICY.md) takes an ordered set of decisions over declared people, resources and prior awards. It also defines conditional offers as a separate type of plan. Use Python 3.12 from `janus-2.0/`. These commands use only the standard library.

```sh
python policy.py run policy-examples/schools.json
python policy.py verify policy-examples/schools.json policy-examples/schools.result.json
python policy.py explain policy-examples/schools.json b
python policy.py compare policy-examples/schools.json policy-examples/serial.json
python policy.py extend policy-examples/opening.json policy-examples/promotions.json
```

First compare the `planHash` in the `run` output with the digest from the approval record. For this example the approved digest is `3cd91643d4b67ac50567e87bebc81b4b0ab381dd2bb2e388598e3e7b4d4f0b37`. Stop on a difference. Then check that `verify` returns `matched` for that same plan and the published receipt. The serial choice plan matches its own receipt but has a different digest. It cannot stand in for the approved plan.

Both admissions rules fill two places. Only deferred acceptance assigns B to X. The comparison reports four changes because A moves between schools, B loses X and C gains Y. The last command checks a separate [waiting list](policy-examples/README.md#who-receives-the-next-offer) against its earlier record.

Use `policy.py` for `2.0-wd42` documents and `replay.py` for the `2.0-wd23` documents below. Record the interface with each error. In a core plan `E_LIMIT` can mean that a recipient exceeded a personal ceiling. In a policy plan it means the calculation exceeds a [work bound](POLICY.md#8-conformance-bounds-and-evidence). The two interfaces have distinct schemas. Keep the evidence for any conversion between them.

## Check a sale and its follow-up

Four wallets hold a token. Three meet the threshold. Two win mint spots. The [follow-up](vectors/consolation.plan.json) gives the remaining eligible wallet one spot. See the [balances and tie](../EXAMPLES.md#who-gets-a-second-chance) before you run the example.

Use Python 3.12 from `janus-2.0/`. The first command needs a package source. The remaining commands run offline.

```sh
python -m pip install jsonschema==4.25.1
python replay.py vectors/holder-roster.plan.json
python replay.py --verify vectors/consolation.plan.json vectors/consolation.result.json --links vectors/holder-roster.plan.json
```

In the first result, find the three addresses under `decision.entered`. Compare them with the two addresses in `allocations`. The address ending in `33` appears only in the roster.

The final report gives `status` as `matched`, `ancestry` as `verified` and `parents` as 1. It leaves `authority` and `settlement` unchecked. Use the [second reader](independent/README.md) to repeat the check with only the Python standard library.

## Read a verification report

| Question | What to look for |
| --- | --- |
| Did the arithmetic reproduce the publication? | `comparison` records the outcome of the comparison. Check the final `status` too. A later parent check can still fail. |
| Did the verifier replay earlier decisions? | For a plan that uses earlier records, `ancestry` distinguishes `unchecked`, `incomplete` and `verified`. |
| Did anyone check the source data? | Review the `sources` rows and any evidence in `reviews`. A match alone leaves balances and identity claims unconfirmed. |
| Did the issuer deliver the award? | Check `settlement` against separate evidence such as a transfer record. |

The [extra entrant](vectors/extra-entrant.plan.json) gets a spot if you accept the supplied roster. The [missing entrant](vectors/missing-loser.plan.json) loses a spot. Both plans reproduce their published results in isolation. Supply the [original sale](vectors/holder-roster.plan.json) with `--links` and both reports give `disagreement`.

### A committed roster can contain only winners

The [alternative sale](vectors/winners-roster.plan.json) records entrants after the grant. The [follow-up](vectors/winners-consolation.plan.json) therefore awards no consolation spots. Replaying both plans succeeds. The parent row in `planWarnings` includes `winnersOnly` because its nonempty roster equals the winners. Check the issuer’s entry rule. It is possible for every entrant to win.

### A parent can use a different unit

A record can state `expectedUnit`. The [correct expectation](vectors/expected-unit.plan.json) names the paid mint. The [conflicting expectation](vectors/wrong-unit.plan.json) names a guest mint. Both calculations run in isolation. Supplying the original sale distinguishes the two. The second link check returns `disagreement` and the [book](books/wrong-unit.book.json) returns `E_LINK`.

## Specification

Seven normative texts define WD42. The first three cover the core and the optional asset output rules. The next three define optional profiles. The seventh defines the separate policy interface. Declare the [roles and profiles](STANDARD.md#2-scope-and-conformance) your implementation supports. The [review proposal](PROCESS.md) describes the evidence needed for a release.

| For this task | Read |
| --- | --- |
| Encode a plan and compare its result | [Standard](STANDARD.md) |
| Calculate scores, draw winners or allocate limited supply | [Operations](OPERATIONS.md) |
| Attribute past entries when a wallet changes hands | [Identity over time](IDENTITY.md) |
| Reconcile several plans against the same supply | [Shared inventory](INVENTORY.md) |
| Use native assets or standing | [6529chain](6529CHAIN.md) |
| Import a register and handle claims | [External identities](EXTERNAL.md) |
| Assign multiple resources or replay a waiting list | [Policy](POLICY.md) |

### Consistency across plans

Use this index when two plans cite the same evidence. Check every input in a plan, every reachable parent in a link check and every evidence or active plan in an inventory book. The linked sections define the exact comparison keys and error order.

| Compare | Match on | Conflict |
| --- | --- | --- |
| [Block hash or state root](STANDARD.md#52-snapshot-and-cross-chain-selection) | Network and block number or height | `E_BINDING` |
| [Block time](STANDARD.md#consistency-across-observations) | Known timestamps for the same block and all affected decisions and claim openings | `E_BINDING` for inconsistent observations, `E_RECORD` for an earlier recorded decision |
| [Raw observations](STANDARD.md#consistency-across-observations) | Balances, owners, quantities and native metrics at the same network view, before account mapping or selection | `E_BINDING` |
| [Account mappings](STANDARD.md#consistency-across-observations) | Same source account, view and destination, including the declaration key for a declared register | `E_BINDING` |
| [Asset histories](OPERATIONS.md#asset-histories) | Values in overlapping intervals for the same asset and wallet. An ERC-721 token can have only one owner at a time. | `E_BINDING` |
| [Currency scale](STANDARD.md#52-snapshot-and-cross-chain-selection) | Currency on its network, even across snapshots | `E_BINDING` |
| [CSV rows in order](EXTERNAL.md#2-declared-sources-and-sso) | Evidence digest, table kind and snapshot chain | `E_BINDING` |
| [Wallet attribution](IDENTITY.md#4-consistency-and-failure-order) | Destination, source network and wallet over the overlapping interval | `E_BINDING` |
| [Earlier decision](IDENTITY.md#one-account-of-a-decision) | Original plan digest, with subject comparisons per destination | `E_RECORD` |

Check the [parent link](INVENTORY.md#3-replay-and-debit) before comparing facts across plans. A missing or mismatched parent in a book gives `E_LINK`. A standalone link check uses the [verification statuses](STANDARD.md#verification-reports).

## Which account gets credit?

A wallet wins a place. A month later its owner consolidates two wallets under one account. Who gets credit for last month’s win? Janus keeps the original [award](vectors/wd11-current-only.plan.json) separate from the later merger.

| Question | Field |
| --- | --- |
| Which balances count together today? | `groups` |
| Who received credit at the original event? | `historicalGroups` on an ordinary record or `bindings` on a calendar record |
| Who inherits that credit for this plan? | `successor` |

An [empty successor table](vectors/wd11-empty-successor.plan.json) leaves past credit intact. See [identity over time](IDENTITY.md) for the order of these lookups.

An ERC-721 can [change hands](vectors/wd11-transfer.plan.json) at one event. The new owner cannot [receive it first](vectors/wd11-early-credit.plan.json) while the seller still holds it. The same check applies across plans in a book or a verified chain of earlier awards.

## Which entrants count?

Check the complete entrant list against the signups before approval. A `winnersOnly` warning means the nonempty roster equals the winners. Its absence cannot rule out a partial roster. In a dated record, verify the historical mapping for every recorded entrant, even a loser in a later wins-only calculation. An unbound entrant can cause `E_TIMELINE`.

For single commands, the two Python readers and `portable.py` print local notices to standard error. Use `replay.py PLAN` or `portable.py plan PLAN` to inspect local selection, priority, grouping and CSV notices. Use `commit-seeds` and `check-seeds` for draw timing. The standalone reader omits the reference checks for address priority, `csvConflicts`, `selectedPopulation`, `matchOrder`, `laterBindings` and `staticGroups`. Batch mode omits this stream. Verification reports can include local diagnostics. A successful seed commitment prints `seedOutcomes: unchecked`. An undated projection also prints `undated`. Add the decision before announcing a timed draw. In the reference reader, `selectedPopulation` names selection or payment steps upstream of the declared population. Check who the roster excludes. When reversing address priority preserves assignments but changes their order, `matchOrder` identifies the match. Inspect any later step that uses this order. Review `staticGroups` for retrospective grouping and `laterBindings` for calendar changes after the decision. These local notices cover the submitted plan. Inspect linked evidence separately. For a binding draw, `claimOpensTooEarly` means the claim window leaves no room for the required evidence cutoff and publication deadline. Check the actual schedule separately. This warning does not affect replay.

In the reference reader, `splitPriority` identifies a split at a remainder tie. `roundPriority` flags priority at a partial round. `matchPriority` flags a change in assignments when the reader reverses address priority. Review the selection rule for each named step. The `earlierDecisions` notice lists appended plan IDs that precede a prior decision. If IDs repeat, check every matching position against the predecessor.

The projection comparison leaves `fixedSeeds` and `schedule` unchecked. Inspect those fields in both approved notices.

Both Python readers flag `classifySeeds` for multiple seeded steps. Compare each value against the approved notice. For `commit-seeds` and successful `check-seeds`, `noAwardPath` lists seeded steps without an explicit dependency path to a grant or split. A path alone cannot prove a change in awards. Check for a tied rank that never cuts the roster, a draw of the entire population or a later offsetting payment.

Review `untimedInputs` and establish the order within any `eventSharesInputSecond` or `eventSharesDecisionSecond` from source evidence. For a binding calendar the timing check uses the latest change. A calendar without changes has no observation timestamp. A history uses its exclusive end as the coverage cutoff. An alert at that boundary calls for evidence that the full interval was known. For a table with no time field, such as a static group, retain dated source evidence outside the plan. Verify its opening subject and coverage independently. Check a `zeroSeed` against the conversion procedure. A timed check that reports `eventBeforeInputs` cannot support a claim of independent selection. A book with `missingClosing`, `closingCountMismatch` or `missingOpening` needs a [handover review](INVENTORY.md#6-reconciling-a-replacement) before anyone relies on its releases. The count compares closing digests with charged claim plans. It cannot verify their contents. Inspect `blockedByRelease` even after reconciliation and obtain approval for any `capacityChanged` notice.

Two holders win a sale. Can the next round award a place to someone who entered and lost? A [dated award](vectors/sale-time-only.plan.json) supports a [win count](vectors/time-only-wins.plan.json). A [loss count](vectors/time-only-losses.plan.json) needs an entrant roster. Omitting the roster means the issuer made no claim about who entered. An empty roster means nobody entered.

The [verification report](STANDARD.md#review-scope) lists unchecked sources and external decisions. For a shared inventory it shows how much of each opening commitment the listed evidence accounts for. Review any [simultaneous awards](books/simultaneous-shows.book.json) before accepting the order. The reader also compares currency scales and [overlapping histories](vectors/history-overlap.plan.json).

## A festival with no wallet requirement at entry

Three students have 30, 10 and 20 visits. The top two each get two tickets. The [plan](vectors/festival.plan.json) includes the attendance rows and the frozen membership list. Only the CSV check needs the original file.

```sh
python external.py check-csv vectors/festival.plan.json attendance external/attendance.csv
python external.py claims vectors/festival.plan.json external/festival-1.journal.json
python external.py extend-claims vectors/festival.plan.json external/festival-1.journal.json external/festival-2.journal.json
python external.py verify-claims vectors/festival.plan.json external/festival-2.journal.json external/festival-2.receipt.json
```

The first claim routes two tickets. The extension adds a second member who chooses the same destination wallet. The final receipt routes four tickets. The [claim rules](EXTERNAL.md#4-deferred-claims) leave the original inventory debit unchanged. No transfer takes place. Do not use real account data in examples. All aliases and proof digests here are fictional. The short, predictable aliases make examples readable and are unsuitable for production.

Compare the [attendance CSV](external/attendance.csv) and [membership export](external/members.json).

Read the [issuer walkthrough](ISSUER.md) to follow an appeal from the first claim through closeout. It explains the privacy review, authorized releases, claim windows and limits on what an attendance export can prove.

## Four overlapping audiences

The [200-place example](vectors/four-communities.plan.json) reserves 50 places each for NFT owners, members in enrollment order, exhibition visitors and a seeded newsletter draw. It matches across groups before awarding one place per subject. The visitor set prioritizes ascending aliases. Use a list for arrival order. [Check the book](books/auditorium.book.json) or run these commands.

```sh
python external.py check-csv vectors/four-communities.plan.json visits external/visits.csv
python inventory.py books/auditorium.book.json
```

## Shared supply

Two plans draw on a supply of 100 units. Earlier commitments reserve 10. Inspect the [receipt](books/full.receipt.json) to see each plan’s debit and the remaining supply after both awards.

```sh
python inventory.py books/full.book.json
python inventory.py --verify books/full.book.json books/full.receipt.json
python inventory.py --extend books/opening.book.json books/full.book.json
```

The first command computes the entire receipt. The second compares a claimed receipt with the full replay. The third checks whether the proposed book extends the previous one. Supply an independently trusted predecessor. The tool has no mutable authoritative state. A live issuer must separately serialize acceptance against the current digest.

## Time and ancestry

The [first plan](vectors/new-day-45.plan.json) counts qualifying time for a principal whose wallet binding begins halfway through a 90-day window. The [second](vectors/new-average.plan.json) averages balances over the entire window. The [third](vectors/new-entry-after.plan.json) attributes an earlier win at the exact event when the binding changed.

```sh
python replay.py vectors/new-day-45.plan.json
python replay.py --verify vectors/new-average.plan.json vectors/new-average.result.json
python replay.py --links vectors/new-entry-after.plan.json vectors/prior-1.plan.json
```

Result verification and ancestry verification are separate. The link command requires the explicit files of all parent plans. It checks each referenced result by recomputing its parent. It cannot authenticate who approved these plans or verify off-chain entry and identity evidence.

## Verify a published result

```sh
python replay.py --verify vectors/prior-1.plan.json vectors/prior-1.result.json
python replay.py --verify vectors/one-winner.plan.json vectors/one-winner.result.json --links vectors/prior-1.plan.json
```

Use `--plan-hash` and `--result-hash` with independently obtained digests. Without those arguments the tool checks agreement with the supplied files. Add `--links` for ancestry.

On failure, the reference reader’s `stage` field identifies where processing stopped. A successful comparison ends at `complete`. The report names checked parents and lists unchecked input sources. A matched rejection still exits unsuccessfully. Use `--core-only` to rehearse refusal of optional plan profiles before execution. The normal reader supports every `2.0-wd23` profile. Use [`policy.py`](policy.py) for the separate `2.0-wd42` policy interface.

## Files

| Input or tool | Output or companion |
| --- | --- |
| [Policy commands](policy.py) | [Policy algorithms](policy_engine.py) |
| [Policy plan schema](schema/policy-plan.schema.json) | [Plans and receipts](policy-examples/README.md) |
| [Policy request schema](schema/policy-request.schema.json) | [Policy response schema](schema/policy-response.schema.json) |
| [Policy comparisons](tests/policy_cases.py) | [Policy schema checks](tests/policy_schema.py) |
| [Core plan schema](schema/plan.schema.json) | [Result schema](schema/result.schema.json) |
| [Book schema](schema/book.schema.json) | [Book receipt schema](schema/book-result.schema.json) |
| [Claim journal schema](schema/journal.schema.json) | [Claim receipt schema](schema/claim-result.schema.json) |
| [Replacement report](schema/replacement.schema.json) | [Carry report](schema/carry.schema.json) |
| [Canonical digest](schema/digest.schema.json) | [Seed projection](schema/commit-seeds.schema.json) |
| [Seed verification receipt](schema/seeds.schema.json) | [Commitment rules](STANDARD.md#checking-a-seed-commitment) |
| [CSV import schema](schema/import.schema.json) | [Schema source](schema_source.py) |
| [Verification report schema](schema/verification.schema.json) | [Report requirements](STANDARD.md#verification-reports) |
| [Plan evaluator](replay.py) | [Plan cases](vectors/index.json) |
| [Inventory checker](inventory.py) | [Book cases](books/index.json) |
| [Claim and import tools](external.py) | [Issuer walkthrough](ISSUER.md) |

The [CSV importer](external.py) takes a kind string, a chain string and raw bytes. A numeric chain argument returns `E_CSV`. The header follows the same quoting rules as other fields.

Run the tools on the original bytes. Parsing JSON first can hide duplicate keys. The schemas alone cannot check every numeric bound, relationship or accounting rule. Use the [test suite](STRESS.md) with bounded offline data.

## Check a publication

For books, pass `--book-hash` and `--receipt-hash` to `inventory.py --verify`. For claims, `external.py verify-claims` accepts `--plan-hash`, `--result-hash`, `--journal-hash` and `--receipt-hash`. Each takes an independently obtained digest. The result digest identifies the allocation, even when a later claim fails. See the [report schema](schema/verification.schema.json) and [comparison order](STANDARD.md#verification-reports).

## Using the migration notes

The notes below describe successive changes. Start with the draft that produced your documents, then review each later change in order. The [version policy](STANDARD.md#profile-selection-and-version-policy) explains how to preserve evidence when an earlier decision matters to a WD23 plan.

## Using Working Draft 23 documents

WD24 through WD42 retain `2.0-wd23` for the core interface. Keep existing documents, approvals, parent links and commitments. Report the [edition and interface revisions](STANDARD.md#profile-selection-and-version-policy) separately. A content change, including adding a roster or renaming a step, still changes the digest.

The reference command `python inventory.py BOOK` writes local diagnostics to standard error. For `E_PLAN`, look for the plan pointer and inner code. For `E_COMMITTED`, check the decision, opening, release or commitment at the indicated location. The portable error stays the same.

## Migrating from Working Draft 22

1. Keep the original WD22 bytes and approvals. A WD23 calculation has new digests. Rebuild any dependent links, books, seed commitments and receipts before review.
2. Follow the [batch rules](STANDARD.md#batch-transport) before opening files. For example, a request beginning with `verify` and followed by a 5,000-digit integer is syntactically valid JSON. It fails argument validation and retains the review fields. An unquoted `NaN` makes the entire line invalid and gives a generic usage error.
3. The [waiting-list example](books/waitlist-approved.book.json) now closes intake at 60 and awards at 61. A plain exclusion list cannot establish when the excluded winners became known. Retain the earlier result and check its time separately.
4. The reference command `python inventory.py --extend OLD NEW` writes `earlierDecisions` to standard error if an appended plan predates a previously accepted active decision. This local warning leaves the receipt unchanged.

## Migrating from Working Draft 21

1. Preserve WD21 documents, approvals and original digests. For a new distribution, set `decision.at` and `decision.index` on every active plan before issuing the book. This applies even to a first book, a zero award or a book without an opening. A standalone plan can remain undated. Rebuild links and approve the new digests in dependency order.
2. Recheck any WD21 reference report that says `linked` with `ancestry` equal to `unchecked`. Supply the actual parent plans after `--links`. If you want to compare a publication, supply the result path. A pin alone cannot request either check.
3. Retain the required review fields on verification usage errors. A batch of malformed arguments must leave later commands usable. The [report examples](vectors/verification.jsonl) include invalid arguments, a successful ancestry check, inconsistent ancestry and a handover comparison.

## Migrating from Working Draft 20

Keep the original WD20 plan, result and approval together. The version changes each plan digest. Rebuild linked documents in dependency order and obtain fresh approvals before issuing a new distribution. Do not replay an earlier draw under a different commitment.

1. Expect a `capacities` array in [replacement reports](INVENTORY.md#award-report), including on disagreement. Compare each pair of amounts with the supply authorization. Ordinary receipts retain their previous shape.
2. Use raw EVM addresses for [asset histories](OPERATIONS.md#asset-histories) even when the destination uses principals or external aliases. Supply the binding calendar for cross-network attribution. A malformed address fails before the network check.
3. Keep separate [scores](vectors/two-scores.plan.json) for different methods at one block. Readers still compare the hash and supplied time of that block.
4. Publish the event, conversion procedure and failure policy with the draw commitment. Include what happens if an outcome makes a later award impossible.
5. Use `python portable.py` for the [command interface](STANDARD.md#portable-command-interface). The reference reader accepts those requests through `python replay.py batch` too. Direct execution can report address priority in a split, partial round or match on standard error. These notices leave the result digest unchanged.

## Migrating from Working Draft 19

Keep the original WD19 artifacts. Rebuild linked documents in dependency order and obtain fresh approval for their digests. Preserve a prior draw under its original commitment.

1. Use `digest FILE` to reproduce a canonical digest and `commit-seeds PLAN` to prepare the [zero-seed projection](../EXAMPLES.md#check-a-draw-against-an-earlier-commitment). Publish the projection and digest before the event.
2. Require `continuity` equal to `unchecked` on a successful `verify-book`. Check a transition separately with `verify-replacement`.
3. Read the original journal receipt under `receipt` in [carry reports](INVENTORY.md#7-claiming-a-carried-award). Check `bookHash` and inspect `outstanding` for released, remaining and blocked quantities.
4. The reference reader writes priority notices, missing observations and seed failure reasons to standard error for direct execution. Verification reports carry local diagnostics separately from the compared results. A declared list preserves the issuer’s chosen priority.

## Migrating from Working Draft 18

Preserve the WD18 documents and approvals. Rebuild new plans, links and receipts in dependency order with `2.0-wd23`. New digests require fresh approval.

1. Read `blockedByRelease` on every award in a [handover report](INVENTORY.md). A partial release closes the original claim route. The unreleased balance still counts against inventory. Arrange fulfillment separately before promising delivery.
2. Review any `addressTies` or `addressOrder` notices before approving a plan. The reference reader reports the affected `take` steps. For `E_BINDING` during a shared data check, inspect `diagnostic.plans` for plan digests and input IDs. The reader tests smaller groups of declarations and confirms the conflict before listing them. A different tie rule can change the recipients. Notices stay outside the result.
3. Check how the plan handles an absent balance. The [three-source example](../EXAMPLES.md#combine-three-sources) limits the register to holders before testing the balance. Use this rule only when absence means no qualifying holding.

## Migrating from Working Draft 17

Keep each original plan, approval and reader. Rebuild linked documents in dependency order and obtain fresh approval for the new digests.

1. **Compare typed publications.** An unquoted number in place of a Boolean changes the report. Require `disagreement` even for `0` and `1` when comparing without a pin.
2. **Check the entire graph.** A linked plan can supply a block time that the original plan omitted. An earlier record of that undated plan now fails with `E_RECORD`.
3. **Check the decision second.** The last command below checks the commitment and the latest supplied event second against the decision. For an independent draw, commit to a dated plan and check the [event time](STANDARD.md#checking-a-seed-commitment) against external evidence.

```sh
python inventory.py --verify-replacement books/festival.book.json books/linked-release.book.json books/linked-release.replacement.json external/festival-1.journal.json
python inventory.py --carry books/linked-release.book.json vectors/festival.plan.json external/festival-1.journal.json
python replay.py --check-seeds vectors/dated-draw.plan.json aa5f505a7f50ab5fb87cef5a90c1e6170bf46aaadbadd3cf61afec952acb1cb5 4
```

## Migrating from Working Draft 16

Keep the original documents, reader and approvals. A WD17 plan has a different digest even if the allocation stays the same. Regenerate dependent documents in order. Obtain new approval before accepting a replacement.

1. **Retain claim history.** Keep each original journal through the opening second. Accept a fresh request against the current revision only within the original window. A partial release requires separate arrangements for the remainder. See [carried claims](INVENTORY.md#7-claiming-a-carried-award).
2. **Verify both heads.** Compare the published handover report with both books and the closing journals. An unreadable journal gives `unavailable`. An incorrect supplied head gives `E_CLOSING`.
3. **Commit before a draw.** Use the [zero-seed projection](STANDARD.md#checking-a-seed-commitment). A new version requires a new commitment.
4. **Check nesting.** A document with more than 128 open containers gives `E_JSON`. Earlier implementations differed on deep invalid documents.

## Migrating from Working Draft 15

Preserve approved WD15 documents and their reader. Regenerate inputs, plans, results, records, journals and books in dependency order. Obtain fresh approval for the new digests.

1. **Check times.** A missing block time makes no assertion. Every supplied time for the same block constrains all plans using it. An award with no decision triggers `undated`. Capture the decision before publication if a later book needs the award as evidence.
2. **Reconcile replacements.** Supply `supersedes` and `closing` together. Retain earlier awards in evidence order. Report cumulative releases. Preserve final journal heads across later corrections.
3. **Check both books together.** An individual receipt covers one balance. Compare the [handover report](books/linked-release.replacement.json) against the [replacement rules](INVENTORY.md#6-reconciling-a-replacement).

```sh
python inventory.py --replace books/festival.book.json books/linked-release.book.json external/festival-1.journal.json
```

## Migrating from Working Draft 14

Keep the original files and evidence. Regenerate WD15 documents in dependency order. Even a version-only change alters the plan hash.

1. **Check the time.** For an EVM block or native height, supply `blockTime` only when you can establish its Unix second. Keep it consistent across all copies. Check the decision and claim window against that time.
2. **Check units and links.** Review every ID in `uncheckedUnits`. Add `expectedUnit` where the original denomination matters. On a failed edge, `failedLink` identifies the citing plan, input, intended parent and reason.
3. **Rebuild opening commitments.** Each charged evidence plan needs its own decision. A later assertion cannot supply the missing time. Recover the original evidence and seek a new approval before changing a plan.
4. **Reconcile releases.** Keep obligations charged until the issuer authorizes a release. Record it in a [replacement book](INVENTORY.md#opening-releases) and check both the authorization and the arithmetic.

## Migrating from Working Draft 13

1. Keep the WD13 files, digests and approvals. Regenerate a new set of documents in dependency order, starting with the earliest plan. Changing a version changes its digest.
2. Decide which earlier quantities require a unit check. For each such record add `expectedUnit` using the complete unit of its original plan. The assertion performs no conversion. Verify the parent or check the inventory book.
3. Read `winnersOnly` on plan reports and `planWarnings` on completed link checks and matched books. Review the source of each roster before assigning loss credit. Check for a required `ancestry` value even when the supplied result matched.
4. Compare each phase, recipient and amount with the prior decision. Obtain fresh approval before relying on the new documents.

## Migrating from Working Draft 12

WD13 changes the verification reports and the version string. Preserve the original WD12 package and approvals. Recompute the parent plans first, then rebuild dependent results, books and journals. The version changes the digests even when every recipient earns the same amount. Obtain approval for the new documents.

- Display `ancestry` when a plan or claim report relies on earlier records. Verify the allocation separately with links before relying on the history of a claim.
- Surface `unmergedSubjects` when a past subject still appears under another current identity. Check the issuer’s intended treatment of prior winners.
- Read `planWarnings` on matched books. Each row identifies a plan by digest and lists its identity warnings. An empty array means no plan raised either warning.
- Keep the computed hashes when reporting a disagreement. Report consumers can use them to identify which calculation differed.

The [review record](PROCESS.md#wd13-review-decisions) explains the changes to the examples and the proof boundaries.

## Migrating from Working Draft 11

Keep the original bytes with the approvals for that version. Move the plan’s `historicalGroups` reference to each ordinary record that used it. Leave calendar records alone. Remove `entered` from the record itself. Preserve `result.decision.entered` exactly. A missing roster cannot support a loss award.

Check each asserted decision time against the original claim opening. Reconcile conflicting CSV rows with their sources. Rebuild results, dependent records, books and journals in order and obtain fresh approval. A version edit alone breaks the digest chain. Book review tools now have `chain` and `unit` on each `openingEvidence` row.

## Migrating from Working Draft 10

Preserve earlier approvals and rebuild dependencies from the original plans. If an ordinary WD10 record used current groups for historical credit, name the approved table in each ordinary record’s `historicalGroups`. Check the original event evidence first. Without a committed roster, only winners receive credit. Recheck calendar and token history overlaps in evidence plans. Put any pins before parent paths when using `--links`.

## Migrating from Working Draft 9

Check whether each population names actual entrants. When only the award time is known, omit `population` and preserve the decision time. Rebuild dependent records and their hashes. Recover the original signup or other entry evidence before using a loss or entry count. A plan that needs those counts fails without that evidence in the parent result.

Compare the input and output scale of each currency. For a raw EVM balance history name the network and asset where known. Keep derived scores separate. Update report consumers to read the [review fields](STANDARD.md#review-scope). The verification command rejects options it cannot apply.

## Migrating from Working Draft 8

For each book, identify the cutoff that separates opening commitments from active awards. Where an earlier award draws on listed inventory, supply the opening position and give each active plan a decision. Reconcile the opening list before accepting the book. An append cannot change the opening charges. A [reconciled replacement](INVENTORY.md#6-reconciling-a-replacement) preserves their lineage. To add an omitted historical charge, document the break in continuity and obtain separate approval for a new opening register.

A single verification command exits nonzero on failure. Check the `status` field for the reason. See the [verification options](STANDARD.md#verification-options) for the allowed pins. With the Python reader, run `replay.py --links PLAN` followed by any pins, then the parent paths. The equivalent form is `replay.py --verify PLAN [pins] --links PARENTS...`. A valid links-only check returns `linked`. A successful book comparison lists positive awards outside the inventory in `unlistedEvidence`.

## Preserving earlier decisions

Keep each original document with its versioned reader, approvals and signatures. Before seeking fresh approval for a translation, check the facts that determine who wins.

1. **Recover the entrant population.** The sale above commits to the roster after the balance threshold and before the rank cutoff. Check the balances and entry policy separately. If the population is unknown, report wins alone.
2. **Reconstruct the chronology.** Give each decision its actual second and index. A record without an index asserts zero. Compare claim times with snapshot seconds, history ends, record seconds and the plan decision time. The festival window opens at second 50 and closes at second 100.
3. **Preserve historical attribution.** For a later merger, use `successor` and update the current candidates. Check decision dates and raw balances across the whole graph.
4. **Rebuild the dependencies.** Recompute parent results before preparing dependent plans. Separate awards that depend on an active plan from opening commitments. Rebuild hashes from parents to children and obtain fresh approval before relying on the new documents.

[Documentation history](../CHANGELOG.md) · [Apache License 2.0](../LICENSE)

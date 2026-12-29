# Issuing and reconciling four festival tickets

For the reference tools, use Python 3.12 and run `python -m pip install jsonschema==4.25.1` in the active environment.

A festival offers two tickets each to the two members with the most visits. Suppose a member later disputes the count. Before the organizer can offer anyone a replacement, the registrar has to account for every ticket under the original decision.

The [plan](vectors/festival.plan.json) identifies members by alias. The [result](vectors/festival.result.json) records the awards. The [inventory book](books/festival.book.json) accounts for supply. In the [claim journal](external/festival-2.journal.json), both winners direct their tickets to the same wallet. The registrar keeps evidence of identity, appeals and release authority separately. All participants are fictional and times use seconds on a synthetic clock.

**Janus 2.0 · Working Draft 42** · Issuer walkthrough

[Check attendance](#what-a-recipient-can-check) · [Review disclosure](#what-applicants-disclose)

[Resolve a disputed claim](#two-claims-and-a-correction) · [Reconcile the waiting list](#why-the-waiting-list-uses-a-declaration)

[Preserve evidence](#evidence-to-preserve)

Run the commands from `janus-2.0/`. If you ran the [worked examples](../EXAMPLES.md) in `vectors/`, run `cd ..` first.

## What a recipient can check

At second 42 the [membership export](external/members.json) lists aliases 2, 3 and 1 in enrollment order. The [attendance file](external/attendance.csv) records 10 visits for 2, 30 for 1 and 20 for 3. The university aggregated repeat scans before creating this file. Its check-in policy counted only the first entry per day, joined replacement badges under one account and excluded scans after the cutoff. In a real publication the issuer must substantiate this policy and its execution.

| Alias suffix | Recorded visits | Rank | Tickets |
|---|---:|---:|---:|
| 1 | 30 | 1 | 2 |
| 3 | 20 | 2 | 2 |
| 2 | 10 | 3 | 0 |

Before ranking, each applicant privately receives the event and frozen revision, their alias, effective representative, cutoff, membership and attendance totals. The registrar fixes any omitted or misassigned scans before approval, records the correction and repeats the calculation. An applicant whose school login has closed uses a separate recovery process. The registrar holds a disputed link pending review. A replacement login by itself cannot take over an award.

A zero needs evidence. [Known zero](vectors/known-zero.plan.json) keeps a row. [Unknown attendance](vectors/unknown-attendance.plan.json) leaves a member without a score and the ranking fails with `E_MISSING`. A visitor-only ranking can explicitly intersect the lists first. An issuer must announce that narrower rule in advance.

## What applicants disclose

The public plan for [four audiences](vectors/four-communities.plan.json) is deliberately synthetic. It illustrates why random aliases alone cannot prevent readers from linking identities in a full export. The owner of wallet ending 001f maps to alias 001f. The SSO list includes that alias. Anyone reading both tables can connect that wallet to membership even if the registrar withholds the original SSO file. The test finds 20 such links. Applying a new one-to-one label to every alias on both sides preserves all 20.

Review the combined disclosure before deciding who can inspect the files.

- **Read the files together.** Compare owner rows, mappings, order, scores, prior decisions, winners, losers, route destinations and claim times. Check every book and receipt that repeats those data.
- **Protect the lookup.** Restrict access to login identifiers, recovery records and the participant lookup. Bind its version to the approval and give participants a way to challenge it. A switched lookup can leave every public byte unchanged.
- **Define the review audience.** If a link is sensitive, restrict the full replay to approved reviewers. A public invitation list lets readers see who appears on it. Reconstructing eligibility and ranking requires the underlying records. Confirming delivery requires separate evidence.

## Two claims and a correction

The registrar accepts the first revision at 49. Claims open at 50 and close at 100. The last valid second is 99. The decision clock governs. An application received at 99 and decided at 100 is late under these terms. Exercise at the door has its own deadline. If review is delayed, the organizer records the appeal separately.

Alias 1 routes two tickets at 51. Alias 3 can route its pair to the same [destination](external/festival-2.receipt.json). The door system tracks event, accepted revision, phase and original subject. A wallet alone cannot distinguish the two awards. Routing does not establish that anyone entered the venue. Failed delivery leaves an obligation outstanding.

### If the ranking changes

Consider an alternative sequence of events. Alias 2 appeals after finding a badge mismatch. The registrar pauses intake at 60 and reviews an attempted route from alias 3. Assume a documented review authorizes release of the affected **unrouted** pair only. The remaining ranking puts 2 first on the waiting list. The original result stays available.

| Decision accepted first | Account for the old four | Successor |
|---|---|---|
| 3's claim | Four routed, including the disputed pair | Hold the appeal. Zero available. |
| Closure with release authority | Two carried for 1, two explicitly released | Reject the stale route. Reserve two for 2. |
| Closure without release authority | Two carried, two still disputed | Zero available. Expiry alone changes nothing. |

The issuer records each disposition against the closing book and journal hashes. Confirm the authority and scope of release before making that decision. A working system checks current revision, book, award and journal head in one transaction. The [executable model](tests/closeout.py) enumerates all six orders of two competing requests and closure, with and without release authority. Run `python tests/closeout.py --json` to inspect all twelve histories. This models serialized decisions in memory. It does not implement a concurrent service.

### Opening a replacement window

Check the [predecessor](books/festival.book.json) and successor together. The [closing journal](external/festival-1.journal.json) in this branch records only the first route. The [two-route journal](external/festival-2.journal.json) belongs to a different history. Releasing a pair that already has a route gives `routedConflict` when that journal is the named head.

```sh
python inventory.py --replace books/festival.book.json books/linked-release.book.json external/festival-1.journal.json
```

Require `reconciled` and verify each row of the [report](books/linked-release.replacement.json). Confirm that the issuer accepted this closing head before approving the replacement. A verifier cannot infer finality from a hash alone.

Read `capacities` in the [handover report](books/linked-release.replacement.json). The ticket supply remains four before and after the correction. Increasing it to six would require evidence and authorization for the two extra tickets, even if the reader reconciled every outstanding award.

If closure takes precedence and the registrar has authority to release the pair, the [successor book](books/linked-release.book.json) carries two binding obligations at opening and allocates the remaining two to alias 2. The new window opens at second 101. Its last valid second is 199.

**Cancellation without a new winner.** The [replacement rules](INVENTORY.md#5-accepting-a-new-plan) still require a book with at least one dated active plan. In the successor above, change the `pair` step’s `remove` list to `["earlier","students"]`. The plan now awards zero tickets. Two remain committed and the other two become available. The issuer still needs the release and closing journal. An empty `plans` array fails with `E_SCHEMA`. The [closeout test](tests/closeout.py) checks both cases.

In the issuer’s separate acceptance record, keep the prior approval, the dispute decision, the disposition of each old award, evidence of released quantities and the closing journal. At final close reconcile each of the four ticket units as exercised, still binding or explicitly released. Archive failed attempts and the consent for any authorized reassignment. Never credit a ticket solely because the payment or admission system has no record of it.

### Check the book before routing

A successful `verify-book` report says `continuity` is `unchecked`. Compare the handover with `verify-replacement`. For an earlier award, run `carry` against the accepted book and confirm its `bookHash`. Read `outstanding` alongside the original receipt. A positive balance alone cannot establish a current right to claim.

### What a partial release leaves behind

Suppose an award covers three tickets. The issuer releases one. The other two still count against supply, but the original journal no longer accepts a claim on that award. For a claimable award the [replacement report](INVENTORY.md) shows `carried` and `blockedByRelease` both equal to `"2"`. Record how the issuer intends to fulfill those two tickets. A reconciled report alone cannot show delivery.

## A winner returns after a correction

Suppose a winner keeps both tickets at second 60 and requests delivery at 70. The original deadline is 100. Authenticate a new request against the current revision. Verify the [opening prefix](INVENTORY.md#7-claiming-a-carried-award), extend the latest accepted journal and commit against the current book and journal together. A request still pending at 100 fails. A new sale window cannot reopen this award.

If the issuer releases one ticket, the original claim for two can no longer route. Agree on fulfillment of the remaining ticket before approving the release. To offer a new one-ticket claim, release both original tickets and reissue one under fresh authorization in the same correction.

**Rechecking the handover.** Archive the closing journal with each approval. A later claim can leave `carry` valid while `replace` on the same successor returns `E_CLOSING` with the longer journal. To check the earlier transition, supply the archived journal or reconstruct the exact [closing prefix](INVENTORY.md#7-claiming-a-carried-award) and verify its digest against the successor. Use the current journal to check what remains claimable.

## Why the waiting list uses a declaration

The [replacement with a release](books/linked-release.book.json) preserves the original ranking and the link. Its opening cutoff is second 60. The release names the earlier plan, phase and alias 3 and records the two units and a digest of the authorization. The [receipt](books/linked-release.receipt.json) leaves zero tickets available after the replacement at second 61.

An issuer without a verifiable parent can instead use a separate declaration of excluded winners. The [linked calculation](vectors/waitlist-linked.plan.json) can identify the next student. Its parent awarded four tickets. Without a recorded release those four tickets still count against the opening commitment.

| Proposal | Replay |
|---|---|
| [Retain the link but omit its parent](books/waitlist-unlinked.book.json) | `E_LINK` |
| [Attach four original tickets against two committed](books/waitlist-gross.book.json) | `E_COMMITTED` |
| [Commit four and award two more](books/waitlist-full.book.json) | `E_INVENTORY` |
| [Attach the original award and its authorized release](books/linked-release.book.json) | 4 original − 2 released = 2 committed. Two new tickets fit. |
| [Document exclusions independently](books/waitlist-approved.book.json) | 2 committed + 2 new = 4 |

The independent declaration excludes the two recipients selected at second 45. Its opening records the close at 60. The issuer makes the new decision at 61. Check the earlier result digest, exclusion list and release evidence separately. This standalone book can establish its own balance but cannot establish the authority for the release.

In the final case, the registrar must support the exclusions outside the book. A reader can check the new arithmetic. The book cannot certify release authority or the earlier ranking. Keep those limits visible.

## What a principal change means

A passkey recovery alone leaves the same principal eligible. The [new membership example](books/later-membership.book.json) uses a distinct view. A conflicting mapping at the [same view](books/same-view-membership.book.json) fails. If Q merges into P after an award, keep Q as the historical winner. Hold any new exercise while succession is disputed. Verify any successor's authority under the effective policy and the approved terms. Never rewrite the parent.

The [static grouping example](vectors/successor-group.plan.json) uses a record’s `historicalGroups` when attributing the earlier decision. For a later merger use [the same mapping under `successor`](vectors/later-merger.plan.json). The original two principals keep their historical wins. The new selection combines them only after checking that history. Both examples award one numbered NFT to the principal ending in `22`, so the final award alone cannot identify which policy the issuer used.

## Before promising a repeat-entry benefit

Publish the sequence that counts as entry, the original evidence, event second and index, and the treatment of ties, withdrawals and late signups. Freeze that choice before selection. Keep the parent and its result with the approval. Later, verify the complete ancestry and inspect the entry report. Check roster evidence separately, especially for a register supplied by a third party.

A signature or login change alone does not merge subjects. Explain and document the authority for any successor mapping and use the same current subjects for the candidate list. The [two-round sale](../EXAMPLES.md#who-gets-a-second-chance) shows how a different choice of roster can remove every losing applicant from consideration.

## Other promises to state up front

- A visitor set selects in alias order. With a 51st available visitor, [first in the file](vectors/extra-first.plan.json) and [last in the file](vectors/extra-last.plan.json) produce the same assignments. Choose a list for arrival priority or a draw for random priority.
- [B wins the first draw](vectors/first-drawn.plan.json). A sorts first in the [later record](vectors/first-recorded.plan.json). To award serial 1 by draw order preserve evidence of the ordered selection.
- [Two allowance rows](books/two-domains.book.json) can each award one admission even if a venue has only one physical seat. The issuer must reconcile the pool. A [single stock key](books/shared-stock.book.json) detects the shortfall.

## An appeal arrives before closing

Run `python tests/closeout.py --appeal` for a fictional appeal record. Alias 3 asks at second 99. The decision arrives at 100, exactly when the window closes. The journal rejects the claim. The issuer keeps both disputed tickets reserved and preserves the last accepted journal. A later appeal outcome requires separate evidence. The partial-release exercise also checks a replacement that needs two tickets. Releasing one unit leaves three committed and the replacement fails. Never backdate the decision.

Before confirming an alias privately, record the event, namespace, alias revision, approval of terms, source cutoff, representative, appeal deadline and verification method. At close, bind the accepted plan, result, inventory and journal digests to a per-award quantity reconciliation. Record who authorized each release and why. Keep identifying evidence in the reviewer's restricted file. These examples illustrate issuer records outside the wire format.

## Current balances and earlier wins

Two wallets hold 60 and 40 units. The minimum is 100. In the [combined plan](vectors/merge-now.plan.json), wallet 2 qualifies with 100 units. The earlier roster still contains both wallets. The [book](books/merge-awards.book.json) credits a single loss after the merger.

| Issuer decision | Field | When it applies |
| --- | --- | --- |
| Who receives each source balance on the destination network? | `mapping` | Before combining current balances |
| Which current balances count together? | `groups` | After mapping |
| Who held credit in an ordinary record? | Record field `historicalGroups` | Before any merger. Omit it to keep the recorded recipient. |
| Who controlled the wallet at the earlier event? | `bindings` | At the recorded second and index |
| Who inherits credit for earlier wins and entries? | `successor` | Once, after comparing the original entrants and their historical attribution |

When the same merger applies to balances and past awards, name the table in both `groups` and `successor`. Check that current candidates use the intended representatives. Excluding past winners alone does not establish that anyone else entered.

## Evidence to preserve

For each source, record its plan digest, input ID, cutoff, method and evidence digest. Include the underlying wallet mapping, group membership, merger approval and raw history where applicable. Keep sensitive material under access control.

Resolve shared decision positions before approval. Two rounds with the same second and index cannot share a participation step. Changing the position later requires a new result and approval. Before comparing a block with a decision, retrieve the time of the exact block or state. List any observations that remain out of sequence or undated.

Use `check-csv` to compare a file with the named input. Its output identifies the plan and input. It cannot show who qualified or who was missing. An independent reviewer can attach a [review detail](STANDARD.md#review-scope) and use `replay.valid_source_reviews(report)` to check the correspondence.

For each inventory extension or journal append, retain both document digests and the acceptance record. Review any positive `unattributed` amount in the opening report. Verify the reservation even when the book has no opening time.

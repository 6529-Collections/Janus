# Janus 2.0 worked examples

An artist promises a second chance to everyone who entered a sale and lost. Two plans can produce the same winners in the sale and different winners in the next round. The difference lies in who counted as an entrant.

**Working Draft 42** · `2.0-wd23`

These examples use the core interface. For ranked school choices, grant portfolios, proportional shares and conditional offers, see the [policy examples](janus-2.0/policy-examples/README.md).

[University admissions, research grants and city services](APPLICATIONS.md#three-decisions-you-can-replay) · [GPU hours](APPLICATIONS.md#who-gets-the-computing-time)

[Replay both rounds](#who-gets-a-second-chance) · [Split a budget](#split-ten-units-among-three-finalists)

[Fill quotas](#seat-four-overlapping-communities) · [Combine wallets](#combine-two-wallets-under-one-principal)

[Check claims](#route-two-ticket-claims-to-one-wallet) · [Reconcile supply](#reconcile-two-plans-against-one-supply)

Run these examples offline with Python 3.12. For the reference tools, including `compare_draw.py`, use Python 3.12 and run `python -m pip install jsonschema==4.25.1`. The [standalone reader](janus-2.0/independent/README.md) uses only the standard library. All balances, accounts and events are fictional.

Start at the repository root. Run this command once and stay in that directory for every example.

```sh
cd janus-2.0/vectors
```

## Who gets a second chance?

An artist offers two paid mint spots. The two largest holders with at least 100 tokens each win one. In the next round, the artist invites everyone who qualified but lost.

| Wallet | Balance | Sale | Next round |
| :--- | ---: | :--- | :--- |
| `0x11…` | 250 | First place | Already won |
| `0x22…` | 100 | Won the tie | Already won |
| **`0x33…`** | **100** | **Lost the tie** | **One spot** |
| `0x44…` | 99.999999 | Below minimum | Ineligible |

### 1. Reproduce the sale

```sh
python ../independent/reader.py plan holder-roster.plan.json
```

The [sale plan](janus-2.0/vectors/holder-roster.plan.json) lists `0x33…` before `0x22…`. The lower address wins the tie. The token has six decimal places, so `0x44…` misses the threshold by one atomic unit.

The sale records the `eligible` sequence as its `decision.population`. At that point the plan has applied the threshold and has yet to limit the award to two places. In the [sale result](janus-2.0/vectors/holder-roster.result.json), compare these two fields.

| Field | Addresses | Meaning |
| --- | --- | --- |
| `decision.entered` | `11`, `22`, `33` | Passed the balance filter |
| `allocations` | `11`, `22` | Won mint spots |

### 2. Calculate the follow-up

```sh
python ../independent/reader.py plan consolation.plan.json
```

The [second plan](janus-2.0/vectors/consolation.plan.json) records its decision at second 6, after the sale at second 5. It calls the first result `past`. It counts a loss only for a candidate who entered and received no award.

```json
{
  "id": "losses",
  "op": "participation",
  "metric": "losses",
  "records": ["past"],
  "from": "candidates"
}
```

The next step grants one spot per loss. The [published result](janus-2.0/vectors/consolation.result.json) contains exactly one allocation.

```json
{
  "phase": "next",
  "recipient": "0x3333333333333333333333333333333333333333",
  "amount": "1"
}
```

The grant has a cap of five. The single award leaves four unused units in `grants`. Those units confer no entitlement on the other candidates.

Across several events, [a win resets the loss count](janus-2.0/OPERATIONS.md#3-time-and-prior-participation). Skipping a round leaves it unchanged.

### 3. Verify the original roster

Use `--links` to check the follow-up against the first sale. In PowerShell, join the lines of each command and remove the trailing backslashes.

```sh
python ../independent/reader.py verify \
  consolation.plan.json consolation.result.json \
  --plan-hash dc74cc3839fee066b5f6e878fb98a2f3f1de4653682f3630286771397600b4da \
  --links holder-roster.plan.json
```

The `--plan-hash` value pins the follow-up plan to this example. For a real sale, obtain the digest from an independent record of the approved plan.

Expect `status` to be `matched` and `ancestry` to be `verified`. The verifier reproduced both rounds.

### 4. Find an extra entrant

The [disputed plan](janus-2.0/vectors/extra-entrant.plan.json) adds `0x44…` to the earlier roster. Its [result](janus-2.0/vectors/extra-entrant.result.json) awards two spots. Check the published result on its own first.

```sh
python ../independent/reader.py verify \
  extra-entrant.plan.json extra-entrant.result.json
```

Now supply the original sale.

```sh
python ../independent/reader.py verify \
  extra-entrant.plan.json extra-entrant.result.json \
  --links holder-roster.plan.json
```

| Evidence supplied | `status` | `ancestry` |
| --- | --- | --- |
| Disputed plan and result | `matched` | `unchecked` |
| Same files plus the original sale | `disagreement` | `incomplete` |

**The last command exits with an error by design.** The arithmetic agrees with the altered roster. Replaying the original sale exposes the extra name.

### 5. Inspect a roster that contains only winners

```sh
python ../independent/reader.py verify \
  winners-consolation.plan.json winners-consolation.result.json \
  --links winners-roster.plan.json
```

The [alternative sale](janus-2.0/vectors/winners-roster.plan.json) takes the winners as its entry list. This time the original plan confirms that list. The [follow-up](janus-2.0/vectors/winners-consolation.result.json) awards no spots.

Look for `winnersOnly` in `planWarnings`. The verifier identifies the plan whose roster equals its winners. Every entrant can legitimately win, so this warning calls for a review of the issuer’s entry rule. Here the artist promised to include everyone who met the threshold. Recording the roster after the grant leaves `0x33…` out.

### 6. Check the unit of an earlier award

The [sale](janus-2.0/vectors/holder-roster.plan.json) awards spots for a paid mint. A follow-up can require that exact unit in `past.expectedUnit`. The following plans differ only in which mint they name.

```sh
python ../independent/reader.py verify \
  expected-unit.plan.json expected-unit.result.json \
  --links holder-roster.plan.json
```

```sh
python ../independent/reader.py verify \
  wrong-unit.plan.json wrong-unit.result.json \
  --links holder-roster.plan.json
```

| Expected unit | Published result | Status with the sale supplied | Ancestry |
| --- | --- | --- | --- |
| [`spot`, `paid-mint`](janus-2.0/vectors/expected-unit.plan.json) | `matched` | `matched` | `verified` |
| [`spot`, `guest-mint`](janus-2.0/vectors/wrong-unit.plan.json) | `matched` | `disagreement` | `incomplete` |

The second command exits with an error. Inspect `failedLink`. The field `id` identifies the record `past`, `reason` is `unit` and the two digests identify the child and its parent. Both plans award the same consolation spot. Only the first correctly identifies the original award. To diagnose the disagreement, compare the record’s `expectedUnit` with the original plan’s `unit`. Omitting the expectation lets a link pass without checking which unit the follow-up intended.

## Split ten units among three finalists

```sh
python ../independent/reader.py plan equal-split.plan.json
```

The [plan](janus-2.0/vectors/equal-split.plan.json) assigns equal weights. Each finalist gets three atomic units of an ERC-20 token. The three remainders tie. Under the [split rule](janus-2.0/STANDARD.md#65-grant-and-split), the lowest address gets the remaining unit. The [final amounts](janus-2.0/vectors/equal-split.result.json) are **4, 3 and 3**.

## Seat four overlapping communities

```sh
python ../independent/reader.py plan four-communities.plan.json
```

The [seating plan](janus-2.0/vectors/four-communities.plan.json) reserves 50 places each for NFT owners, members, visitors and a newsletter draw. A recipient eligible through several groups can occupy only one seat. The [matching algorithm](janus-2.0/OPERATIONS.md#42-overlapping-communities) can move an earlier occupant to fill another seat. Inspect `matches` in the [result](janus-2.0/vectors/four-communities.result.json) to see which group supplied each seat. All **200 places** go to distinct recipients.

## Combine two wallets under one principal

```sh
python ../independent/reader.py plan 6529-rollup.plan.json
```

Two wallets hold 600 and 400 coins. In the [6529chain plan](janus-2.0/vectors/6529-rollup.plan.json), the same principal controls both. Their combined balance meets the 1,000-coin threshold. The principal also meets the minimum Network Identity Check (NIC) score of five and earns [one spot](janus-2.0/vectors/6529-rollup.result.json).

The other principal has one wallet with 999.99 coins. Putting the [same minimum on each wallet](janus-2.0/vectors/6529-wallet-first.plan.json) excludes all three wallets before any balances can combine.

A [second native plan](janus-2.0/vectors/6529-all.plan.json) adds NFT holdings and several measures of standing. Check the [ranking result](janus-2.0/vectors/6529-all.result.json) after applying the reputation and level filters.

## Route two ticket claims to one wallet

```sh
python ../independent/reader.py claims \
  festival.plan.json ../external/festival-2.journal.json
```

The [festival plan](janus-2.0/vectors/festival.plan.json) ranks students by [attendance](janus-2.0/external/attendance.csv). Two students earn two tickets each. Both later choose the same destination wallet. The [receipt](janus-2.0/external/festival-2.receipt.json) records **two routes and four tickets**, with none left unclaimed.

## Reconcile two plans against one supply

```sh
python ../independent/reader.py book ../books/full.book.json
```

The [inventory book](janus-2.0/books/full.book.json) starts with 100 units. Both decisions fall in second 1. Their indices, 0 and 1, record the order. Without either position the book fails with `E_COMMITTED`. Earlier commitments account for 10. The plans award 60 and 30. In the [receipt](janus-2.0/books/full.receipt.json), `entries` gives each plan’s debit and `balances` reconciles the supply. The closing balance is **100 − 10 − 60 − 30 = 0**.

The [book that awards one extra unit](janus-2.0/books/over-by-one.book.json) fails with `E_INVENTORY`. The issuer must check the entire proposed book before accepting another allocation.

### When the issuer releases two tickets

Consider the [alternative festival history](janus-2.0/ISSUER.md#if-the-ranking-changes) in which the registrar closes intake before the second claim. The registrar authorizes release of two tickets and carries the other two into the replacement book.

```sh
python ../independent/reader.py verify-book ../books/linked-release.book.json ../books/linked-release.receipt.json
```

The [replacement](janus-2.0/books/linked-release.book.json) retains the original plan and its four awards. The report attributes two outstanding tickets to the opening commitment. The new plan awards the two released tickets to the next applicant. Check the transition against the closing journal.

```sh
python ../independent/reader.py replace ../books/festival.book.json ../books/linked-release.book.json ../external/festival-1.journal.json
```

The [handover report](janus-2.0/books/linked-release.replacement.json) gives `reconciled`. Alias 1 routed both tickets. The registrar carried them forward. Alias 3 had no route when intake closed. The registrar released both of those tickets. Substituting the journal with two routes changes the closing digest and fails with `E_CLOSING`. A verifier still needs independent evidence of the final journal head and release authority.

Compare the published report with the calculation. The report covers two books and the original journal. It leaves authorization and fulfillment unchecked.

```sh
python ../independent/reader.py verify-replacement ../books/festival.book.json ../books/linked-release.book.json ../books/linked-release.replacement.json ../external/festival-1.journal.json
```

The old journal still accounts for the first pair of tickets. Check that the replacement preserves that history.

```sh
python ../independent/reader.py carry ../books/linked-release.book.json festival.plan.json ../external/festival-1.journal.json
```

The carry report identifies the checked book by `bookHash`. The original `receipt.unclaimed` lists two unrouted tickets. The corresponding `outstanding` row shows two released and zero remaining. The issuer cannot route those tickets under the original award.

## Check a draw against an earlier commitment

The [dated draw](janus-2.0/vectors/dated-draw.plan.json) chooses two of three eligible holders. The decision is at second 5. Before the event, prepare the commitment and publish the complete `projection` object, its `commitment` and the seed derivation rule.

```sh
python ../independent/reader.py commit-seeds dated-draw.projection.json
```

The projection replaces the seed of `invited` with 64 zero digits. Its digest stays fixed when only the seed changes. The example assumes that the outcome became available at second 4. Check the final plan against the previously published commitment.

```sh
python ../independent/reader.py check-seeds dated-draw.plan.json aa5f505a7f50ab5fb87cef5a90c1e6170bf46aaadbadd3cf61afec952acb1cb5 4
```

The receipt identifies the seeded step and returns `eventAt` equal to `"4"`. An outcome at second 6 gives `E_SEED`. If the frozen record establishes that the only outcome came at second 6, cancel the attempt. The example policy forbids a replacement. An event later in second 5 than the decision still binds the issuer. A verifier withholds endorsement in that case. This synthetic example supplies the time and seed. A real verifier checks the [event evidence](janus-2.0/STANDARD.md#checking-a-seed-commitment) independently.

### Draw announcement template

Publish one approved notice before the event. Replace each value below with the corresponding value for your draw. The example uses a synthetic event and a simulated clock. A real notice needs a source that observers can authenticate independently.

| Field | Example announcement |
| --- | --- |
| Standard | Janus 2.0 WD42, document format `2.0-wd23`. |
| Issuer and distribution | Example issuer, `dated-draw`. This is the sole authorized attempt. |
| Decision | We award two paid mint spots at second 5, index 0, under the [published plan with a zero seed](janus-2.0/vectors/dated-draw.projection.json). |
| Projection digest | `aa5f505a7f50ab5fb87cef5a90c1e6170bf46aaadbadd3cf61afec952acb1cb5` |
| Seed fields | `invited.seed` determines the recipients of `places`. It comes from the future event. There are no fixed seeds. |
| Effect | `places` selects recipients in phase `early`. No fixed upstream selection, guaranteed award or offsetting step applies. |
| Record | The public simulation log timestamps each entry by second and sequence number. An independent observer archives the ordered entries and the signed count for each second. A missing entry or count leaves a gap. |
| Finality | The first authenticated seal carrying exactly 32 bytes for round 17 fixes the value at its log position. Ignore every later seal, including conflicts. |
| Evidence cutoff | Freeze the log through second 6. Require continuous evidence through the first qualifying seal in that record or, for absence, through second 6. |
| Publication deadline | Publish the result, execution error, cancellation or unresolved closure in the public log by the end of second 7. For endorsement the outcome must precede or coincide with the decision at second 5, index 0. |
| Event | We use round 17 of the example beacon. Round 17 follows the block 100 snapshot and publication of this notice, all in second 4. The simulated event log orders those actions in that sequence. |
| Conversion | Read the 32 bytes of the round’s output in published order. Encode each byte as two lowercase hexadecimal digits, preserving leading zeros. Use those 64 characters without a prefix as `invited.seed`. Change no other field. |
| Verification | Publish the event record and observed times. For a successful draw include the final plan, seed check and allocation. Verify the round independently and compare the projection digest with this notice. |
| Failure policy | Use the first qualifying seal through second 5. Cancel if the first qualifying seal arrives in second 6 or the complete record shows none. Otherwise apply the uncertainty rule. No redraw. |
| Uncertainty | Use a valid output of uncertain timing without claiming independence. If the frozen log cannot establish the output or failure, close without an award. No retry. |
| Execution | Publish the result or reproducible error with the evidence. Either ends the draw, even if publication is late. |
| Supply | Hold both spots until independent verification of the published disposition. Charge the awards and free any unused spots together. Correct any processing error publicly and honor the original awards from a separate reserve if needed. |

If no qualifying seal appears through second 5 and the log for second 6 is missing, close as unresolved. The gap prevents the verifier from distinguishing a late seal from a missing one.

For a mixed plan, add a row per fixed seed with its step ID, field, exact value and provenance. The [commitment receipt](janus-2.0/vectors/dated-draw.commitment.json) includes the projection as one field. Run `digest` on the projection alone. The digest cannot establish the value of a fixed seed.

The claim covers the choice of recipients in `places`. Under the simulated conversion a repeated `22` byte selects holders `11` and `22`. A repeated `33` byte selects `11` and `33`. Each shorthand denotes the repeated byte of a full address. The [seed cases](janus-2.0/tests/wd33.py) also add an unused draw. Changing only that draw never affects the award.

The issuer reserves two spots until the draw resolves. The example grants one spot each to two winners with a cap of two. Check the largest possible total, each recipient’s available room, the roster and any required delivery routes before publication. If one holder requests five units and another requests one under a cap of three, retrying after a failure can leave only the smaller holder able to win.

In the rehearsal, round 17 produced 32 copies of byte `0x22`. The conversion gives the [final seed](janus-2.0/vectors/dated-draw.plan.json). Check every outcome against the input cutoff and publication, including earlier outcomes if the plan uses several events. A successful timed command compares the supplied event second with the decision second. The matching projection confirms that the committed fields stayed fixed. The event record must establish the source, sequence and time. A single latest time can hide an earlier event. Compare each event with the input cutoff, notice and decision separately.

If you issue a draw with either Python reader, inspect standard error. In this example `eventSharesInputSecond` calls attention to the order within second 4. If the block time is absent, `untimedInputs` identifies the missing time. `zeroSeed` names any all-zero final seed. Compare it with the source even though zero is a valid value.

### Auditing a cancellation

If the frozen record establishes a late, missing or malformed final output, there is no final plan to replay. Run `digest` on the published projection and compare the digest with the notice. Preserve the original event evidence, any raw output and the evidence of invalidity. Record why the policy required cancellation. Do not invent a seed.

For a different notice that permits replacement, compare the two projections using the [unchanged allocation rules](janus-2.0/STANDARD.md#event-time-and-delay). Raising `eligible.min` from `100000000` to `100000001` excludes the two addresses made of repeated `22` and `33` bytes. Only the address made of repeated `11` bytes remains eligible for the two places. The [replacement test](janus-2.0/tests/wd30.py) detects that change even though both plans have valid commitments.

From `janus-2.0/vectors/` run `python ../compare_draw.py ORIGINAL_PROJECTION NEW_PROJECTION` with the two published zero-seed plans. The [local tool](janus-2.0/compare_draw.py) requires the decision second to advance by at least three seconds. If the plans include claims, each window must open at least three seconds after its decision. Both boundaries must shift by exactly the change in decision seconds. The decision index can change. The tool reports both decision positions and both projection digests in original and replacement order. It checks all remaining fields for equality.

These are minimum intervals. Verify the actual cutoff and schedule against the notices. Wait until the previous cutoff second ends, verify the published cancellation and obtain fresh approval before issuing a new notice. Check the fallback notice deadline, publication order, distribution identity and fixed seeds separately. A successful first attempt needs no fallback notice.

**Example schedule.** Suppose the decision is at second 5, the evidence cutoff at 6 and publication due by the end of 7. The original terms permit one fallback for late or malformed outputs, including both causes together. Any missing output prevents a fallback. The fallback notice deadline is 8, decision 10, evidence cutoff 11 and publication deadline 12. The replacement event cannot occur before second 9.

This alternative notice makes the first authenticated seal final regardless of length. For round 17, a 31-byte first seal at second 6 is both malformed and late. A later 32-byte seal cannot replace it. With a complete log and no seal through second 6, the output is missing even if a seal appears at second 7. An incomplete log that prevents identifying the first seal gives unresolved closure.

The original notice names the issuer, an independent reviewer and an approver. All three use the same ordered public log. The issuer publishes the cancellation. The reviewer records verification against the first frozen record. The approver signs the scheduled replacement projection. The issuer then posts that approval with the notice. Each entry identifies the distribution, attempt and preceding entry. The replacement uses round 18 with the same conversion, terms and finality rule. The shifted decision keeps index 0. No further attempt is available.

- If the original draw succeeds, ignore the fallback schedule.
- If the original plan fails in execution or any event remains unresolved, stop. If it cancels for eligible causes, hold the reserve through second 11. Inspect the [frozen record](janus-2.0/STANDARD.md#fallback-after-cancellation) after that second.
- A cancellation first published at second 8 is terminal. A timely publication at 7 needs independent verification, fresh approval and a conforming notice in that order by the end of 8. Use the first such notice. If the record proves timely cancellation and no conforming notice by 8, publish expiry by the end of 12. If a gap prevents proof of timely cancellation or identification of the first notice, publish unresolved closure instead. Neither case permits a retry. Verify the disposition before freeing supply.

### Auditing an execution error

If the final plan fails, `check-seeds` returns the execution error first. A grant that exceeds its cap gives `E_CAP` even with a wrong commitment or a late event. To reproduce the failure after a timely event, use the [portable commands](janus-2.0/STANDARD.md#portable-command-interface) in this order.

1. Run `commit-seeds FINAL_PLAN`. Compare both the projection and its digest with the original notice.
2. Authenticate the event record. Check publication order, finality, availability time and the conversion of every seed. A matching digest leaves all seed values open.
3. Run `plan FINAL_PLAN` to reproduce the failure. Publish both command outputs, the event evidence and the decision under the announced policy. The error ends the draw. Never substitute a different event for the approved one.

## Combine three sources

The [plan](janus-2.0/vectors/three-sources.plan.json) starts with a [synthetic bank register](janus-2.0/external/synthetic-register.txt). It maps account aliases and Ethereum wallets to 6529chain principals. A registered principal needs at least 100 tokens and a reputation score of at least 5. The token uses six decimal places. The plan first intersects the register with the positive balance list. A registered principal absent from that list earns no spot. A missing reputation score for a principal who passed the balance test stops execution.

| Principal | Registered | ERC-20 balance | Reputation | Result |
| --- | --- | ---: | ---: | --- |
| `11…` | Yes | 250 | 5 | One early spot |
| `22…` | No | 100 | 7 | Outside the register |
| `33…` | Yes | 100 | 4 | Below the reputation threshold |
| `44…` | Yes | 99.999999 | 9 | One base unit short |

```sh
python ../independent/reader.py plan three-sources.plan.json
```

Compare the [result](janus-2.0/vectors/three-sources.result.json) with the table. Change the first principal’s reputation to zero and nobody qualifies. Delete that score instead and the plan fails with `E_MISSING`. A verifier needs separate evidence for the register and for each link between an account and a principal.

For a real distribution, use the [publication checklist](janus-2.0/STANDARD.md#9-publishing-an-allocation) and [issuer walkthrough](janus-2.0/ISSUER.md). Keep personal details out of public plans.

[Back to Janus](README.md)

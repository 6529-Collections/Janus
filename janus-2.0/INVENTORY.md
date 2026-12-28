# Shared inventory

Two plans can each stay within budget and together award more than the issuer has. An inventory book reconciles those plans against one declared supply. It deducts opening commitments and the actual awards of every active plan. Its receipt shows what remains for each asset or right.

A verifier can [replay a book](README.md#shared-supply) offline. The issuer still has to establish the supply and serialize competing requests against the latest accepted book. Replay never locks funds or moves an asset.

**Janus 2.0 · Working Draft 42** · Normative profile · `2.0-wd23`

## 1. One inventory book per supply

An issuer claiming shared coverage `MUST` identify one authoritative book and its accepted digest for the scope in question. Include every competing allocation in that scope or account for it in opening commitments. Use the [standard](STANDARD.md) for JSON encoding, exact integers, canonical digests, IDs, chain identifiers and units. All objects are closed. Names below are literal. Each field is required except `opening`, `releases`, `supersedes` and `closing`. Require the last two together or neither. An unmatched pair gives `E_SCHEMA`.

| Book field | Meaning |
|---|---|
| `janus` | `"2.0-wd23"` |
| `id` | ID preserved on append. A replacement can keep or change it. The predecessor digest establishes continuity. |
| `source` | Text describing the issuer, supply boundary, opening cutoff and evidence for commitments. A synthetic fixture can use a short label. |
| `opening` | Optional cutoff object with exactly `at` and `index`, both Uints. Invalid shape, spelling or range gives E_SCHEMA. See [section 3](#3-replay-and-debit) for when it is required. |
| `inventory` | Nonempty array of stock rows in reporting order |
| `evidence` | Array of earlier plans supplying record evidence. An empty array is valid. |
| `releases` | Optional nonempty array of released quantities under [section 3](#opening-releases) |
| `supersedes` | Optional Digest of the predecessor book |
| `closing` | Array of journal head Digests in [replacement order](#6-reconciling-a-replacement). It can be empty. |
| `plans` | Nonempty ordered array of active plans. Embed complete plans, including the ones accepted on earlier appends. |

A stock row has `chain`, `unit`, `capacity` and `committed`. The `capacity` field gives the total authorized supply in this book. The `committed` field counts obligations outside the active plan list at the opening cutoff. If the book omits `opening`, document the accounting basis separately. Both are Uints, with `committed` at most `capacity`. Do not include any active debit in committed. Publishers `MUST` explain the opening amount, including commitments without attached plans.

**Example.** Capacity is 100, with 10 already committed. A plan authorized for up to 100 awards 60. Its debit is 60. A second awards 30. The final balance is zero. An extra unit rejects the entire proposed book. There is no partial success or silent reduction.

- [First plan](books/opening.book.json)
- [Both plans](books/full.book.json)
- [Final receipt](books/full.receipt.json)
- [One too many](books/over-by-one.book.json)

## 2. What counts as the same asset

Always include the chain and unit kind. Add the following key fields. For every active allocation require an exact stock row. Match the complete unit object after key lookup. Supply limits apply before debiting.

| Kind | Additional key | Maximum capacity |
|---|---|---|
| `spot` | Right ID | Uint maximum |
| `right` | Entitlement ID | Uint maximum |
| `native` | None | Uint maximum |
| `erc20` | Contract | Uint maximum |
| `erc721` | Contract and token ID | One |
| `erc1155` | Contract and token ID | Uint maximum |
| `coin6529` | Asset ID | 2¹²⁸ − 1 |
| `nft6529` | Work ID, class index and serial | One for a positive serial. 2⁶⁴ − 1 for pooled serial zero. |

Decimals are metadata. A scale change cannot create a second pool. The same contract address on two chains identifies different assets. The profile requires a single token kind for a contract on one chain and a single ownership model, pooled or numbered, per native work and class. It rejects ambiguous mixed-interface books.

Phase names, plan labels, recipients, delegates and delivery wallets never create inventory. An issuer `MUST` use the same right ID for all claims against one spot supply, including distinct phases. One stock row covers one exact key.

Even the same right ID on two domains, or under both `spot` and `right`, has separate counters in a single book. For one physical pool use one key or publish an external reconciliation proving that all partitioned capacities, including existing obligations, fit the pool. Do this before claiming shared coverage.

- [Duplicate ERC-721](books/duplicate-721.book.json)
- [Duplicate native serial](books/serial-twice.book.json)
- [Different class, same serial](books/serial-different-class.book.json)

## 3. Replay and debit

1. Validate the book, stock rows and plans under the error order in [section 4](#4-receipt-and-failures). Use full canonical plan digests as identities. Require unique digests across both arrays. An ID label alone cannot establish equality. Changing the label on an otherwise identical payout cannot avoid charging it a second time.
2. Replay every evidence plan, then every active plan, in array order. A rejected plan rejects the book. Every `record` `MUST` identify a plan in the book and match its entire computed result. If a record supplies `expectedUnit`, compare it with the named plan’s unit on that edge under [the record rules](OPERATIONS.md#32-reusing-an-award). A mismatch gives `E_LINK`. Reject cycles. An evidence plan can cite only earlier evidence or an active plan. An active plan at position j can depend, directly or through any number of evidence edges, only on active plans at positions strictly below j. Evidence order never changes debit order. For example an appended evidence decision can cite active plan 1 if it supports only active plans after 1. This does not authorize a new debit as evidence. Every evidence plan must be reachable from an active plan by record edges. In a book with `supersedes`, also start traversal at every charged evidence plan, including fully released ones. For this reachability check use the stock key and positive award before checking unit metadata. Follow every declared record edge recursively from each active plan, even for inputs unused by any step. A prior selection used by three prizes is included once.
3. Check snapshot bindings, CSV consistency and overlapping calendars across the complete book. Then check repeated decisions across **all** evidence and active plans using [historical attribution](IDENTITY.md#3-earlier-rounds-and-linked-awards). Compare effective positions and entrant attribution even on evidence-only branches. Apply [Identity section 4](IDENTITY.md#4-consistency-and-failure-order) to all calendars.
4. Check every evidence unit against the asset family rules. For a listed inventory key require exact unit equality. Complete these checks before testing commitments.
5. **Charged evidence** means an evidence plan with a listed inventory key and a positive total award. Unlisted or zero awards do not count. Any charged evidence requires the book's `opening` field. Apply the following checks in the E_COMMITTED pass.
   - For each key the sum of charged evidence awards minus valid releases must fit in committed. No charged evidence can depend directly or transitively on an active plan.
   - With an opening, every charged evidence decision must be at or before the cutoff. Require the evidence plan’s own `decision`, even after a full release. A position from a citing record alone is insufficient.
   - A time-only decision is sufficient. **Every active plan** must declare its own `decision`, even in the first book, without an opening or when the plan awards zero. If the book has an opening, every active decision must fall strictly after the cutoff. This preserves the position of a positive award when a replacement carries it as charged evidence. Evidence without a charge retains the ordinary record rules. Compare numeric Unix seconds, then numeric indices within the same second. Use the same event order across networks. Do not infer time from array order.
   - Reject violations with `E_COMMITTED`. A malformed opening fails earlier at E_SCHEMA. A book without charged evidence can omit the opening. Other outstanding promises still count in committed and require evidence outside replay.
6. For each active plan, check the asset family, declared key and exact unit. Debit the sum of positive amounts in its replayed allocation rows, across phases and all recipients. A plan that awards nothing still needs the stock declaration. Count each entitlement once, regardless of the grant ledger or delivery destination.
7. For each stock row calculate `remaining = capacity − committed − sum(active debits)`. Use unbounded intermediates. If any result is negative, reject the entire book. An accepted book records every stock row, including unused inventory.

- [Linked selection, coins and editions](books/coordinated.book.json)
- [Past selection accounted for](books/parent-debited.book.json)
- [Insufficient opening commitment](books/concealed-awards.book.json)

### Opening releases

A release records a cumulative authorized reduction of an earlier obligation at the opening cutoff. It preserves the original award, entry history and record link. It cannot reduce a debit from an active plan or change a recipient’s historical win.

Each release contains exactly the following fields. Validate the array and fields in the book envelope. Invalid shape, spelling or range gives `E_SCHEMA`.

| Field | Type |
| --- | --- |
| `planHash` | Digest of an evidence plan |
| `phase` | ID |
| `recipient` | Any syntactically valid recipient address across the supported domains |
| `amount` | Positive Uint |
| `evidence` | Digest of the issuer’s release authorization |

In the `E_COMMITTED` pass, require each release to name a charged evidence plan and one exact allocation row by phase and recipient. Allow one release per (planHash, phase, recipient). Require the amount to be at most that row’s award. Reject any violation with `E_COMMITTED`. No ordering constraint applies. Subtract the amount once from its evidence charge before testing the commitment. A full release leaves a zero charge. The plan still counts as charged evidence for every other rule.

The issuer `MUST` verify the release authority, scope and effective position by the opening cutoff. Keep exercised, disputed and retained units charged. A verifier needs the signed reconciliation and final claim records to check this. Replay verifies arithmetic only. Preserve the complete release array unchanged across extensions. New releases require an approved replacement book. An increase replaces the cumulative amount. The new evidence digest must bind the complete authorization history for that row, including the previous evidence digest and each additional approval. Never add the old total to the new total.

## 4. Receipt and failures

A successful receipt contains only `janus` (same version), `bookHash` (digest of the complete book), `entries` and `balances`. Entries follow active plan order. Each has `planHash`, `resultHash` and `awarded` (Uint debit). Balances follow inventory order. Each contains the original four stock fields plus `awarded` (sum of active debits) and `remaining` (Uint). Verify the entire receipt by replay, including order. Evidence digests are bound through the book hash.

Return only an error object with the single field `error` on failure. Each table row is a separate pass. Complete it across all applicable rows before starting the next line. Within a pass process rows in array order and checks from left to right for that row. Validate each active plan's family, presence and metadata before advancing to the next active plan.

| Check | Code |
|---|---|
| JSON parse, book version, then [book envelope](schema/book.schema.json) as defined below | `E_JSON`, `E_VERSION`, `E_SCHEMA` |
| Stock unit restrictions under [section 2](#2-what-counts-as-the-same-asset), network ranges and commitments | `E_STOCK` |
| Repeated stock key | `E_DUPLICATE` |
| Incompatible stock families | `E_ASSET` |
| Any constituent plan fails full standalone evaluation | `E_PLAN` |
| Repeated plan digest across either array | `E_DUPLICATE` |
| Missing, misordered, cyclic or mismatched dependency or unused evidence | `E_LINK` |
| Conflicting CSV rows, calendars, scales, histories, raw facts, block or state identifiers, times or mappings, including inherited times after a decision or claim opening | `E_BINDING` |
| Contradictory copies of an earlier decision or impossible asserted positions anywhere in the book | `E_RECORD` |
| Evidence family or metadata mismatch | `E_ASSET` |
| Insufficient commitment, invalid release, missing required opening or decision, invalid decision positions or active dependency under section 3 | `E_COMMITTED` |
| Each active plan's family, presence and metadata | `E_ASSET`, `E_UNLISTED`, `E_ASSET` |
| Negative remainder anywhere | `E_INVENTORY` |
| Valid books fail the extension rules below | `E_PREFIX` |

### Boundary between book and plan validation

The envelope requires the declared top-level fields, array lengths and stock object shapes. Each element of `plans` and `evidence` must be an object. **Stop structural validation at that object boundary.** Every defect inside one, including an unknown field, version or a budget equal to 2²⁵⁶, is `E_PLAN` when replayed. Duplicate JSON member names anywhere still fail document parsing first. Compute plan digests only after successful evaluation.

For stock, check field names and variants, address and ID syntax and the standard decimal spelling at the envelope stage. EVM chain and class index must use positive spelling. Stock decimals must be in 0–255 at this stage, so 256 gives `E_SCHEMA`. Other stock integer fields use canonical unsigned spelling with no digit limit at this stage. Then check the actual numeric limits, including the 18-decimal limit for 6529chain coins, chain and unit compatibility and the opening balance with `E_STOCK`. For example, `coin6529` scale 19 gives `E_STOCK`. External stock supports only spots and rights.

## 5. Accepting a new plan

An append preserves acceptance order. Decision positions describe when the issuer made each award. These orders can differ. A reader `MAY` warn if an appended active decision precedes a previously accepted active decision. Compare the pair `(at, index)` numerically. A warning alone changes neither validity nor the receipt. All opening, record and prefix rules still apply.

A standalone book check can only compare the plans it receives. For an extension, first validate the candidate and then the previously accepted book. Require the same ID, source, inventory, opening, releases, supersedes and closing, including field presence and array order. The old evidence and active arrays `MUST` each remain exact prefixes of the corresponding new arrays. Compare canonical values. Require at least one new active plan. Appending any charged evidence as defined in section 3 gives E_PREFIX, even if it fits in the original commitment. A previously unlisted or zero award can be appended subject to the usual rules.

On success return the candidate receipt unchanged. On rejection return the first applicable error object. Record both document digests separately on acceptance, identifying predecessor and candidate. When troubleshooting an extension, replay each book separately to distinguish document rejection from prefix failure.

### Concurrent proposals

The accepting system `MUST` compare the digest of the accepted predecessor with the current authoritative digest and commit the replacement as a single serialized decision. A competing proposal based on a stale predecessor must be checked again against the newer book. For example, if two proposals each ask for the last 30 units, both can pass against the same old book. Only one can advance it. The portable `extend` command checks document consistency. It cannot perform that external acceptance.

**Planning for earlier awards.** Before accepting the first book, identify earlier sales needed for participation records in future plans. Listing their totals in `committed` alone prevents adding those charged sales later as evidence under the same opening. To preserve the link, include the evidence at opening and cite it from an active plan, even if no step uses the record yet. Respect the opening and decision order. A later append cannot backfill a charged sale. A reconciled replacement cannot turn an unattributed commitment into that sale.

### Replacing the book

A new inventory limit, cancellation or correction requires a new book with an explicit reconciliation of outstanding commitments, the [superseded digest and closing journals](#6-reconciling-a-replacement) and fresh approval. Never infer that an old allocation disappeared because it was omitted. A verifier `MUST` report authority, supply evidence, concurrent acceptance and settlement separately from arithmetic replay. Include [opening attribution and shared positions](STANDARD.md#review-scope) on a match.

### Closing and reopening a supply

When claims are enabled, follow [the handover procedure](EXTERNAL.md#6-current-awards-and-corrections). A replacement must account for each outstanding, disputed or exercised unit once. Use [opening releases](#opening-releases) for authorized reductions of cited evidence in a replacement book. A new active allocation always consumes its full debit.

**Example.** Four tickets were awarded. Two remain binding and the other two have been explicitly released. A new plan promotes a losing applicant for two. With two committed, linking the original four as evidence without a release fails with `E_COMMITTED`. With four committed, the new debit fails with `E_INVENTORY`. Omitting the parent while retaining its record fails with `E_LINK`.

A release of two against the original allocation lets the replacement count two outstanding tickets and preserve the original link. Alternatively, after an approved reconciliation an issuer can use a separate declaration of earlier winners for exclusion, with two committed. Preserve the earlier digests, exclusion evidence and closing journal separately. Disclose that the new book cannot verify this ancestry. Never increase capacity to conceal a mismatch. See the [festival reconciliation](ISSUER.md#why-the-waiting-list-uses-a-declaration).

Apply the same rule to an award funded by another treasury with the same asset key. A separate declaration can document it without claiming verified book ancestry.

## 6. Reconciling a replacement

**Competing awards.** `perRecipient` applies within each plan. To enforce an aggregate ceiling, account for prior awards before approving another plan. For an unsettled draw, hold the maximum possible debit against the current head outside the book. Check all competing admissions against that hold. At final acceptance, compare the head and convert the hold to the actual debit in one action. Count the same units only once. A portable receipt cannot establish the existence of this hold.

**Pending draws at handover.** Before accepting a successor, reconcile every draw with a decision at or before its opening. Admit each successful award to the predecessor before sealing its head. Archive each cancellation, expiry, execution error, unresolved closure and zero-award roster. After the [evidence cutoff](STANDARD.md#checking-a-seed-commitment), publish the disposition even when the record is inconclusive. For every cancellation eligible under the [fallback rules](STANDARD.md#fallback-after-cancellation), keep the reserve through the entire scheduled fallback evidence cutoff second, even if the notice or cancellation publication appears missing. Only verification of the published terminal disposition permits reuse, including for expiry and unresolved closure. Keep disputed supply unavailable until verification. Verify the disposition before freeing supply. A temporary hold lies outside `committed`. Removing it does not release a charged award. A replacement can omit a zero-award plan only if no plan it retains cites that plan directly or through another record. Keep that evidence available separately. Carry any still-pending hold for a later decision into the acceptance checks. If the successor cannot accommodate the obligation, defer the handover. Moving a committed decision or silently counting a pending draw as unattributed supply breaks the evidence chain.

**Review the initial register.** An initial book cannot include `closing`. If opening evidence includes claimable awards, bind the opening journal heads in the external approval record and compare every later journal with those prefixes. A transition from the initial book cannot prove this continuity. Check the currency scale of each stock row against the original asset and all plans. Observations can agree across plans even when a stock row uses a different scale. Check unused rows too. Neither an append nor a reconciled replacement can change the scale of an existing stock key. If a scale is wrong, stop acceptance, account for outstanding obligations and obtain separate approval for a corrected opening register. Disclose the break in continuity.

**Before approval.** Verify that every successor has an opening cutoff and exactly one closing digest per charged claim plan. A standalone receipt can pass without that continuity. An append preserves the defective fields. Later replacements check them again. Resolve the discrepancy before accepting the book.

**Limits of reconciliation.** The transition preserves charged history. A correction that contradicts an observation at the same view in retained evidence fails the consistency checks. For example, two balances for the same account and asset at the same block give `E_BINDING`. A later view describes a different fact. It cannot correct the old observation.

A reconciled successor cannot attribute previously unattributed commitments to a newly discovered plan, release an unnamed reservation or change the inventory scope. Check lineage, reserves and the list of assets separately. If a correction needs any of these changes, preserve both registers and obtain independent approval for a new opening balance outside this transition. Disclose the break in continuity. A successful standalone replay cannot establish reconciliation.

A book receipt establishes the balance within one book. The separate `replace OLD NEW [JOURNAL ...]` operation checks continuity across a handover. A shared inventory checker `MUST` support it for the profiles it implements. A book or append check alone makes no continuity claim. It checks the envelope of `supersedes` and `closing` only. For an append to a replacement, retain both fields unchanged. Reconcile the original handover before relying on the append.

**When a standalone check is insufficient.** A book can balance with releases but no closing journals, or name a predecessor without an opening. Neither case establishes an authorized transition. Do not accept a claim or reissue supply on that basis. For example, removing `supersedes` and `closing` from the [release book](books/linked-release.book.json) leaves its arithmetic intact. A separate claim check can still route the original award because it sees no release. Require a reconciled replacement with the current closing evidence before relying on the release, then check later routes with `carry`. Preserve both input digests and the command when recording an extension. Its receipt alone does not identify which predecessor the reader checked.

Keep the predecessor and every zero-award decision. The prior list below tracks obligations. It omits active plans with zero awards even if they contain a roster needed for loss credit. A reconciled replacement cannot substitute for an archive of those rounds.

### Predecessor and journal checks

1. Replay NEW, then OLD. Return the first book error unchanged.
2. Require NEW to name OLD’s exact digest in `supersedes`. Require NEW to contain `opening`. If OLD has an opening, require NEW’s to be strictly later. Compare positions as in section 3. Preserve OLD’s inventory keys and complete units in the same order, with no extra keys. Capacity can change with separate authority. A violation gives `{"error":"E_REPLACE"}`.
3. Form the prior list from OLD’s charged evidence followed by its positive active plans, in array order. Include fully released evidence. For every plan on that list having a `claim` policy require one journal as of NEW’s opening, even if empty. Supply the files and NEW’s `closing` digests in that filtered order. Require both counts to match. For each file check the [journal](EXTERNAL.md#4-deferred-claims) against the exact prior plan and result. Require its digest in the corresponding slot and every route second at or before NEW’s opening second. Check both counts before opening journal files. A count mismatch gives `E_CLOSING`. In file order, an unreadable journal gives `{"ok":false,"status":"unavailable"}`. A parse, journal, digest or route time failure gives `{"error":"E_CLOSING"}`.
4. If OLD has `supersedes`, require OLD’s `opening`. Require one OLD `closing` digest for each of OLD’s charged evidence plans with a claim policy, in evidence order. Apply the [prefix rule](#7-claiming-a-carried-award) to their supplied journals. Perform this pass only after all journal checks in step 3. A violation gives `E_CLOSING`. An award with any release and a route still gives `routedConflict` in the report below. Check every transition in order from the approved initial book.

### Award report

After these passes return exactly `janus`, `previousHash` (OLD digest), `bookHash` (NEW digest), `status`, `awards`, `capacities`, `lineage` and `reserves`. Both flags are Booleans.

- `capacities` is an array with one row per inventory item in inventory input order, including unchanged items. Return it on both `reconciled` and `disagreement`. Each row contains exactly `chain` and the complete `unit` copied from OLD, plus `capacityBefore` and `capacityAfter`, the Uint strings from the corresponding OLD and NEW `capacity` fields. Compare the two values to identify an increase or decrease. A capacity change alone does not give a disagreement. A verifier must check separate authorization for the change. Do not add this array to ordinary book receipts.

- `lineage` is true exactly when NEW’s charged evidence plan digest list equals the entire prior list in order. Include the original plan documents as evidence, even when no new step needs their results. This rule preserves links and forbids silently replacing a plan with a modified copy.
- `reserves` is true exactly when every stock row preserves or increases its unattributed commitment. Use the [opening evidence calculation](STANDARD.md#review-scope). A declaration with no identifiable allocation cannot justify a release through this operation.
- `awards` has one row per prior allocation in prior list order, then original result order. Include every row, even after a conflict. Each row has exactly ten fields. Copy `planHash`, `phase`, `recipient` and `amount` from the prior plan digest and allocation. Give `before` and `after` as OLD and NEW cumulative releases in Uint strings, zero if absent. Set `carried` to the original amount minus `after` as a Uint string, or `"0"` if missing. Add `routed` (Boolean) and `state`. A route matches the original phase and subject in the corresponding final journal. Without a claim policy `routed` is false. Include `blockedByRelease` as a Uint string on every row. Set it to `carried` exactly when the prior plan has a `claim` policy and the row state is `released`. Set it to `"0"` otherwise, including on conflicts. A full release leaves zero carried units.
- `status` is `"reconciled"` exactly when both flags are true and every state is `"carried"` or `"released"`. Otherwise it is `"disagreement"`. A disagreement is a failed check.

Choose the first applicable state for each row.

| Condition | State |
| --- | --- |
| Prior plan absent from NEW’s charged evidence | `missing` |
| Routed and either cumulative release is positive | `routedConflict` |
| Release decreases, or an unchanged positive amount changes evidence digest, or an increase reuses the previous digest for that row | `revisionConflict` |
| Positive `after`, including a partial release | `released` |
| Otherwise | `carried` |

For example, releasing one of three units and later another gives `before` of `"1"`, `after` of `"2"` and `carried` of `"1"` at the second handover. A claim routes the entire original row. A partial release therefore precludes routing that original award. For an award under a claim policy this example has `blockedByRelease` equal to `"1"`. The unit remains charged to stock. A reconciled report establishes accounting continuity. It does not authorize a new delivery. Identify the alternate settlement procedure before accepting a handover with a positive blocked quantity. Follow section 7 for the remaining quantity.

Reconciliation assumes the supplied journals are complete at the stated cutoff. The issuer must authenticate the closing heads, approvals, supply changes and cumulative release evidence independently. Retain disputed and exercised obligations. Serialize acceptance against the current digest. If an earlier award lacks a decision or the supply boundary changes, publish a separate reconciliation and disclose the gap in checked continuity.

## 7. Claiming a carried award

A handover closes the old revision to writes. It preserves the original plan, result, authorization policy and claim window for an intact carried award. A fresh request against the current revision can route that award within the original window. The successor’s own window applies only to its new grants. Reject a pending request against a superseded head. Authenticate any fresh submission again.

**Prefix rule.** For a journal bound to charged evidence, take the longest initial sequence of claims whose `at` is at most the current book’s `opening.at`. Keep the other journal fields unchanged. The canonical digest of that journal prefix must equal the corresponding `closing` digest. Thus the opening includes the whole cutoff second. New rows must be strictly later, even if the book uses a nonzero opening index. An unchanged journal is valid. A later correction commits to the resulting longer journal. Never edit an earlier book or journal.

**Carried claim check.** Implementations supporting inventory and claims `MUST` support `carry BOOK PLAN JOURNAL`. This command checks the candidate head against the current opening.

1. Replay BOOK, then PLAN, returning the first execution error unchanged. Require a book with `supersedes` and `opening` and require the exact plan digest among its charged evidence. The plan must have a claim policy. Otherwise return `E_REF`.
2. Check JOURNAL against that original plan under [External section 4](EXTERNAL.md#4-deferred-claims). Propagate journal errors unchanged. An unreadable required input gives `{"ok":false,"status":"unavailable"}`.
3. Require one `closing` digest per charged evidence plan having a claim policy, in evidence order. Apply the prefix rule to JOURNAL at its corresponding slot. A count or prefix mismatch gives `E_CLOSING`.
4. Any route for a phase and subject with a release against this plan gives `E_RELEASED`, including a partial release. Otherwise return the carry report below. The original journal receipt remains unchanged for ordinary claim verification.

On success `carry` returns exactly `janus` (the draft version), `bookHash` (digest of the supplied book), `receipt` (the complete original journal receipt) and `outstanding` (an array). For each row in `receipt.unclaimed`, in that order, emit one row with exactly `phase`, `recipient` and `amount` copied from that row, plus three Uint strings.

- `released` is the cumulative release in this book for that plan digest, phase and recipient, or `"0"` if absent.
- `remaining` is `amount` minus `released`. Keep fully released rows with zero remaining.
- `blockedByRelease` equals `remaining` when `released` is positive and `"0"` otherwise. Any release closes the original route.

The report binds a journal to a particular opening and current release record. It cannot establish that the book or journal is current. An outstanding amount can be expired, disputed or otherwise unavailable. Check the original window and the authoritative head before accepting a route.

For live admission also check the current accepted journal. Require a strict [journal extension](EXTERNAL.md#extending-a-journal) and accept atomically against both current heads. A prefix check against the opening alone cannot detect competing branches after that cutoff. Verify the whole replacement chain before relying on the book.

A routed award cannot be released through this transition. The profile has no route reversal. Resolve a mistaken route outside this procedure and retain the original journal.

A partial release preserves the remaining obligation but prevents a full-row claim. Before accepting one on an unrouted claimable award, the issuer `MUST` specify how to fulfill the remainder. To keep it claimable through Janus, explicitly release the original row in full and reissue the retained quantity under a new plan in the same correction. Obtain fresh authorization. Never reuse the original claim for the new plan.

## 8. Verifying a replacement report

Support `verify-replacement OLD NEW REPORT [JOURNAL ...] [PINS]`. Apply [standard verification options](STANDARD.md#verification-options). Allow only `--previous-hash` for OLD, `--book-hash` for NEW and `--receipt-hash` for the published REPORT. Check pins as each file is consumed. Use the following specialization of [verification order](STANDARD.md#verification-reports).

1. Check usage, then run `replace` in section 6 order, opening NEW before OLD. An unreadable required file gives `unavailable`. A wrong or uncomputable document pin gives `integrity`. Stop on either without opening REPORT. An execution error object instead proceeds to comparison.
2. Once the reader computes the award report and its digest, include `previousHash`, `bookHash` and `receiptHash` (digest of the entire computed report), even on disagreement or later publication failure. Include `sources` for each distinct plan across both books, deduplicated by plan digest and sorted as in the standard. Omit all three hashes and use empty sources if a limit interrupts preparation of the report or its digest. Apply the same rule before an award report exists.
3. Compare REPORT to the full computed report or error under standard steps 4 and 5. Keep any execution `error`. Apply publication failures first, then `rejected` for an execution error. Otherwise give `disagreement` if either the comparison differs or the computed report has status `disagreement`. Only an equal, reconciled report gives `matched` with `ok` true. Comparing an accurately published conflict gives `comparison` of `matched` and `status` of `disagreement`.
4. Every response, including usage failures, includes `ok`, `status`, `sources`, `authority`, `settlement`, `supplyEvidence`, `concurrentAcceptance`, `authorization` and `fulfillment`. Use `unchecked` for the six review statuses in offline replay. Omit ancestry, entry, plan warnings and book detail arrays. This check cannot authenticate the current heads or grant permission to route an award.

# Shared inventory

Two plans can each stay within budget and together award more than the issuer has. An inventory book reconciles those plans against one declared supply. It deducts opening commitments and the actual awards of every active plan. Its receipt shows what remains for each asset or right.

A verifier can [replay a book](README.md#shared-supply) offline. The issuer still has to establish the supply and serialize competing requests against the latest accepted book. Replay never locks funds or moves an asset.

**Janus 2.0 · Working Draft 15** · Normative profile · `2.0-wd15`

## 1. One inventory book per supply

An issuer claiming shared coverage `MUST` identify one authoritative book and its accepted digest for the scope in question. Include every competing allocation in that scope or account for it in opening commitments. Use the [standard](STANDARD.md) for JSON encoding, exact integers, canonical digests, IDs, chain identifiers and units. All objects are closed. Names below are literal. Each field is required except `opening` and `releases`.

| Book field | Meaning |
|---|---|
| `janus` | `"2.0-wd15"` |
| `id` | Stable ID of this book |
| `source` | Text describing the issuer, supply boundary, opening cutoff and evidence for commitments. A synthetic fixture can use a short label. |
| `opening` | Optional cutoff object with exactly `at` and `index`, both Uints. Invalid shape, spelling or range gives E_SCHEMA. See [section 3](#3-replay-and-debit) for when it is required. |
| `inventory` | Nonempty array of stock rows in reporting order |
| `evidence` | Array of earlier plans supplying record evidence. An empty array is valid. |
| `releases` | Optional nonempty array of released quantities under [section 3](#opening-releases) |
| `plans` | Nonempty ordered array of active plans. Embed complete plans, including the ones accepted on earlier appends. |

A stock row has `chain`, `unit`, `capacity` and `committed`. The `capacity` field gives the total authorized supply in this book. The `committed` field counts obligations outside the active plan list at the opening cutoff. Both are Uints, with `committed` at most `capacity`. Do not include any active debit in committed. Publishers `MUST` explain the opening amount, including commitments without attached plans.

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
2. Replay every evidence plan, then every active plan, in array order. A rejected plan rejects the book. Every `record` `MUST` identify a plan in the book and match its entire computed result. If a record supplies `expectedUnit`, compare it with the named plan’s unit on that edge under [the record rules](OPERATIONS.md#32-reusing-an-award). A mismatch gives `E_LINK`. Reject cycles. An evidence plan can cite only earlier evidence or an active plan. An active plan at position j can depend, directly or through any number of evidence edges, only on active plans at positions strictly below j. Evidence order never changes debit order. For example an appended evidence decision can cite active plan 1 if it supports only active plans after 1. This does not authorize a new debit as evidence. Every evidence plan must be used directly or transitively by an active plan. Follow every declared record edge recursively from each active plan, even for inputs unused by any step. A prior selection used by three prizes is included once.
3. Check snapshot bindings, CSV consistency and overlapping calendars across the complete book. Then check repeated decisions across **all** evidence and active plans using [historical attribution](IDENTITY.md#3-earlier-rounds-and-linked-awards). Compare effective positions and entrant attribution even on evidence-only branches. Apply [Identity section 4](IDENTITY.md#4-consistency-and-failure-order) to all calendars.
4. Check every evidence unit against the asset family rules. For a listed inventory key require exact unit equality. Complete these checks before testing commitments.
5. **Charged evidence** means an evidence plan with a listed inventory key and a positive total award. Unlisted or zero awards do not count. Any charged evidence requires the book's `opening` field. Apply the following checks in the E_COMMITTED pass.
   - For each key the sum of charged evidence awards minus valid releases must fit in committed. No charged evidence can depend directly or transitively on an active plan.
   - With an opening, every charged evidence decision must be at or before the cutoff. Require the evidence plan’s own `decision`, even after a full release. A position from a citing record alone is insufficient.
   - A time-only decision is sufficient. Whenever an opening is present, **every active plan** must declare its own decision strictly after the cutoff, even when the plan awards zero. Compare numeric Unix seconds, then numeric indices within the same second. Use the same event order across networks. Do not infer time from array order.
   - Reject violations with `E_COMMITTED`. A malformed opening fails earlier at E_SCHEMA. A book without charged evidence can omit the opening. Other outstanding promises still count in committed and require evidence outside replay.
6. For each active plan, check the asset family, declared key and exact unit. Debit the sum of positive amounts in its replayed allocation rows, across phases and all recipients. A plan that awards nothing still needs the stock declaration. Count each entitlement once, regardless of the grant ledger or delivery destination.
7. For each stock row calculate `remaining = capacity − committed − sum(active debits)`. Use unbounded intermediates. If any result is negative, reject the entire book. An accepted book records every stock row, including unused inventory.

- [Linked selection, coins and editions](books/coordinated.book.json)
- [Past selection accounted for](books/parent-debited.book.json)
- [Insufficient opening commitment](books/concealed-awards.book.json)

### Opening releases

A release records an authorized reduction of an earlier obligation at the opening cutoff. It preserves the original award, entry history and record link. It cannot reduce a debit from an active plan or change a recipient’s historical win.

Each release contains exactly the following fields. Validate the array and fields in the book envelope. Invalid shape, spelling or range gives `E_SCHEMA`.

| Field | Type |
| --- | --- |
| `planHash` | Digest of an evidence plan |
| `phase` | ID |
| `recipient` | Any syntactically valid recipient address across the supported domains |
| `amount` | Positive Uint |
| `evidence` | Digest of the issuer’s release authorization |

In the `E_COMMITTED` pass, require each release to name a charged evidence plan and one exact allocation row by phase and recipient. Allow one release per (planHash, phase, recipient). Require the amount to be at most that row’s award. Reject any violation with `E_COMMITTED`. No ordering constraint applies. Subtract the amount once from its evidence charge before testing the commitment. A full release leaves a zero charge. The plan still counts as charged evidence for every other rule.

The issuer `MUST` verify the release authority, scope and effective position by the opening cutoff. Keep exercised, disputed and retained units charged. A verifier needs the signed reconciliation and final claim records to check this. Replay verifies arithmetic only. Preserve the complete release array unchanged across extensions. New releases require an approved replacement book.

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
| Conflicting calendars, scales, histories, raw facts, block or state identifiers or mappings anywhere | `E_BINDING` |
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

A standalone book check can only compare the plans it receives. For an extension, first validate the candidate and then the previously accepted book. Require the same ID, source, inventory, opening and releases, including field presence and array order. The old evidence and active arrays `MUST` each remain exact prefixes of the corresponding new arrays. Compare canonical values. Require at least one new active plan. Appending any charged evidence as defined in section 3 gives E_PREFIX, even if it fits in the original commitment. A previously unlisted or zero award can be appended subject to the usual rules.

On success return the candidate receipt unchanged. On rejection return the first applicable error object. Record both document digests separately on acceptance, identifying predecessor and candidate. When troubleshooting an extension, replay each book separately to distinguish document rejection from prefix failure.

### Concurrent proposals

The accepting system `MUST` compare the digest of the accepted predecessor with the current authoritative digest and commit the replacement as a single serialized decision. A competing proposal based on a stale predecessor must be checked again against the newer book. For example, if two proposals each ask for the last 30 units, both can pass against the same old book. Only one can advance it. The local `--extend` command checks document consistency. It cannot perform that external acceptance.

### Replacing the book

A new inventory limit, cancellation or correction requires a new book with an explicit reconciliation of outstanding commitments, a link to the superseded digest in its source evidence and fresh approval. Never infer that an old allocation disappeared because it was omitted. A verifier `MUST` report authority, supply evidence, concurrent acceptance and settlement separately from arithmetic replay. Include [opening attribution and shared positions](STANDARD.md#review-scope) on a match.

### Closing and reopening a supply

When claims are enabled, follow [the handover procedure](EXTERNAL.md#6-current-awards-and-corrections). A replacement must account for each outstanding, disputed or exercised unit once. Use [opening releases](#opening-releases) for authorized reductions of cited evidence in a replacement book. A new active allocation always consumes its full debit.

**Example.** Four tickets were awarded. Two remain binding and the other two have been explicitly released. A new plan promotes a losing applicant for two. With two committed, linking the original four as evidence without a release fails with `E_COMMITTED`. With four committed, the new debit fails with `E_INVENTORY`. Omitting the parent while retaining its record fails with `E_LINK`.

A release of two against the original allocation lets the replacement count two outstanding tickets and preserve the original link. Alternatively, after an approved reconciliation an issuer can use a separate declaration of earlier winners for exclusion, with two committed. Preserve the earlier digests, exclusion evidence and closing journal separately. Disclose that the new book cannot verify this ancestry. Never increase capacity to conceal a mismatch. See the [festival reconciliation](ISSUER.md#why-the-waiting-list-uses-a-declaration).

Apply the same rule to an award funded by another treasury with the same asset key. A separate declaration can document it without claiming verified book ancestry.

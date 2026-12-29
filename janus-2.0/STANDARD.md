# Janus 2.0 allocation standard

A Janus plan specifies an allocation as a sequence of operations over recorded observations. An executor reads the plan offline and returns either the amount each recipient earned in each phase or the first applicable error. A verifier with the same plan can reproduce the decision without querying a chain or contacting the issuer.

Sections 1 through 11 govern the `2.0-wd23` interface. For the independent policy interface use [the complete policy rules](POLICY.md), including its version, errors and command syntax. A policy-only implementation makes no core conformance claim.

A plan can use observations from several networks. It has one destination network and one award unit. A project can use ERC-20 balances to admit the largest holders to a mint or to weight a draw for spots. It can also divide an ERC-20 budget among collectors. The input asset and the award can differ.

The [6529chain profile](6529CHAIN.md) adds native NFTs and coins, Total Days Held (TDH), Network Identity Check (NIC), total and category reputation and levels.

Janus ends at the entitlement. An allocation of one mint spot means one use of a named right under the issuer’s terms. A token allocation states a quantity in atomic units. Neither outcome proves control of an account, promises a successful purchase or records a transfer.

**New in WD42.** The [policy profile](POLICY.md) defines a separate `2.0-wd42` interface for resource bundles, preferences, quotas and conditional offers. Existing `2.0-wd23` plans, verification reports and batch requests retain their original rules.

**Working Draft 42** · `2.0-wd23` · 28 December 2026

[Conformance](#2-scope-and-conformance) · [Plan fields](#4-plan-and-accounting-unit)

[Evaluation](#6-ordered-evaluation) · [Error precedence](#7-results-and-failures)

[Verification](#8-reproduction-and-proof) · [Publication](#9-publishing-an-allocation)

## 1. A holder allowlist in one file

*Informative.* A creator offers one paid mint spot to each of the two largest holders with at least 100 tokens. The token has six decimal places. The threshold in the plan is therefore 100,000,000 atomic units. All addresses and block data in this example are synthetic.

```json
{
  "janus": "2.0-wd23",
  "id": "holder-sale",
  "decision": {"at": "5", "index": "0"},
  "chain": "1",
  "unit": {"kind": "spot", "id": "paid-mint"},
  "inputs": [
    {
      "id": "coin",
      "kind": "balances",
      "source": "Example holder register at the close of block 100",
      "method": "All positive balances in a four-account simulation",
      "snapshot": {
        "chain": "1",
        "number": "100",
        "hash": "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
      },
      "asset": {
        "kind": "erc20",
        "contract": "0x9999999999999999999999999999999999999999",
        "decimals": "6"
      },
      "rows": [
        {"address": "0x3333333333333333333333333333333333333333", "value": "100000000"},
        {"address": "0x2222222222222222222222222222222222222222", "value": "100000000"},
        {"address": "0x1111111111111111111111111111111111111111", "value": "250000000"},
        {"address": "0x4444444444444444444444444444444444444444", "value": "99999999"}
      ]
    }
  ],
  "steps": [
    {"id": "eligible", "op": "filter", "from": "coin", "input": "coin", "min": "100000000"},
    {"id": "leaders", "op": "rank", "from": "eligible", "by": [
      {"input": "coin", "direction": "desc"}
    ]},
    {"id": "invited", "op": "take", "from": "leaders", "count": "2"},
    {"id": "places", "op": "grant", "from": "invited", "phase": "early", "amount": "1", "cap": "2"}
  ]
}
```

The address beginning `0x11` ranks first. Both `0x22` and `0x33` meet the threshold exactly. The lower address wins the tie for second, even though it appears later in the file. The fourth account misses by one atomic unit. The grant awards two spots and leaves zero unused.

**Before approving a follow-up.** This example records the decision time and permits counting wins. A later count of entries or losses fails with `E_RECORD`. To count all qualifying holders as entrants, add `"population": "eligible"` to `decision` before the first approval. For an opt-in sale, name the actual signup table and select winners from it. Changing the roster changes the plan digest.

To invite everyone meeting the threshold, grant directly from `eligible` with enough capacity. To give larger holders better odds instead of a guaranteed place, replace `leaders` and `invited` with a `draw` named `invited` from `eligible` with `weights` set to `coin`, a seed and a count of two. The first draw has relative weights 250, 100 and 100. Winners receive one spot each. For a native coin, change the input asset to `{"kind":"native","decimals":"18"}` and express balances and the threshold in that coin’s atomic units.

## 2. Scope and conformance

Sections 2–10 and the [operations](OPERATIONS.md) and [identity](IDENTITY.md) annexes are normative except for marked examples and notes. The same rule applies to the optional 6529chain, external and inventory profiles listed under [Core and optional profiles](#core-and-optional-profiles). The references marked normative in section 12 apply where cited. The remaining material is informative. Specific annex requirements govern their respective input types and profiles.

The capitalized terms `MUST`, `MUST NOT`, `SHOULD`, `SHOULD NOT` and `MAY` use BCP 14 meanings. Tables and algorithms define requirements. Equivalent implementations `MAY` use different internal representations. This text governs if an accompanying schema, example or program disagrees.

### Roles

One party can perform several roles. State the role and exact draft or released version when claiming conformance.

| Role | Responsibility |
| --- | --- |
| Producer | `MUST` supply a valid plan. |
| Executor | `MUST` validate the complete plan and return the specified result or error offline. |
| Verifier | `MUST` independently execute the plan and compare its result with the published claim. |
| Issuer | Sets terms, obtains approval and follows the draw procedure in section 10 when applicable. |
| Accepting system | Verifies dispositions and enforces inventory and claim decisions against current state. |
| Reviewer | Checks computation and the evidence needed for each endorsement. |
| Publisher | Makes a plan and its evidence available under [section 9](#9-publishing-an-allocation). |

**Reader conformance.** A reader implements the Executor role. A core reader, including a Verifier that executes plans, `MUST` support the core plan rules and the `digest`, `commit-seeds` and `check-seeds` operations. An Executor alone need not issue verification reports. A claim of portable interface support also covers the command and batch rules for the declared roles and profiles in section 8.

**Responsibility for acceptance.** The issuer is the authority offering the allocation. The accepting system records approvals and enforces the issuer’s conditions at admission. A Verifier can report the scope of a replay with evidence still unchecked. A reviewer endorsing an external claim, including an independent draw, must perform the Verifier’s checks and inspect the relevant source and approval evidence. A report of matching computation alone gives no such endorsement. An issuer acting as Publisher has both sets of duties.

### Core and optional profiles

The **core** includes all EVM and off-chain inputs in [sections 5.1–5.3](#51-tables) and the operations and identity annexes except the external additions below. It includes every operation except `split` and supports `spot` output on an EVM destination. A core executor can therefore use token balances as selection criteria.

| Optional profile | Additional capabilities |
| --- | --- |
| [Asset output](#4-plan-and-accounting-unit) | The four EVM asset units and `split` where permitted |
| [6529chain](#54-native-6529chain-profile) | Native inputs, outputs and coin splits |
| [External](EXTERNAL.md) | Declared snapshots, external domains, rights and claims |
| [Shared inventory](INVENTORY.md) | Cross-plan validation, receipts, extensions and replacement reconciliation |

Profiles compose when a plan uses more than one. A checker must support all the component plans it evaluates. A reader encountering any recognized profile it lacks `MUST` report an unsupported profile and stop before execution. It `MUST NOT` convert units into spots. Unsupported capabilities and local operational limits are distinct from invalid plans.

### Profile selection and version policy

Janus 2.0 has one mandatory core, including time, records, decision rosters and identity. Optional capabilities are asset output, 6529chain, external and inventory. Declare each separately with the version. All combinations retain the core rules.

**Implementation targets.** For this draft, a full reader `SHOULD` handle at least a 10,000-row single-table spot plan with one exact grant and a 100-plan linear ancestry with one winner per plan. Publish actual tested sizes and any local limits. These targets impose no wire limit.

**Version boundaries.** Use `2.0-wd23` for every `janus` field on the original interface, including embedded results. WD23 through WD42 use the same document format. An earlier root version fails with E_VERSION. An earlier embedded result fails with E_SCHEMA. A different plan version inside a book gives E_PLAN.

**Conformance statements.** Identify the specification edition and the supported interfaces outside the documents. For this edition the identifiers are WD42 for the text, `2.0-wd23` for documents, revision 1 for verification reports and revision 1 for batch transport. These revisions name the existing section 8 rules. They add no fields, command arguments or negotiation step. A reader and caller agree on compatible interfaces before exchanging requests.

Preserve original bytes, versioned reader, approvals, evidence and receipts together. To import a decision from a different format, replay it under its original rules, then publish a new reviewed declaration with original digests, differences and fresh approval. Never relabel old bytes or present that declaration as a verified `2.0-wd23` parent. An imported roster requires its own evidenced `2.0-wd23` decision before it can support loss credit.

**Profile requirements.** Core includes ordinary EVM wallet tables and calendars. A native destination, native state input, native calendar network or native stock requires the 6529chain profile. An EVM asset award or EVM asset stock requires asset output. The shared inventory profile governs books and their receipts. An external destination or stock, a right, any declared snapshot, CSV import or deferred claim requires the external profile. This includes checking the address syntax of **all** declared snapshot domains and claim targets. A native claim target or a native domain on a declared register alone does not require native state support.

Apply these rules to each plan the reader reaches for execution. In link mode this includes the root and each reached parent. Merely indexing a candidate by digest requires no profile support. Checking the shape of an embedded result or a record’s optional `expectedUnit` does not require replaying its parent. The expectation alone activates no profile. Validate its unit shape even when the executor lacks the corresponding output profile.

## 3. Encoding and identifiers

Transport each document as `application/json`. Accept a single RFC 8259 JSON value in UTF-8 without a byte order mark. Reject duplicate member names after escape decoding, invalid UTF-8, unpaired surrogates and trailing non-whitespace data. Detect duplicates before creating an object map. For instance, `"id"` and `"\u0069d"` are the same name.

Limit JSON documents to 128 simultaneously open arrays and objects. A root container counts as one. Scalars add no depth. Ignore delimiters inside strings. Exceeding the limit gives `E_JSON` at document parsing, including for an otherwise invalid shape. Apply the same bound to publications, parent candidates and journals with the usual contextual handling of parse errors. The batch transport array and non-JSON imports are outside this count.

All objects are closed. Only fields specified for the chosen variant are permitted. Fields are required unless marked optional. Arrays are nonempty except input `rows`, `mapping` (empty permitted structurally, coverage checked at `E_MAP`) and result `allocations`. The operations annex also permits empty `delivery`, `deliveries`, `entered`, history and binding `changes`, inventory `evidence` and `closing`, replacement `awards` and matching `rows`. Claim journals and receipts also allow empty `claims`, `routes` and `unclaimed`. A carry report permits `outstanding: []` when no unclaimed rows remain. Section 8 defines the separate rules for verification report arrays. JSON numbers and `null` are forbidden in the documents used for allocation, inventory and claims. Section 8 specifies two integer counters in verification reports. Compare strings exactly after decoding, without case folding or Unicode normalization. All patterns below match the entire string with ASCII character classes.

| Type | Rule |
|---|---|
| ID | `[a-z][a-z0-9_-]{0,63}` |
| Text | String of one or more Unicode scalar values |
| Uint | Decimal string `0` or `[1-9][0-9]*`, 0 through 2²⁵⁶ − 1 |
| Signed | Uint or a minus sign followed by a positive Uint. Negative zero is invalid. |
| Chain | Positive Uint EIP-155 chain ID or `6529:` followed by the 64 lowercase hexadecimal digits of the network ID, or an [external domain](EXTERNAL.md) |
| Address | On EVM networks, `0x` then 40 lowercase hexadecimal digits, excluding the all-zero address. On 6529chain, a principal for recipients and metrics or a wallet for raw assets ([section 5.4](#54-native-6529chain-profile)). External domains use scoped aliases. |
| Digest or seed | 64 lowercase hexadecimal digits without a prefix |
| Block hash | `0x` followed by 64 lowercase hexadecimal digits |

Compare IDs and addresses in ascending unsigned ASCII byte order unless specified otherwise. Compare Uints and Signed values by numeric value. Use exact integer arithmetic even for intermediate products wider than 256 bits. An importer `MAY` normalize checksummed addresses and human-readable quantities before producing the plan. It `MUST` detect resulting duplicate keys and `MUST NOT` round quantities silently.

For all purposes, including candidate lookup, a parsed document containing JSON numbers or null has no Janus digest. Reject a requested pin as integrity. Without a publication pin, compare such a publication as unequal and omit `suppliedHash`. Apply this rule recursively before comparing values. JSON numbers such as `0` and `1.0` never equal Boolean `false` and `true`, even in a language that equates those values.

All other parsed values have a digest even if validation later fails. Compute it as SHA-256 of its UTF-8 RFC 8785 canonical serialization, encoded as a Digest. Canonicalization recursively sorts object names by UTF-16 code units, preserves arrays, and adds no final newline. Hash the submitted data before grouping or sorting rows for execution. Reordering a set changes the plan digest even when all allocations agree. An object `MUST NOT` contain its own digest.

## 4. Plan and accounting unit

| Field | Meaning |
|---|---|
| `janus` | Exact string `"2.0-wd23"` |
| `id` | ID chosen by the author. Use the digest to distinguish revisions. |
| `chain` | Output Chain, also the default domain for rows without a snapshot |
| `unit` | One output unit object for the entire plan |
| `perRecipient` | Optional Uint ceiling for each final recipient across all grants and phases |
| `delivery` | Optional subject-to-wallet array, defined in the operations annex |
| `budget` | Uint limit across all phases, required for assets and rights, optional for spots |
| `inputs` | Array of input objects |
| `groups` | Optional ID of a `groups` input for current tables |
| `decision` | Optional time with an optional entry commitment |
| `successor` | Optional ID of a groups input used only after historical attribution under [Identity section 3](IDENTITY.md#3-earlier-rounds-and-linked-awards) |
| `steps` | Ordered array of steps, including at least one `grant` or `split` |
| `claim` | Optional [deferred claim policy](EXTERNAL.md#4-deferred-claims) |

### Decision time and entrant roster

A plan `MAY` give a decision position such as `{"at":"100","index":"0"}`. Both fields are required Uint strings. They give the Unix second and position within that second. A time alone makes no entry claim. A standalone plan can omit the decision. Before admitting an active plan to a book, require its own decision under [Inventory section 3](INVENTORY.md#3-replay-and-debit). Adding a decision later changes the digest and cannot repair an approved plan in place.

Add `population` only to commit to an entrant roster. For example, `{"at":"100","index":"0","population":"eligible"}` names a sequence in the completed plan. An unknown or non-sequence ID gives `E_REF`, as does a record’s `historicalGroups` or a plan’s `successor` reference to anything other than a `groups` input.

The roster includes everyone who entered and every award recipient across phases, after original mapping and grouping. For an approved signup use a named set or list with evidence. A publisher `MUST` freeze the definition, cutoff and roster evidence before selecting winners. A winner list alone cannot establish that no one lost. Reviewers `SHOULD` flag a population naming a grant or split step because only winners appear there. Replay cannot prove completeness.

**Decision order.** The decision takes effect at the stated (at, index). Its second must be at least every supplied `blockTime`, every declared snapshot second and every history end in this plan. Its pair must be strictly later than every record's (at, effective index), including unused inputs on any network. Compare numerically, second first, using zero for a missing index. The issuer must supply a common order for events in a shared second. Violations give E_SCHEMA. Do not infer time from block heights, roots or the end of a calendar's coverage.

When a record cites a parent without a decision, apply these same bounds to the position asserted for that parent, using all the parent's inputs and the [shared times](#consistency-across-observations) for their blocks. If the parent declares a claim window, the asserted second MUST also be at or before `claim.opens`. Equality is valid for every index. This upper bound applies even when the child omits the index. Check this at the graph decision pass in books and verified ancestry, after binding checks. Failure gives E_RECORD. A standalone child cannot perform this check. A parent with a decision already binds the position through its result.

### Award units

The unit’s `kind` selects its exact remaining fields. Both `spot` and `right` apply to every destination. Other units in this table require an EVM destination. See [section 5.4](#54-native-6529chain-profile) for 6529chain assets.

| Kind | Additional fields | One unit |
|---|---|---|
| `spot` | `id` ID | One use of this named right in the awarded phase |
| `right` | `id` ID | One unit of a named entitlement under the [external profile](EXTERNAL.md) |
| `native` | `decimals` | One atomic unit of the chain’s native currency |
| `erc20` | `contract` Address, `decimals` | One atomic unit of that token |
| `erc721` | `contract` Address, `tokenId` Uint | A single numbered token. Budget at most one. |
| `erc1155` | `contract` Address, `tokenId` Uint | One copy of that edition |

`decimals` is a Uint up to 255. It declares a display scale of 10 raised to that exponent. For ERC-20, the publisher supplies it even if the contract omits this metadata. Readers `MUST` preserve atomic values without querying a contract or assuming a default scale. Asset identity consists of chain, kind, contract and token ID where present. A wrapped coin has its own identity. Token ID zero is valid.

A phase is an ID on an award step. Phases partition reporting. They imply no priority, schedule, price or eligibility. Use separate plans for separate rights or assets. Each plan accounts for its own budget. To claim shared inventory compliance, include all competing plans in the [same book](INVENTORY.md) or account for prior commitments in its opening balance. An ERC-721 award consumes a unique ID. A right to mint does not identify a particular unique token.

## 5. Inputs, accounts and grouping

[History and record inputs](OPERATIONS.md) and [binding calendars](IDENTITY.md) have their own shapes. Each input in [section 5.1](#51-tables) has `id` (ID), `kind`, `source` (Text identifying the origin) and `rows` (array). `method` is Text, required for `scores` and `groups` and optional otherwise. It describes how the author constructed the table. Inputs `MAY` include a `snapshot`. For `balances` and `holdings`, both `snapshot` and `asset` are required. No other table in section 5.1 permits `asset`. A [structured history](OPERATIONS.md#asset-histories) has separate rules. Section 5.2 governs the conditional `mapping` field.

### 5.1. Tables

| Kind | Each row | Raw key | Meaning |
|---|---|---|---|
| `set` | Address string | Address | Unordered membership |
| `list` | Address string | Address | Deliberate priority, first row first |
| `scores` | `{address,value}` | `address` | Nonnegative Uint score |
| `balances` | `{address,value}` | `address` | Positive Uint balance |
| `holdings` | `{address,tokenId,quantity}` | See below | Uint ID, positive Uint copies |
| `groups` | `{address,representative}` | `address` | One address assigned to another |

All address fields are Address values. Keys `MUST` be unique within each raw table. An explicit empty table is valid. Absence of a row never supplies an implicit numeric zero. A zero score requires an explicit row. A missing holder is outside that table’s membership.

A `balances` or `coin6529` table `MAY` also include `walletMin`, a Uint minimum in atomic units. Check raw keys and mapping coverage for every submitted row first. Discard rows strictly below this minimum before mapping or grouping. With no minimum, keep every row. To apply a minimum after consolidation, use a `filter` step on the resulting numeric table. A recipient without a surviving row is absent. In particular, a plan can check a threshold per wallet, per principal, or both. The [worked examples](6529CHAIN.md) compare these outcomes.

A `balances` asset has the exact `native` or `erc20` unit shape. A `holdings` asset contains only `kind` (`erc721` or `erc1155`) and `contract` (Address). ERC-721 requires `quantity` equal to `"1"` and a unique `tokenId` across the table. ERC-1155 requires a unique pair of `address` and `tokenId`. Two rows in different tables can describe different snapshots of the same asset. No step silently merges tables.

### 5.2. Snapshot and cross-chain selection

For `set`, `list` and `scores`, a [declared source](EXTERNAL.md#2-declared-sources-and-sso) is an alternative to a block snapshot. A block snapshot contains `chain` (EVM Chain), `number` (Uint block height), `hash` (Block hash) and optionally `blockTime` (Uint Unix second). It identifies the state at the end of that block. Each table has its own cutoff. A reference to a score table always reads that supplied table. No ownership snapshot, system date, cache or later upload can replace it.

Use the source chain from `snapshot` or native `state` when present, otherwise the output chain. Group tables `MUST` use the output chain. Require `mapping` exactly when the source and destination chains differ **or** the input is `coin6529` or `nft6529`. Omit it in all other cases.

A mapping is an array of `{address,recipient}` pairs. Raw rows and `mapping.address` use the source account form. `mapping.recipient`, groups and results use the destination recipient form. Require one entry per distinct raw source address, with no duplicate or extra source keys. An empty table with required mapping needs an empty array. Even an identical destination byte string needs an explicit entry when mapping is required.

This permits several sources in one plan. For example, a holder on chain 10 and a holder on chain 1 can compete for spots on chain 1. The first table needs an explicit mapping to chain 1. That mapping nominates a recipient for calculation. It provides no authorization to move assets. A contract at identical addresses on two networks can have different controllers.

#### Consistency across observations

A `groups` table declares the issuer’s attribution policy. Two policies can assign the same wallet to different representatives even with the same snapshot. Readers compare raw observations and the source mappings specified below, without imposing equality on those policy choices. Publish the authority, effective time, evidence digest and derivation of each grouping separately when the table cannot encode them. Check the evidence before relying on either choice.

An EVM block snapshot or native state can include `blockTime`. It records the source block’s timestamp. A source reviewer must verify that timestamp independently. It sets a lower bound on the plan’s decision and claim opening, including for unused inputs. Omission supplies no bound. Declared external snapshots use only their existing `at` field.

At the same EVM chain and block number, or native network and height, compare all supplied times. Ignore omissions. Apply the single known time to **every** plan observing that block in the comparison scope. Require each such plan’s own decision second and claim opening, when present, to be at least that time. Include unused tables. Conflicting times or a violation of this inherited bound give `E_BINDING`. A violation on a table that supplies the time in its own plan still gives `E_SCHEMA` first. Distinct heights need no comparison of times.

**Asserted positions.** After the binding pass, apply the same shared times to each record that cites a reachable parent without a `decision`. The asserted second `record.at` must be at least the latest known block time across that parent’s inputs. Equality passes at every index. A violation gives `E_RECORD` in the graph decision pass. This applies to every record in a book or verified ancestry, even when a different branch supplies the time. Ignore unused parent candidates outside the reachable graph. This check neither creates a decision in the parent nor commits an entrant roster.

For example, a parent reads block 100 without a timestamp. A child supplies second 8 for that block and cites the parent at second 3. The linked graph fails with `E_RECORD`. If the parent itself declares a decision at 3, the inherited bound fails earlier with `E_BINDING`.

Every EVM snapshot at one (chain, number) `MUST` have the same hash. Every native state at one (chain, height) `MUST` have the same root. Compare even unmapped, empty and unused tables, independently of destination, asset and rules label. Declared snapshots have no block identity. Exclude them only from the height and root comparison. For their mappings use the declaration key in [External section 2](EXTERNAL.md#2-declared-sources-and-sso) across the same complete graph. A conflict gives `E_BINDING` in the ordinary binding pass. Apply this rule and the following mapped-table check across the entire reachable graph for ancestry and all evidence and active plans of a book. Compare mapped recipients only within the same destination. A fork or correction requires separate evidence and reconciliation outside this graph.

**Overlapping observations.** In the same binding pass and with the same scope, compare these facts across all input tables at one EVM or native view. Compare the raw rows before thresholds, mappings, grouping or filtering. The check includes unused tables and spans destinations. Different values for one key give E_BINDING. Missing rows assert nothing. A missing owner's row cannot cancel an explicit observation.

| Input | Key within this view | Required agreement |
| --- | --- | --- |
| balances | Asset kind and contract when present | Decimals, even for empty tables. Also value per wallet. |
| holdings, ERC-721 | Contract and token ID | Owner wallet |
| holdings, ERC-1155 | Contract, token ID and wallet | Quantity |
| coin6529 | Asset ID | Decimals, even for empty tables. Also value per wallet. |
| nft6529 | Work and class | Pooled or numbered mode for nonempty tables. For pooled compare quantity per wallet. For numbered compare owner per serial. |
| metric6529 | Metric and category if present | One shared `tdhDay` across all TDH and level tables at this view, including empty tables. Require the same value per principal within each metric. A different rules label does not distinguish facts. |

**Display scales.** Within a plan, across all active and evidence plans in a book and across the entire reachable graph in link mode, check display scales. Compare all `balances` and `coin6529` inputs, structured asset histories and the output unit. For one chain and currency require one decimals value, even across different snapshots, empty tables and unused inputs. Use the source snapshot chain for balances, state chain for native issuer coins, history network for histories and destination chain for the output. Compare native currency by chain, ERC-20 by chain and contract, and coin6529 by chain and assetId. A conflict gives `E_BINDING`. Check this rule before book accounting. Inventory retains its own unit checks across plans.

Compare within each table kind. Scores, lists, sets, histories and declared registers do not assert these snapshot facts. For example, an issuer can assign one wallet an art score of 1 and a music score of 2 at the same block. Do not compare the scores as a shared observation, even across plans. Still check the block hash and any block time. Different block hashes at the same height on the same chain give `E_BINDING`. Compare [structured asset histories](OPERATIONS.md#asset-histories) separately in the same graph scope. The separate mapping checks and the [CSV consistency rule](EXTERNAL.md#2-declared-sources-and-sso) still apply. Check the underlying evidence for truth and completeness.

Mapped tables at the same source view `MUST` agree on the destination of each raw account, including rows later discarded by a wallet minimum. For EVM use the tuple of chain, number and hash. For 6529chain use chain, height and state root. A discrepancy is `E_BINDING`. Different views can have different bindings. Verify the view itself separately. A binding check alone cannot establish which principal controlled a wallet.

### 5.3. From account to recipient

Apply the account-to-recipient function once per raw current table row. For records use [historical attribution](IDENTITY.md#3-earlier-rounds-and-linked-awards) instead. Treat the mapping and group rows as dictionaries indexed by their source keys. Only the selected `groups` table applies here. The successor lookup is separate. In every group table, a representative `MUST NOT` also be a source key in that table. This excludes self-links, chains and cycles.

```
recipient(table, address):
    r = table.mapping[address].recipient if mapping is present else address
    if plan.groups exists and r is a key in inputs[plan.groups]:
        return inputs[plan.groups][r].representative
    return r
```

Collapse repeated resulting recipients in sets. In lists keep their first occurrence. Sum scores and balances by recipient using exact addition. For holdings, retain every original quantity and its token ID under the resulting recipient until measurement. Grouping precedes thresholds, ranking, draws and awards. Thus balances of 60 and 40 tokens grouped together meet a 100-token minimum. For a rubric scored once per group, the recommendation is one score per representative to avoid double counting.

The output recipient is the selection subject after these transformations. A delegate authorized to exercise the right is a separate role. Shared delegates do not establish a group.

### 5.4. Native 6529chain profile

The [normative annex](6529CHAIN.md) defines native state, rows, metrics and asset units. Native `state` pins `chain`, `height`, `root`, `at` set to `"finalized"` and `rules`. Encode a 6529chain principal as 64 lowercase hexadecimal digits without the `0x` prefix. Exclude the all-zero principal.

Native metric rows and all native destination recipients use principals. Raw native NFT and coin rows identify the **owner wallet** in the same nonzero `0x` plus 40 lowercase hexadecimal digit form as an EVM address. These two asset inputs `MUST` map each owner wallet to a destination recipient, even on the same network. Document the binding evidence and any unresolved owners. A native award is an entitlement of the principal. Settlement separately identifies an authorized destination wallet.

- `nft6529` works as `holdings` for one work and class. In `measure`, `tokenIds` selects serials. Pooled serial zero contributes one distinct ID regardless of quantity.
- `coin6529` works as `balances` for numeric and membership operations.
- `metric6529` works as `scores` with the signedness and scale of the declared metric. Distinct raw rows in one metric table `MUST NOT` resolve to the same recipient. The metrics are `tdh`, `nic`, `rep`, `category-rep` and `level`. Summing levels or reputation would change their meaning.

On a native destination `coin6529` and `nft6529` output require budgets. A coin supports proportional allocation. For example, a plan can select by category reputation, rank by TDH and award spots, or divide native coins according to positive holdings.

## 6. Ordered evaluation

Each step has an `id` (ID) and `op` (one of the names below) plus exactly the fields defined for its operation. Input and step IDs share a single namespace. The plan ID, unit ID and phase labels are independent of it. Each reference is an ID naming an input or a strictly earlier step of the required type. Evaluate all steps once, in array order, without mutating their sources. Check unused definitions and empty branches too.

Apply the input equivalences in [section 5.4](#54-native-6529chain-profile) throughout section 6. A **sequence** contains distinct recipients. `list` yields its preserved order. `set`, `scores` and `balances` yield ascending recipient order. Every step yields a sequence. A **numeric reference** names `scores`, `balances`, `measure`, their native equivalents or a numeric table in the [operations annex](OPERATIONS.md). Its sequence contains its numeric keys. Non-numeric operations return membership and order only, with additional reporting for matching and awards. Refer back to the numeric source when applying another criterion. Raw `holdings` and `groups` are neither sequences nor numeric references.

### 6.1. Measure holdings

`measure` takes `from` (holdings), `metric` (`copies`, `distinct` or `sets`), optional `tokenIds` (array of unique Uints) and optional `requireAll` (Boolean, allowed only with `tokenIds`, default false).

For `sets` require `tokenIds`, forbid `requireAll`, sum copies by recipient and requested ID, and return the minimum of those totals. Missing IDs count as zero. Omit zero results. Emit recipients in ascending order. This counts complete sets across the grouped wallets. For `copies` and `distinct` use the following rules.

Keep rows with an ID in `tokenIds`, or all rows when omitted. Keep only recipients with at least one retained row. If `requireAll` is true, further restrict to those holding every requested ID. For each survivor, sum retained quantities for `copies` or count distinct retained IDs for `distinct`. Return these values and ascending recipient order. Two grouped accounts with one copy of the same edition each contribute two copies and one distinct ID.

To rank complete-set holders by *all* copies, make a second measurement without `tokenIds`. Rank the first measurement’s recipients by the second measurement’s values.

### 6.2. Combine and filter

- `union` takes `sources`, an array of sequence references. Concatenate in the stated order, keeping each recipient’s first occurrence.
- `intersect` takes `sources`, an array of sequence references. Keep members of the first sequence present in every other source, preserving the first sequence’s order. A single source passes through unchanged.
- `exclude` takes `from` (sequence) and `remove` (array of sequence references). Preserve the order of `from` while removing every member present in any named sequence. Refer to an award step to exclude its actual winners.
- `filter` takes `from` (sequence), `input` (numeric reference), `min` (Signed) and optional `max` (Signed at least `min`). Preserve recipients with values at least `min` and, when given, at most `max`, in source order.

For `filter`, `rank`, weighted `draw`, `grant` with `quantities` and `split`, every referenced numeric table `MUST` contain every candidate in `from`, even for secondary criteria or zero targets. Extra keys have no effect. Repeating a sequence reference in an array or a rank criterion is permitted.

**Membership before measurement.** A register can include people who own no tokens. A balance table contains only positive balances. To apply a minimum holding to registered holders, first compute `{"id":"holders","op":"intersect","sources":["register","coin"]}` and then filter `holders` against `coin`. Filtering the entire register directly requires a balance for every registered account. Use the direct filter when the issuer requires a measurement for every registered account. An absent reputation score remains unknown unless the issuer explicitly supplies a score.

### 6.3. Order and take

**Issuer guidance (informative).** When reporting a selection to its issuer, flag an address tie that crosses a selection boundary and a `take` that selects part of a plain unordered set. Explain that deterministic address order can decide an award. A declared `list` supplies its own priority. Preserve relative order through subsequence operations, including positive recipients of a `grant` or `split`. In a `union`, distinguish the declared order of sources from order within a source. Check the provenance of the two recipients across the cutoff. When a split remainder, a partial round or a matching choice depends on address priority, identify the affected step for the issuer. Keep these diagnostics outside the canonical result and required verification fields.

`rank` takes `from` (sequence) and `by` (array of objects with `input`, a numeric reference, and `direction`, either `asc` or `desc`). Compare numeric values using the first criterion, then the second on equality, continuing until they differ. After a complete tie, the lower recipient address wins by default. Optional `tieSeed` replaces this final comparison with the seeded order in the [operations annex](OPERATIONS.md). Input order never breaks a rank tie.

`take` requires `from` (sequence) and exactly one of `count` (Uint), `bps` (Uint up to 10000) or `remaining: true`. The last form requires a plan budget and uses the unspent output units as the count. Return the first K recipients. For N candidates, K equals the smaller of count and N, or the floor of N × bps / 10000. A zero target gives an empty sequence. Applying `take` to an unordered set therefore selects the lowest addresses.

*Example.* An earlier grant awarded A. From the ordered list A, B, C, take two then exclude that grant to obtain B alone. Exclude it first then take two to obtain B and C. This placement controls replacement. No capacity moves automatically between phases.

### 6.4. Draw without replacement

Reusing the seed and step ID with the same candidates, weights and count repeats the draw. Changing the plan ID alone does not change the draw. Choose and commit the seed procedure before selection.

`draw` takes `from` (sequence), `seed` (seed string), exactly one of `count` or `bps` as in `take`, and optional `weights` (numeric reference). Compute K as above. Assign each candidate its referenced positive weight, or one when `weights` is absent. Validate the initial sum even for K equal to zero. For both draw and split, after checking missing and nonpositive weights, the sum over the original candidates `MUST` fit Uint (maximum 2²⁵⁶ − 1). Otherwise return `E_OVERFLOW` before sampling, rounding or removing recipients. The empty sum is zero. Sort candidates by ascending address regardless of prior order.

```
remaining = sorted candidates with weights
c = 0
winners = []
while length(winners) < K:
    W = sum of remaining weights
    message = "janus:2:draw:" + seed + ":" + step.id + ":" + decimal(c)
    x = unsigned_big_endian_integer(SHA256(ASCII(message)))
    c = c + 1
    if x >= floor(2^256 / W) * W:
        continue
    t = x mod W
    r = first remaining recipient with cumulative weight strictly above t
    append r to winners
    remove r and its full weight, preserving remaining order
return winners
```

Use the literal seed characters, unpadded decimal counter and no trailing newline. The counter resets per step. The rejection interval avoids a bias from taking a remainder of an uneven range. A selected recipient wins at most once in this draw. The award step determines how much they receive.

*Example.* With A < B < C, step `pick`, 64 zero characters as seed and count three, the uniform order is C, B, A. With weights 1, 2, 4 it is C, A, B. Weights 2²⁵⁴, 1, 2²⁵⁵ produce A, C, B with attempts 1 and 2 rejected, counting from zero.

### 6.5. Grant and split

Both operations take `from` (sequence), `phase` (ID) and `cap` (Uint in output units). The cap applies to this step alone. Each returns the recipients awarded a positive amount in `from` order. Record each amount against its phase and recipient. Repeated awards **add**, including within one phase. Authors who want a single award across steps `MUST` exclude previous winners explicitly or combine memberships before granting.

`grant` requires exactly one of `amount` (constant positive Uint) and `quantities` (numeric reference, one nonnegative amount per candidate). Without `rounds` set to true, assign the requested amounts exactly. Fail if the total exceeds the step cap or plan budget or any recipient exceeds `perRecipient`. The [operations annex](OPERATIONS.md) specifies round allocation, which can fill only part of a request.

`split` also requires `weights` (numeric reference). Only `native`, `erc20` and `coin6529` output support `split`. Apply the [capped redistribution rule](OPERATIONS.md) first if `perRecipient` is present. Without a declared ceiling, distribute the full cap when candidates exist. Never use Uint maximum as an implicit personal ceiling or clip shares against the remaining budget. A cumulative sum above Uint gives E_OVERFLOW before E_BUDGET. Distribute the residual cap among active candidates by largest remainder. Every candidate needs a positive weight even for a zero cap. Apply the initial Uint weight sum check in [section 6.4](#64-draw-without-replacement) even for zero cap or zero personal room. An empty sequence awards nothing and leaves the full cap unused. For a nonempty sequence use exact integer division.

```
W = sum of candidate weights
for each recipient r:
    q[r], remainder[r] = divmod(cap * weight[r], W)
left = cap - sum(q)
order = recipients by decreasing remainder then increasing address
for each r among the first left entries of order:
    q[r] = q[r] + 1
award each positive q[r]
```

Only actual awards consume the plan budget. Empty capacity is neither reserved nor automatically granted. After each award step, fail if cumulative awards exceed the budget when supplied. Every plan’s total awards must fit in a Uint even without a budget.

*Example.* This complete plan divides ten atomic units among three equally weighted recipients. The first receives four and the others receive three each. There is no wallet connection or payment instruction.

```json
{
  "janus": "2.0-wd23",
  "id": "pool",
  "chain": "1",
  "unit": {
    "kind": "erc20",
    "contract": "0x9999999999999999999999999999999999999999",
    "decimals": "6"
  },
  "budget": "10",
  "inputs": [{
    "id": "points",
    "kind": "scores",
    "source": "Example jury register",
    "method": "One point per finalist",
    "rows": [
      {"address": "0x1111111111111111111111111111111111111111", "value": "1"},
      {"address": "0x2222222222222222222222222222222222222222", "value": "1"},
      {"address": "0x3333333333333333333333333333333333333333", "value": "1"}
    ]
  }],
  "steps": [
    {"id": "prize", "op": "split", "from": "points", "phase": "final", "cap": "10", "weights": "points"}
  ]
}
```

## 7. Results and failures

### Successful allocation

A success object has five mandatory fields. The final three fields are conditional.

| Field | Value |
|---|---|
| `janus` | `"2.0-wd23"` |
| `chain` | The plan’s destination chain |
| `planHash` | Digest of the entire plan |
| `allocations` | Array of `{phase,recipient,amount}` sorted by phase ID then recipient Address, both ascending. One row per pair, positive Uint sum. |
| `grants` | Array of `{id,awarded,unused}` in step order, one row per grant or split even when empty. Use the step ID, Uint total awarded by that step, and Uint difference between cap and awarded. |
| `matches` | Required exactly when there are `match` steps. One report per such step in execution order. |
| `decision` | Required exactly when the plan declares a decision. Copy `at` and `index`. Include `entered` exactly when the decision has a population. Use the named sequence sorted by ascending address. An empty array commits to zero entrants. |
| `deliveries` | Required exactly when the plan declares `delivery`. Include winners only. |

The sum of `allocations` amounts `MUST` equal the sum of `grants` awards. Compute remaining plan budget by subtracting that sum from the budget when given. Adding the unused amounts of individual grants can give a different figure. Keep result digests, implementation versions, times and diagnostics outside the result.

### Error precedence

A rejected plan returns only `{"error":"CODE"}` using the first applicable code. Return no partial result. Apply the following static checks across the whole plan in table order before executing any step.

| Code | Condition |
|---|---|
| `E_JSON` | Transport or JSON parsing failure under [section 3](#3-encoding-and-identifiers), including duplicate member names |
| `E_VERSION` | Root object has a `janus` member other than the exact string `"2.0-wd23"` |
| `E_SCHEMA` | Any remaining shape, variant, syntax or scalar constraint failure, including missing version, forbidden mapping, invalid quantity or reversed filter bounds |
| `E_ID` | Repeated input or step ID across the shared namespace |
| `E_REF` | Unknown, forward or mistyped reference, no award operation, split on an incompatible unit or access to a required undeclared budget or ceiling |
| `E_DUPLICATE` | Duplicate raw row key, mapping source, delivery subject, `tokenIds` entry, breadth or portfolio reference, or match group reference |
| `E_MAP` | Mapping domain differs from the distinct source addresses |
| `E_TIMELINE` | Missing or incompatible binding coverage, ambiguous calendars or unbound entrants as defined in the identity annex |
| `E_BINDING` | Conflicting CSV rows, calendars, scales, asset histories, hashes, roots, times, raw facts or mappings under section 5.2, including an inherited block time after a decision or claim opening |
| `E_GROUP` | Representative is also a group source key, native metric recipients collide or a dated subject would be regrouped |
| `E_RECORD` | Inconsistent linked result, ordinary record on the wrong chain, entrant set, repeated decision ([section 3](IDENTITY.md#3-earlier-rounds-and-linked-awards)) or round ordering |
| `E_PORTFOLIO` | Same asset counted twice in one portfolio |
| `E_OVERFLOW` | A grouped balance or score input exceeds Uint. Check history aggregates only at the consuming time step. |

Then stop at the first failing step in execution order. For several failures in that step use this precedence.

1. `E_MISSING` for a candidate without a required numeric value.
2. `E_WEIGHT` for a nonpositive candidate weight.
3. `E_DOMAIN` for an undefined calculation or negative requested award.
4. `E_OVERFLOW` for an out-of-range computed value, measurement, aggregate history balance, weight sum, step total or cumulative awards.
5. `E_CAP` for a grant above its cap.
6. `E_BUDGET` for cumulative awards above the plan budget.
7. `E_LIMIT` for a personal ceiling breach by an exact grant.

Only after all steps succeed, reject an incomplete declared delivery table with `E_DELIVERY`. Then reject any winner outside a declared population with `E_RECORD`.

A tool `SHOULD` give the affected step, an RFC 6901 pointer and a human explanation separately. A reader unable to finish because of a resource limit `MUST` report an incomplete run. It `MUST NOT` report rejection or a successful empty allocation.

## 8. Reproduction and proof

A verifier of a valid plan `MUST` bind its report to the plan digest and, for a successful result, the result digest. Check any expected digests before relying on supplied documents. Compare the entire canonical result with the independently computed one, including accounting and order. Report an integrity failure, an execution disagreement and unavailable data separately. A match means the rules reproduced the supplied result.

Report source review independently for each input. Use **unchecked**, **unavailable**, **partial**, **matched within scope** or **contradicted**. A positive claim `MUST` identify the reviewer, scope, method and evidence. Checking the listed holders establishes facts about those rows. A claim of completeness also requires explaining enumeration and checking for omissions. ERC-721 permits initial allocations without transfer events during contract creation. An event scan alone can miss such owners.

Report execution separately from comparison and historical verification. A rejection `MUST` preserve its error code. A verifier comparing a published rejection `MUST` compare the entire error object. A matching negative test never makes a plan valid. A valid local replay alone makes no claim about ancestry. Report conflicting decision evidence separately from an unavailable parent or mismatched result. For a link check identify the verified parent digests. Report the scope of evidence checked, including which input sources remain unchecked.

### Verification options

Readers `MUST NOT` silently ignore a requested digest. Check argument count, option names, multiplicity and applicability before opening files, including ordinary execution and import commands. Reject options outside verification and extra or missing arguments. An option token cannot serve as a value. A reader-specific flag cannot interrupt an option and its value. An unsupported option, missing option value, repeated option (even if identical) or incompatible mode gives `usage` with `ok` false. Treat supplied pin values as literal strings. A wrong value gives integrity when its check is reached.

For the command-line interface, use `--plan-hash` and `--result-hash` for plan comparisons and links-only checks, `--book-hash` and `--receipt-hash` for books, and `--plan-hash`, `--result-hash`, `--journal-hash` and `--receipt-hash` for claims. Use each option at most once, after the documents and before any `--links`. For replacement pins see [Inventory section 8](INVENTORY.md#8-verifying-a-replacement-report). Only plan verification accepts `--links` followed by zero or more parent paths. Treat any option token beginning with two hyphens in the path list as usage. A result path can be omitted only for a links-only check. For `verify`, require the result path, the `--links` option or both. Supplying only pins after the plan path gives `usage` before file access, even if the pins match. Return `linked` only after completing the requested ancestry check without a supplied result. A successful comparison with a supplied result returns `matched`. CLI adapters can name the commands differently.

### Portable command interface

Readers use these command names and argument positions for interoperability. Uppercase document arguments denote paths. `KIND`, `CHAIN`, `ID`, `DIGEST` and `EVENT_AT` are literal strings. `PINS` denotes the [verification options](#verification-options). The brackets indicate optional arguments. A parent list can be empty. The individual operations below and in the annexes define their response objects.

```text
plan PLAN
digest FILE
commit-seeds PLAN
book BOOK
extend OLD_BOOK NEW_BOOK
replace OLD_BOOK NEW_BOOK [JOURNAL ...]
carry BOOK PLAN JOURNAL
verify-replacement OLD_BOOK NEW_BOOK REPORT [JOURNAL ...] [PINS]
check-seeds PLAN DIGEST [EVENT_AT]
csv KIND CHAIN CSV
check-csv PLAN ID CSV
claims PLAN JOURNAL
extend-claims PLAN OLD_JOURNAL NEW_JOURNAL
verify PLAN RESULT [PINS] [--links PARENT ...]
verify PLAN [PINS] --links [PARENT ...]
verify-book BOOK RECEIPT [PINS]
verify-claims PLAN JOURNAL RECEIPT [PINS]
batch
```

Core readers `MUST` support `digest FILE`. Apply the JSON transport rules in section 3. Return `{"error":"E_JSON"}` on a parse failure and `{"error":"E_DIGEST"}` for a parsed value containing any number or null, including at the root. Otherwise return exactly `{"digest":"…"}` with the canonical digest from section 3, including for strings and Booleans. This command does no schema validation, version check or execution. It does not hash raw file bytes.

### Batch transport

**8.1. Framing.** In `batch` mode, read one UTF-8 JSON array per line. Each line names one command followed by its arguments, omitting the executable. Write one compact JSON object per line in the same order. For example, `["plan","sale.json"]` executes a plan.

**8.2. Decoding.** Decode the entire line before recognizing the command. Apply the UTF-8, JSON syntax, duplicate name and Unicode rules of section 3. Reject a byte order mark, an unpaired surrogate, duplicate object names after decoding, trailing data, `NaN`, `Infinity` and `-Infinity`. A decoding failure gives exactly `{"ok":false,"status":"usage"}`, even if the line begins with a known command. A blank line gives the same response.

The 128-container document limit, digest rules and schema checks do not apply to the line or any value inside it. Validate the syntax of a JSON number without requiring conversion to a machine number. A 5,000-digit integer and `1e9999` are valid JSON numbers. A decoder can discard their values after parsing. A resource limit that prevents decoding gives `{"ok":false,"status":"limit"}`. Continue with the next line.

**8.3. Arguments.** Require a nonempty array of strings. A non-array, an empty array, an unknown command or a non-string command gives exactly `{"ok":false,"status":"usage"}`. Check argument types before file access. If the decoded array starts with `verify`, `verify-book`, `verify-claims` or `verify-replacement`, preserve that command’s [review scope](#review-scope) even when a later argument has the wrong type. Return `usage` with `ok` false, an empty `sources` array and every applicable scope field set to `unchecked`. For example, `["verify",7]` gives `{"ok":false,"status":"usage","sources":[],"authority":"unchecked","settlement":"unchecked"}`. The same response applies when the second element is a valid JSON number of 5,000 digits or an empty array inside 127 more arrays. For other commands a non-string argument gives exactly `{"ok":false,"status":"usage"}`.

**8.4. Completion.** For single commands exit zero only for successful execution or verification. Emit one JSON response per batch request. A rejected request or usage error must not interrupt subsequent batch requests. A batch can exit zero after emitting all responses. An unexpected implementation exception gives no verdict. Report it separately as a reader failure or stop the process with a nonzero exit. Reserve `limit` for an actual resource limit.

### Verification reports

**8.5.** Every plan, book and claim verification report contains Boolean `ok` and a `status` from the table. Only a successful match or a successful links-only check gives true. Keep implementation diagnostics separate from wire results. Additional report fields are allowed. The following order resolves multiple faults. Stop at the first decisive failure.

| Order | Action | Failure or output |
| --- | --- | --- |
| 1 | Validate the command and options. | `usage` before any file access |
| 2 | Open the primary input, the plan for claims. Apply its document pin if supplied. | Unreadable gives `unavailable`. A wrong or uncomputable pin gives `integrity`. An unpinned parse failure rejects with E_JSON. |
| 3 | Execute in document order. Open secondary inputs only when consumed, including in imports and extensions. | For claims, execute the plan, check any result pin on success, require a claim policy, then open, pin and evaluate the journal. |
| 4 | If comparing, open the publication even after an execution rejection. Check its pin. | Unreadable gives `unavailable`. Malformed JSON or wrong pin gives `integrity`. Keep any execution rejection code in `error` with that failure status. Omit `comparison` on publication failure. |
| 5 | Compare the whole canonical publication with the computed result or error. | Include `comparison` equal to `matched` or `disagreement`. On disagreement include `suppliedHash` for a canonically representable publication. Complete this digest before reporting disagreement. A limit during that calculation gives `limit` without `comparison` or `suppliedHash`. |
| 6 | Report the execution outcome and applicable hashes. | Rejection gives `rejected` with `error` even if the publication agrees. A successful execution with unequal publication gives `disagreement`. |
| 7 | Check ancestry only after a successful match or a successful links-only execution. | A links-only request omits comparison. Check any result pin against the computed digest before traversal. A mismatch gives `integrity`. Execution rejection takes precedence over this pin. |

#### Computed digests

**8.6.** A verifier records the digests it computes during successful execution. Include each digest listed for the report type.

| Report | Required digests |
| --- | --- |
| Plan | `planHash`, `resultHash` |
| Book | `bookHash`, `receiptHash` |
| Claim | `planHash`, `resultHash`, `journalHash`, `receiptHash` |

For claims, `resultHash` identifies the underlying allocation. Keep these computed hashes even when publication access, parsing or pinning fails. Prepare each digest group together. The plan and result form one group. The book and its receipt, or the journal and its receipt, form the next applicable group. A limit before a group is complete omits that group. Preserve all completed groups on any later failure, including a limit during journal processing or publication comparison. As soon as the underlying claim plan succeeds include its `planHash` and `resultHash`, even if the result pin fails or the journal is unavailable or rejected. Never label an invalid wire document as a successful output. Links-only success gives `linked` with `planHash` and `resultHash`.

For comparisons a result pin names the published plan result. A receipt pin names the published book or claim receipt.

#### Replaying parent plans

**8.7.** In link mode use the supplied files as a pool indexed by computed digest. Index only objects that have a digest under section 3. Ignore missing, unreadable, malformed, duplicate and irrelevant candidates, including documents containing JSON numbers or null.

Visit every record edge in input order, depth first, including unused inputs. For each edge check for a cycle, find the parent, check its profiles, replay it and compare the whole embedded result **before** descending into the parent. On every edge with `expectedUnit`, compare the entire unit object with the parent plan’s `unit` at this same point, before descending. A cycle, rejected parent, result mismatch or unit mismatch gives `disagreement`.

Skip a candidate that hits a local limit and remember that the pool is incomplete. A required digest absent from the pool gives `limit` if any candidate hit a local limit, otherwise `unavailable`. A skipped candidate cannot invalidate fully resolved links. Outside this candidate search, a reader reaching its resource limit returns `limit` with `ok` false, including for a primary document, publication, journal or standalone operation. Recheck equality on every incoming edge. Traverse a matched parent's children only once.

A plan verifier that stops on a failed edge `MUST` include `failedLink`. Its exact fields are `planHash` (digest of the plan containing the record), `id` (record input ID), `parentHash` (the embedded result's plan digest) and `reason`. Report only the first failed edge in the traversal order above.

| Reason in order of precedence | Condition | Status |
| --- | --- | --- |
| `cycle` | Parent is on the active traversal path | `disagreement` |
| `missing` | Parent absent from a complete pool | `unavailable` |
| `rejected` | Parent replay gives a plan error | `disagreement` |
| `result` | Parent result differs | `disagreement` |
| `unit` | Declared unit differs | `disagreement` |

Omit `failedLink` in all other cases, including resource limits, graph conflicts after traversal, publication disagreements, books and claims. An unusable primary or publication path, including an embedded NUL in a programmatic request, gives `unavailable` at the read stage. Treat an unusable parent path as an unreadable candidate.

After traversal include sorted `parentHashes` excluding root, their count `parents`, and `unused` equal to supplied path count minus distinct reached parents. Use nonnegative JSON integers for these two report counters, including zero. For example, two copies of one reached parent give `"parents":1` and `"unused":1`.

Check graph snapshot bindings before decision consistency and chronology. A conflict gives `inconsistent` with `error` set to `E_BINDING` or `E_RECORD` respectively. Preserve the root comparison. On successfully linked graphs include `entry`. Use `none` for zero edges, `uncommitted` if no edge carries an embedded decision with `entered`, `committed` if every edge does, otherwise `partial`. This describes roster replay only. Verify the original evidence separately.

### Ancestry status

**8.8.** After successful execution of a root plan with at least one `record` input, a plan or claim verifier `MUST` include `ancestry` even if a later operation fails. Count unused records too. Omit this field for books, before successful root execution and for roots without records.

| Value | Meaning |
| --- | --- |
| `unchecked` | The verifier did not start traversal. This includes every claim verification with such a root. |
| `incomplete` | Traversal started but did not establish the entire graph. This includes a missing parent, a disagreement, a limit during traversal or a graph conflict. |
| `verified` | Every parent replay and all graph consistency checks succeeded. |

When a plan verification with records reaches a local limit during traversal after matching the publication, retain `comparison: matched` and report `status: limit` with `ancestry: incomplete`. A verifier checks claims against the supplied allocation. To check the earlier decisions, verify that plan separately with links and compare its computed plan and result digests with the claim report. No ancestry value establishes the provenance or completeness of an input. A report with a positive parent count requires `ancestry`. Use `incomplete` on a graph conflict and `verified` after successful graph checks. Claim reports can only use `unchecked` when the field applies.

### Review scope

**8.9.** Every verification response, including failure, `MUST` include `sources` (array), `authority` and `settlement`. Book verification also requires `supplyEvidence` and `concurrentAcceptance`. Claim verification also requires `authorization`, `fulfillment` and `concurrentAcceptance`. Use these exact top-level names. Each status uses the source review vocabulary above. Offline readers without separate evidence return `unchecked` for each. A syntax or execution rejection makes no positive review claim.

For a successful execution reaching comparison, or a successful link check, give one source row per input, including unused inputs. Each row has exactly `planHash`, input `id` and review `status`. Use the root plan for plan and claim reports. Include all book evidence and active plans. When link traversal completes include the root and each reached parent once, even on a graph conflict. Sort by planHash then input ID ascending. If traversal starts but stops before visiting the complete graph, report exactly the root inputs. This includes a missing parent or a disagreement on an edge. On failures before traversal or comparison use the rows available or an empty array.

Include `suppliedHash` only with `comparison` equal to `disagreement`.

For each source with status `partial`, `matched within scope` or `contradicted`, include exactly one detail in the top-level `reviews` array, in source order. Omit the array if no such sources exist. Each detail contains exactly `planHash` and `id` matching that source, `reviewer`, `scope` and `method` (Text), and `evidence` (Digest of the reviewed material). No other details are allowed. A report producer must check the correspondence even when the schema accepts it. Attach separate signed evidence for any positive authority or settlement assessment. A file comparison can support only a claim about those bytes and rows.

#### Evidence across plans

**8.10.** Every successful `verify-book` report (`ok` true and `status` equal to `matched`) `MUST` include `continuity` equal to `"unchecked"`, even for an initial book. Omit `continuity` from all other verification reports. This command compares one receipt. Use `verify-replacement` to reconcile a transition. The book receipt itself stays unchanged.

Every matched book report `MUST` include `entry` using the link rule over all records in evidence and active plans. Every completed link traversal, including one with a graph conflict or zero edges, `MUST` include `sharedPositions` and `planWarnings` as defined below. For these arrays consider the root and each distinct reached parent once. Omit both arrays in plan reports without a completed traversal. A traversal that stops at a missing or mismatched parent is incomplete. Claim reports omit both arrays.

A reader `MAY` retain the computed book details when publication comparison fails. Every matched book report `MUST` include four arrays. They belong only to the report.

- `planWarnings` covers evidence and active plans. Include one row for each plan with at least one of the five warnings below, in ascending `planHash` order. Each row contains exactly `planHash` and all applicable warning fields for that plan. Evaluate each plan using its own groups and successor policy.
- `unlistedEvidence` lists each positive evidence award with no inventory key in evidence order. Each row contains `planHash` and `awarded` (total as Uint).
- `openingEvidence` contains one row per inventory item in **inventory input order**. Copy `chain` and the entire `unit` object from that item. Give `committed`, `attributed` (sum of opening charges for this key after subtracting releases) and `unattributed` (committed minus attributed), all Uint strings. Attribution records arithmetic only. Verify the underlying reservations separately.
- `sharedPositions` lists explicit decision positions shared by two or more distinct plans among evidence and active plans. Each row contains `at`, `index` and `planHashes` in ascending digest order. Sort rows by numeric second then index. Omit inferred positions. A tie prompts review and does not invalidate independent decisions. Apply strict dependency order as usual.

Use empty arrays when no rows qualify.

#### Warnings about identity and entry

**8.11.** After successful root execution, a plan verifier `MUST` include each applicable root warning at the top level, even on a links-only request or a later failure. Omit every inapplicable warning. Apply the same rules to each plan in `planWarnings`, including the root when checking links. A claim verifier omits these warnings.

- `successorSources` lists successor source keys that remain among the current candidates. Apply the [candidate rules](IDENTITY.md#later-consolidation).
- `unmergedSubjects` lists record subjects that remain source keys of the current groups table after historical attribution and successor lookup. Include committed entrants who lost. Inspect every record.
- `uncheckedUnits` lists every `record` input ID without `expectedUnit`, including unused records, in ascending ID order. Omit the field when the list is empty. A verified link can establish the original unit without establishing which unit the author intended.
- `undated` is the Boolean true exactly when the plan awards at least one unit and omits `decision`. Omit it otherwise. Such a plan cannot serve as charged opening evidence in a later book.
- `winnersOnly` is the Boolean true exactly when the plan’s own result includes a nonempty `decision.entered` equal to the set of distinct allocation recipients across all phases. Compare before any later plan reattributes credit. Omit the field for an absent or empty roster and whenever any entrant lost.

Each address list contains distinct addresses in ascending order. Warnings leave the result unchanged. A roster can legitimately equal the winners when everyone won. Review the intended entry rule before counting losses.

### Verification outcomes

**8.12.** A capability refusal or local limit gives no execution verdict. Where the input is well formed, check recognized profiles before running the affected plan. A malformed document outside the supported profiles need not receive a validation code from a partial reader. For a non-verification command, report a capability refusal as `{"ok":false,"status":"unsupported"}`. For verification use the scope fields and status below. If the published result matches before the reader encounters an unsupported parent, retain `comparison: matched` and report `status: unsupported` with `ancestry: incomplete`. The reader can name missing profiles in local diagnostics.

| Outcome | Status |
|---|---|
| Invalid verification options | `usage` |
| Expected pin or document integrity failed | `integrity` |
| Required input missing | `unavailable` |
| Recognized profile unavailable or local resource limit reached | `unsupported` or `limit`, respectively |
| Executor returned an error and publication checks did not interrupt comparison | `rejected` with the code |
| Successful result differs from publication | `disagreement` |
| Linked results replay but their evidence conflicts | `inconsistent` with the applicable code |
| All requested comparisons agree on a success | `matched` |
| Successful ancestry without a publication | `linked` |

A verifier `MUST` distinguish allocation from settlement. If reporting delivery, link the accepted plan and result digests to a separate record of exercised rights or transferred amounts, downstream exclusions, destination changes and supporting evidence. Payment fees, rebases, eligibility at claim time and failed transactions can change actual receipts.

## 9. Publishing an allocation

Publish the exact plan and result together with their digests to the authorized audience. Before disclosure apply [section 10](#10-privacy-security-and-extensions) and the external profile's privacy checks. An audience receiving only a derived list can verify only that narrower declaration. Identify the issuer, event and terms of each named right. Include the candidates who lost, all data used by steps, and the selection rationale. Keep optional external evidence separate. For any cited evidence file supply its media type and SHA-256 digest of the original bytes. A URL alone cannot establish which version was used.

- For invitations describe the judgment and scope. An empty `set` or `list` followed by a grant is an explicit zero declaration.
- For calculations identify population, known omissions, screening, scoring version, parameters and effective mappings. Explain which stages rely on declarations. For each chain-derived input identify the acquisition method and finality policy. State the authority for cross-chain assignments and consolidation.
- Where a requested cutoff resolves to an earlier snapshot, publish the request, resolution rule and actual snapshot. An exact-block claim `MUST` fail source review if they differ. An ownership cutoff of 100 and a score cutoff of 90 can legitimately coexist. A latest-at-or-before rule can select a score upload at 88. Record 88 on that input.
- For a numbered prize, disclose the serial assignment rule. A prior result orders recipients by subject. It loses draw order. To award serial 1 to the first drawn, use a separately evidenced ordered list or replay the original selection in the awarding plan.
- Explain each award step’s candidate count, selection rule, cutoff, tie decisions, overlaps, awarded units and unused capacity. A reviewer `SHOULD` be able to distinguish an absent account, an excluded account, a losing candidate and a recipient. Show the representative used where applicable.

Each plan digest identifies one issuance decision. Publishers `MUST` use a distinct plan ID for each independent issuance reusing the same rules and population. An authorized replacement attempt under section 10 continues one issuance. It retains the plan ID and has a new decision position and digest. Bind the event ID, ordering convention and the approved plan and result digests in the acceptance record. Before relying on a linked decision follow [the prior-round rules](IDENTITY.md#3-earlier-rounds-and-linked-awards).

A correction `MUST` identify its predecessor by digest and state the reason and changed awards. Prior approval applies only to the exact accepted revision. Keep a separate acceptance record binding the issuer, event and approved digests. A new publication requires its own acceptance.

For an external input or deferred claim, the [external profile](EXTERNAL.md) also governs evidence, disclosure and authorization.

## 10. Privacy, security and extensions

Treat plans as untrusted data. Executors `MUST NOT` evaluate embedded instructions, resolve URLs or make network calls during replay. Bound resource use and escape display text. A digest identifies content. Authenticate the issuer separately before relying on a publication.

Publishers `SHOULD` minimize linked accounts and omit confidential credentials and personal evidence. If public grouping or balances would expose participants, publish a narrower declaration and identify where independent checking ends. Addresses, even hashed, can reveal associations.

Explain when lower addresses win. In `rank` a `tieSeed` can replace address order for complete ties. In `split` the lower address always wins an equal remainder. Shuffling the input or seeding an earlier rank cannot change that rule. Splitting holdings across accounts can change odds. Largest remainder can reduce someone’s award when a budget increases. For weights 5, 3, 1 a budget of four yields 2, 1, 1 while five yields 3, 2, 0.

### Independent draw review

An independent draw requires the issuer to commit before outcomes become available. An offline reader performs the specified computation and commands. A reviewer who endorses the draw also checks the public record.

A seed lets a reader repeat a draw without proving how the issuer chose it. To claim independent seed selection, publish the exact plan with placeholder seeds including any `tieSeed`, a future randomness source, event, conversion rule and failure policy before the event. Publish the observed evidence and final plan. Reviewers `MUST` check that only the committed seed substitutions occurred before endorsing that claim.

**Notice and approval.** Identify the governing edition, issuer, distribution, plan projection and digest in one approved notice. Archive the exact notice and evidence of its publication. Independent selection requires a single authoritative attempt history. An issuer `MUST NOT` publish competing commitments and choose one after seeing outcomes. Review the issuer’s publication record for omissions, conflicts and withdrawals. Offline replay alone cannot establish uniqueness.

**Scope of the claim.** Before a new event, the issuer `MUST` classify each seeded field in the notice by step ID and field name. For a fixed value, publish its exact value and provenance. For a future value, specify the event and conversion. Identify at least one future value to claim a new independent selection. The projection clears both classes. The notice binds the fixed values separately. A reviewer `MUST` restore and compare every fixed value and check every future substitution. A prior selection needs its own supporting evidence. The event timing rules and `EVENT_AT` refer to the future values only.

**Which awards depend on chance?** Identify each covered award step, phase and claimed effect, such as selection of the last two recipients or the quantities they receive. Disclose fixed upstream selections, guaranteed awards and any later steps that offset a change. Cancellation, expiry, unresolved closure and execution failure withhold every award in the affected plan, including those independent of the seed. Put unconditional entitlements in a separate plan. For each claim the issuer and reviewer `MUST` establish that changing possible future source outputs can change that part of the final allocation with all other inputs and rules fixed. Preserve the announced relationships between fields derived from the same source. Demonstrate the effect with two possible successful executions or an equivalent argument. Varying only a digest, ordering equivalent rows or triggering an error is insufficient.

An unused draw, a tie that cannot occur or a draw that always pays every candidate the same amount cannot support a claim about who wins. A future event unrelated to the covered selection cannot justify replacing it. Specify which events each claim requires. For one plan with several dependent awards, disclose the shared failure policy before commitment. The policy cannot discard a valid outcome at the issuer’s discretion. Check the [seed examples](tests/wd33.py) for the difference between a changed plan and changed awards.

**Source and conversion.** For each future value, specify a unique independently observable source event, its valid output domain, finality and a deterministic conversion to a seed. The conversion `MUST` return exactly one seed for every valid final source output. Apply the source’s own format and finality rules. A conversion error, a disfavored output or its effect on selection cannot make a valid output invalid. A reviewer `MUST` check the source and conversion for issuer discretion, omitted outcomes and bias before endorsing independent selection. A constant conversion or one under the issuer’s control cannot support that claim. Independence alone gives no guarantee of equal selection probability.

### Checking a seed commitment

In a plan with at least one `draw.seed` or `rank.tieSeed`, replace every such field in the top-level `steps` array by 64 ASCII zero digits. Preserve field presence and every other value, including every step ID, input order, embedded result and evidence reference. The commitment is the canonical plan digest of this projection. Publish the projected document and digest before the randomness event. Do not execute the projection to compute the commitment. The placeholder draw can have a different outcome.

Core readers `MUST` support `commit-seeds PLAN`. Apply all static checks in section 7 through grouped input overflow, in order, to the submitted plan. Propagate the first error. Do not run any steps or require a decision. If no seed fields exist, return `{"error":"E_SEED"}`. Otherwise return exactly `janus` (the document version), `projection` (the complete projected plan above), `commitment` (the canonical digest of `projection`) and `steps` (the seeded step IDs in execution order). Publish the projection itself and its commitment. Running `digest` on the saved projection returns the same digest. A commitment says nothing about whether a particular draw outcome can execute successfully. Before the event, bind the projection digest, event identifier, conversion method and failure policy together in the same independently approved publication. Include the response to an outcome that causes a later step to fail. The plan digest alone covers none of those external procedures.

Core readers `MUST` support `check-seeds PLAN DIGEST [EVENT_AT]`. The optional final argument is a literal second, not a file. Execute the final plan first and propagate any error. Return `{"error":"E_SEED"}` if there are no seed fields or the literal DIGEST differs from the commitment. On success without `EVENT_AT` return exactly `janus`, `planHash` (final plan digest), `commitment` (projection digest) and `steps` (array of seeded step IDs in execution order). Zero is a valid final seed. Verify the commitment’s prior publication, the event, conversion rule, failure policy and resulting seeds separately. This check alone cannot show how the issuer chose them.

When `EVENT_AT` is present, after plan execution and the commitment comparison require a canonical Uint argument, an explicit `decision` and `EVENT_AT` less than or equal to `decision.at`. Otherwise return `{"error":"E_SEED"}`. On success add exactly `eventAt` with the supplied decimal string to the four fields above. A token starting with two hyphens is still a usage error before file access. Without `EVENT_AT` omit `eventAt` and make no timing check. A reviewer endorsing independent selection `MUST` check the time against evidence.

**Issuer guidance (informative).** For an issuer, distinguish absent seed fields, commitment mismatch, missing decision, malformed event time and late outcome in local diagnostics. Keep these explanations separate from the exact `E_SEED` error object. The command compares a supplied second. It cannot authenticate that second, the event or the derived seed.

**Outcome-dependent failure.** A commitment fixes the rules. It cannot establish that every possible outcome permits execution. Before claiming that every selected entrant can receive an award, account for all possible winners, grant caps, budget, personal limits, roster and delivery coverage. For example, in a single draw of K distinct accounts followed by an exact quantity grant, compare the sum of the K largest eligible requests with the cap and available budget. Check each request against the recipient’s available room. More complex plans need a separate argument covering later steps. Repeating a draw until execution succeeds can exclude certain winners. A fresh commitment alone cannot correct that bias.

**Availability of awards.** Before committing a binding draw, reserve sufficient supply for every possible result. For shared inventory, use the [inventory procedure](INVENTORY.md) and prevent competing allocations from consuming the reserve. A separate book rejection or failure to deliver cannot authorize a redraw. For a draw with a claim window, the publication deadline `MUST` be strictly earlier than `claim.opens`. The earliest possible `claim.opens` is three seconds after `decision.at`. Allow time for review before claims open. Apply this rule to every authorized attempt. State in advance how to preserve access if publication is late. A deadline cannot amend an existing claim window.

**No retry after execution.** Once all required outcomes are timely and valid, the result or reproducible execution error is final for that draw. The issuer `MUST NOT` substitute another selection, including a new commitment after execution failure. An issuer can propose a separate distribution with corrected rules. Disclose the failed attempt and its effect on eligibility. A reviewer `MUST NOT` endorse that distribution as an independent continuation of the failed draw.

**Evidence cutoff.** Before commitment, the issuer `MUST` name a public, independently checkable evidence record, its finality rule and two Uint Unix seconds, the evidence cutoff and publication deadline. Require `decision.at < evidence cutoff < publication deadline`. Use the complete record available through the end of the cutoff second. Bind the channel, event identity, time source, evidence of completeness, conflict resolution and the treatment of an outage in the notice. An issuer’s failure to observe, retain or disclose available evidence cannot erase a value from that record. A reviewer lacking the record withholds endorsement.

**Completion.** Determine the disposition once, after the cutoff second ends, using only that frozen record. Apply the [source rules](#event-time-and-delay) to the whole attempt. Publish the record or its authenticated reference with the result, reproducible error, cancellation, expiry or unresolved closure by the end of the deadline second. If publication is late, publish the same disposition and identify the delay. Uncertain publication time cannot establish timely cancellation. Missing a deadline never authorizes another selection. Preserve the entire history of notices, approvals, events, dispositions and corrections. Reviewers `MUST` check the full sequence before endorsing a replacement.

**Unavailable or malformed outcome.** For a cancellation under those rules, compare the digest of the published projection with the announcement. Preserve evidence of the missing outcome or the raw event and evidence of the source defect. Record the cancellation under the announced policy. A final plan with an invalid seed cannot reproduce the projection through `commit-seeds`.

**Reproducing execution failure.** A plan error from `check-seeds` gives no verdict on commitment or time. For a failure after seed substitution, run `commit-seeds` on the final plan and compare the projection and digest with the original publication. Check availability, order and conversion of each event against independent evidence. Run `plan` separately to reproduce the error. Preserve both outputs and the event record with the decision under the announced failure policy.

### Event time and delay

**Two timing tests.** For finality, cancellation and replacement, an outcome is timely if it becomes available at any point up to and including the end of `decision.at`. Even a valid outcome later in that same second than the decision position binds the issuer. The index orders decisions but cannot shorten this interval. Uncertain timing alone cannot authorize replacement.

For an independent-selection claim the reviewer `MUST` also establish that every future outcome became available after publication of the notice and no later than the actual decision position. If a valid outcome arrived later in the same second, or the order is unknown, withhold endorsement. Preserve the binding result or error and report the timing discrepancy. This does not authorize a retry.

**Availability and execution.** First establish which attempt the notice authorizes. Apply the fallback activation rules below before evaluating replacement events. For an initial commitment, a valid outcome already public at commitment binds the issuer under the same finality rule. Disclose that defect and withhold endorsement. The issuer cannot treat that event as missing or replace the draw on that ground. Timeliness depends on the source’s final output, even when observation, execution or reporting occurs later. Record the original decision position in the plan. Execution can occur after that position without moving it.

**Uncertain evidence.** Apply the following rules to each required source using the record frozen at the evidence cutoff. Finality for the draw and endorsement by a reviewer are separate decisions.

| Evidence | Effect on the draw | Independent endorsement |
| --- | --- | --- |
| Valid output known before the initial notice | Binding | Withhold |
| Valid output after the notice and by the decision position | Binding | Check all other requirements |
| Valid output later in the decision second | Binding | Withhold |
| Valid output with uncertain availability time | Treat as binding | Withhold |
| Evidence establishes late, missing or invalid final output | Source failure. Apply the rule below. | Check replacement policy separately |
| No verifiable value and insufficient evidence of source failure | Unresolved. Apply the rule below. | Withhold |

**Failure categories.** The issuer `MUST` define what constitutes a final output, including how to treat invalid messages and conflicting or repeated events. Apply the following definitions only to the record frozen through the end of the cutoff second.

- **Missing** means complete evidence establishes no final output by the cutoff. A later report of an event outside that record cannot turn absence into lateness.
- **Late** means the record establishes that the final output first became available after the decision second and by the cutoff.
- **Malformed** means a final output in the record falls outside the declared domain. A late malformed output has both causes. Missing excludes both.

If the record cannot establish an output or prove absence, classify the source as unresolved. Evidence through the decision second alone cannot establish absence when the cutoff is later. A valid output of uncertain timing remains binding. A proven malformed output of uncertain timing fails. Record the timing uncertainty and treat that cancellation as ineligible for replacement. An issuer cannot rely on incomplete timing to omit a possible failure cause.

**Several sources.** For an authorized attempt, the issuer `MUST` apply these rules in sequence to all required sources.

1. If any source remains unresolved, publish the evidence gap and close without an award or retry, even if another source demonstrably failed.
2. Otherwise, if any source failed, cancel the attempt. Record each failed source and all applicable causes under the announced rules. Retain the supporting evidence for each. Apply the fallback rules below.
3. Otherwise use all binding outputs. Reproduce and publish the result or execution error. Uncertain timing never permits substitution.

**Supply hold.** The notice `MUST` specify how to handle unused supply and how to remedy an incorrect disposition. The accepting system `MUST` keep the reserve unavailable until publication and independent verification of the disposition against the frozen record. If the issuer fails to publish by the deadline, the accepting system `MUST` publish the disposition from the same record and document the omission. This cannot make a late cancellation timely. In one action record acceptance, charge any awards and remove the corresponding hold. Keep the reserve across an authorized pending fallback. Free unused supply only at verified termination, subject to any announced retirement. Enforce retirement separately from the inventory book. An execution error, expiry, unresolved closure or cancellation supplies no successful participation record for loss credit. Never reissue an unresolved draw under another name.

**Later evidence.** Evidence that first becomes available after the cutoff cannot revoke an award, reopen the draw or authorize a new attempt. Disclose later proof of lateness and withdraw any unsupported endorsement. An issuer cannot invoke closure merely because a local copy is missing.

**Processing errors.** If the issuer overlooked evidence already in the frozen record, the correct disposition of the earliest affected authorized attempt controls. A fallback based on an incorrect cancellation has no authority, even after publication. Stop further use of disputed supply. Preserve the full history, publish the correction under section 9 and apply the announced remedy. Protect the original entitlements and account for any deliveries already made. Janus cannot reverse settlement. Resolve any shortfall separately before resuming. Never charge the same supply twice or substitute a new event to repair the error.

**Which claim can a reviewer make?** The timed command compares the supplied event second with the decision second. It cannot check the publication deadline. It can succeed with `EVENT_AT` equal to 3 for a block observed at 4 and a decision at 5. Such a result cannot support an independent-selection claim. Establish that the issuer fixed the input facts before publishing the commitment and that publication preceded the availability of **each** outcome. Check all supplied block times, declared snapshot times, history ends and recorded decisions against this sequence. Inspect evidence for any missing times. Absence of a local warning never establishes the order of events. A valid all-zero seed also requires independent verification against its event. Checking only the last outcome can hide a premature first outcome.

If the order cannot be established, withhold the independence claim even when the portable response contains a digest. For several draws using the same event, disclose any intended correlation. Identical seeds and step parameters can repeat the selection across plans.

For an independent selection claim the issuer `MUST` publish a decision position with the projected plan. Identify the event, its finality rule, how to determine when the outcome becomes available and what to do if it arrives late. If several events supply seeds, use the latest availability second. Publish evidence for every event. For endorsement the decision second must be at least that late. Within a shared second, verify the actual order from external evidence. The index alone cannot establish that order.

A late outcome prevents endorsement. Apply the rule for several sources before classifying the attempt. Changing the decision invalidates the original commitment.

### Fallback after cancellation

**Replacement after unavailable randomness.** Only a verified cancellation under the source rules can qualify. Before approving the initial notice, the reviewer `MUST` check each source’s published schedule for every planned attempt. Withhold endorsement if the schedule cannot support availability by the decision position. This review never changes the disposition of an existing commitment. Document each failure under the announced finality and conversion rules. A replacement requires explicit permission in the original notice, timely publication of the cancellation, fresh approval and a new commitment before any replacement outcome is knowable. Replace every future event, including any that arrived on time. Preserve the fixed seeds. The reviewer `MUST` check that the reason follows from the event evidence independently of the selected recipients. A missing local observation alone is insufficient. Use the frozen record even if a later report supplies the value.

**Fallback schedule.** Before the first event, the issuer `MUST` publish the maximum number of attempts, triggers, sources, conversions, decision positions, evidence cutoffs, publication deadlines and fallback notice deadlines or exact rules for deriving them. The issuer cannot choose among outcomes or dates after commitment. The original notice `MUST` specify a public record of notices, approvals, cancellation verifications and dispositions with independently verifiable order, finality, completeness and outage rules. Name the authorized parties for each step. Define the failure categories and a total, deterministic policy over the complete set of failed sources and causes.

**Order of deadlines.** Each deadline includes its entire Unix second. For consecutive attempts the issuer `MUST` satisfy `previous decision < previous evidence cutoff < previous publication deadline ≤ fallback notice deadline < fallback decision < fallback evidence cutoff < fallback publication deadline`.

Choose events whose earliest possible availability under the source rules falls strictly after the fallback notice deadline second. Leave enough time for verification and approval. When actions share a second, establish their order from the record.

**Eligibility.** A result, execution error, expiry or unresolved closure ends the sequence. Ignore all remaining schedule entries. Only a cancellation can lead to a fallback. It is terminal unless all failure causes are established, a next attempt exists and the schedule authorizes replacement for every failed source and every recorded cause together. Never select a subset of failures. Determine these causes from the cancelled attempt’s own frozen event record.

**Pending fallback.** For an eligible cancellation, the issuer `MUST` publish it by the publication deadline for the cancelled attempt. The named independent reviewer verifies that cancellation against the frozen event record and publishes the verification. Fresh approval must follow that verification. The issuer then publishes the new notice by the scheduled notice deadline. Each entry `MUST` identify the attempt and bind its supporting records. A conforming notice requires this exact sequence, the authorized parties, the prescribed schedule and the unchanged allocation rules below. A proven release of a replacement outcome before notice publication disqualifies that notice. Uncertain event timing alone cannot defeat an otherwise conforming notice.

**Decision procedure.** For every eligible cancellation keep the reserve through the end of the scheduled fallback evidence cutoff second, even if publication appears late or a notice appears absent. Freeze the public record through that second. Use it to establish cancellation publication time, verification, approval, notice and replacement events. Do not reopen the prior event determination. Apply the first matching row.

| Frozen evidence | Disposition |
| --- | --- |
| Timely publication of the cancellation by the issuer is disproved | Terminal cancellation. |
| The record cannot establish or disprove timely publication | Unresolved closure. |
| Timely cancellation and proof that no conforming notice met its deadline | Expiry. |
| Timely cancellation and proof of the first conforming notice by its deadline | Activate that attempt and apply the source rules to its events. |
| All other cases, including a gap that prevents identification of the first conforming notice | Unresolved closure. |

Require continuous evidence of the relevant sequence through the first conforming notice. To prove absence, require coverage through the relevant deadline or conclusive evidence that a prerequisite failed. A reviewer without access to the frozen record cannot infer a gap in it. Later notices cannot change the first conforming notice. Disclose conflicts and withhold endorsement. Publish the disposition with supporting evidence by the fallback publication deadline. The supply, missing publication and correction rules apply at each stage. Only a verified terminal disposition permits reuse. For a further cancellation, repeat the procedure with the newly cancelled attempt and its own deadlines.

**Unchanged allocation rules.** Compare the complete `projection` objects from `commit-seeds`. Only `decision.at`, `decision.index` and, when already present, `claim.opens` and `claim.until` can differ. Require the new `decision.at` to follow the fallback notice deadline second. This requires an increase of at least three seconds over the previous decision. Publish the replacement notice only after independent verification of the published cancellation and fresh approval. If actions share a second, establish the actual order from the public record. Shift both claim times by the same number of seconds as the decision, preserving the window length and all validity requirements. Compare every other field for exact equality under the canonical encoding, including the plan ID, population reference, quantities, caps, weights, input data and order. Keep the same distribution identity, edition, fixed values, future field assignments and failure policy. The reviewer `MUST` check the notice, evidence and projections separately. A different allocation rule requires a separate distribution and disclosure of the earlier attempt. Two successful commitment checks alone give no replacement verdict.

### Extensions

Extensions affecting execution require a new version with defined fields, semantics, errors and vectors. Keep optional receipts and presentation data outside plans. Never silently reinterpret a released version.

## 11. ENS and legacy plans

*Informative.* An ERC-721 registration or [wrapped ERC-1155 name](https://docs.ens.domains/wrapper/contracts/) fits a holdings table. For an “active ENS owner” rule, publish a versioned derivation covering name normalization, expiry, grace periods and [wrapper custody](https://docs.ens.domains/wrapper/overview/). Credit the effective holder once. [Resolution](https://docs.ens.domains/resolution/) can point elsewhere. A verified primary name requires its own reverse lookup and forward confirmation. Import the resulting set or scores and retain the evidence.

For a historical [Janus plan](https://github.com/6529-Collections/Janus/blob/67bd4082f36d18ec6ce9f6e682ec902b2224d756/README.md), archive the engine revision, ordered operations, actual inputs, resolved mappings and output. Compare a proposed migration by phase, recipient, quantity and destination. Check these differences in [allowlist-lib 0.0.138](https://github.com/6529-Collections/allowlist-lib/tree/11f529d51c2e1dcdddf239a01642f1aeb477e0a8/src/allowlist/operations).

- Recognize documented `ITEM_EXCLUDE_TOKEN_IDS` and executable `ITEM_EXCLUE_TOKEN_IDS` during import. Preserve the original spelling.
- Both pool consolidation operations can validate without changing owners. Check the engine’s `consolidateBlockNo` handling at token pool creation. The original operation reference omits that field. Archive actual delegation responses when the request lacked a pinned block.
- Verify the TDH block the engine read, input-order ties and seeded draws. A slice of token copies can divide one owner’s holdings. `take` counts recipients. Preserve unsupported transformations as documented input derivations.

Missing evidence limits a historical claim to the archived result. A project’s own eligibility rules, phase sizes, subscriptions, delegation and delivery remain separate from generic replay.

## 12. References and review

**Normative references**

- Requirement language · [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119) and [RFC 8174](https://www.rfc-editor.org/rfc/rfc8174)
- JSON syntax and canonicalization · [JSON](https://www.rfc-editor.org/rfc/rfc8259) and [canonicalization](https://www.rfc-editor.org/rfc/rfc8785)
- Pointer syntax and hashing · [JSON Pointer](https://www.rfc-editor.org/rfc/rfc6901) and [SHA-256](https://doi.org/10.6028/NIST.FIPS.180-4)
- Network and fungible token identifiers · [EIP-155 chain IDs](https://eips.ethereum.org/EIPS/eip-155) and [ERC-20](https://eips.ethereum.org/EIPS/eip-20)
- NFT interfaces · [ERC-721](https://eips.ethereum.org/EIPS/eip-721) and [ERC-1155](https://eips.ethereum.org/EIPS/eip-1155)
- Core and asset rules · [Operations](OPERATIONS.md) and [Identity](IDENTITY.md)
- Native state and assets · [6529chain](6529CHAIN.md)
- Additional profiles when used · [External](EXTERNAL.md) and [Inventory](INVENTORY.md)

**Informative references**

- [section 11](#11-ens-and-legacy-plans)
- [Hash-pinned reads](https://eips.ethereum.org/EIPS/eip-1898) and [public selection procedures](https://www.rfc-editor.org/rfc/rfc3797).

The [file index](README.md#files) lists the schemas and test cases. See the proposed [review process](PROCESS.md). Seek agreement from two independent implementations for each profile. Record proposals, objections and resolutions publicly. Preserve every released version and distinguish editorial errata from changes that affect winners or validity.

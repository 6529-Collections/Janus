# 6529chain

On 6529chain, wallets hold assets and principals carry standing. An issuer can combine several wallets’ balances and check their principal’s standing once. In the [combined balance example](vectors/6529-rollup.plan.json), three wallets belong to two principals. The winner combines 60,000 and 40,000 atomic units from two wallets and has a Network Identity Check (NIC) score of 5. The other principal holds 99,999 units and falls one unit short.

A project can award mint rights, units of a native coin or copies of a native NFT. An Ethereum mint can also use 6529chain inputs. No Janus plan authorizes a transfer.

**Janus 2.0 · Working Draft 20** · Normative profile · `2.0-wd20`

## 1. Identity and state

A **wallet** can own an NFT or coin. A **principal** is the network identity that carries Total Days Held (TDH), NIC, reputation (REP) and level. Several wallets can belong to one principal. For a native asset transfer, fulfillment must determine the authorized destination wallet separately. A membership right can require no wallet at all.

### Signers, owners and principals

Use the account that owns the balance in the finalized view. A native wallet address has the same 20-byte encoding as an EVM wallet. That encoding alone implies neither Ethereum ownership nor an Ethereum signing method. Where enabled by the selected rule set, a wallet can use a conventional secp256k1 key, raw P-256, a WebAuthn passkey or a wallet policy with several signers. A principal can have multiple bound wallets and an identity policy.

A signer, passkey credential, co-signer, recovery helper, delegated session, fee payer or handle `MUST NOT` supply an extra balance, membership or recipient merely by appearing in an authorization. Never reduce an identity to the key that signed a transaction. A change of authority with unchanged owner and binding has no effect on awards. A real membership change takes effect at the recorded event under the [identity annex](IDENTITY.md). Recheck the applicable policy at claim time. Keep proof bytes, credential IDs, login information and recovery secrets out of the plan.

### Reviewing the source

A source review `MUST` identify the network, finalized view and effective rules. Check the actual wallet-to-principal bindings at that view, including wallets created without an Ethereum account. Do not presume a feature is active from code availability. If a wallet is unbound, do not invent a principal. Document exclusions or use explicit unbound periods in a calendar. Count principal metrics once. Distinct owner balances still sum after mapping. A claim directed to a principal uses the principal ID, with the authorization record separate from the allocation.

### Encoding a finalized view

Use the [standard](STANDARD.md) for common encoding, order, errors and arithmetic. All constraints here are normative except the examples and implementation references. A Bytes32 is exactly 64 lowercase hexadecimal digits with no prefix. For fields returned by a source as 32 bytes prefixed by `0x`, remove that prefix and encode all 32 bytes, keeping leading zeros. A principal is a nonzero Bytes32. A wallet uses the nonzero EVM address format. Network, asset, category, work and principal IDs have different meanings even if their bytes coincide.

Set the output `chain` to `6529:` followed by the network ID in Bytes32 form for native recipients. Every native input requires `id`, `kind`, `source`, `method`, `rows`, the fields in its section below, and a `state` object instead of `snapshot`. The [operations annex](OPERATIONS.md) applies to this profile. When two tables share a destination and use the same source chain, height and root, a raw wallet `MUST` map to the same recipient across them. Conflicts return `E_BINDING`. Two eligible principals can designate the same delivery wallet, with one entitlement per subject.

The following fields completely define `state`.

| Field | Rule |
|---|---|
| `chain` | Native chain identifier including the network ID |
| `height` | Uint below 2⁶⁴, the finalized height read |
| `root` | Bytes32 state root from that view |
| `at` | Literal string `finalized` |
| `blockTime` | Optional Uint Unix second. Apply the [snapshot and decision rules](STANDARD.md#consistency-across-observations). |
| `rules` | Text identifying the exact source rule version or immutable release used to interpret this view |

Matching a height alone is insufficient. Check the network, height, root and finality stamp for every page, including the records used to bind wallets to principals. Record any distinct cutoffs in the publication. Do not replace a missing historical view with the current head. A publisher claiming a common cutoff `MUST` establish that every relevant read shares the same view. Input methods `MUST` identify population, omissions, source units and how to reproduce each mapping.

## 2. Wallets and principals

Both `coin6529` and `nft6529` require `mapping`, including for same-network outputs. Map each distinct raw wallet once to the destination recipient. The target is a principal for 6529chain, a wallet for EVM or a scoped alias for an external destination. Publish the authority for that mapping and the pinned bindings when claiming identity-based allocation. An unbound wallet cannot be silently assigned to another participant. Document exclusions from the input population. A delegated mint wallet is not evidence of common ownership.

At a native destination, apply any per-wallet threshold first. Each raw coin balance must fit 128 unsigned bits. A grouped coin balance uses the full Uint range, including when mapped to another network. Combine qualifying wallet balances by mapped principal, then apply an identity threshold, rank or draw. For NFTs, combine held copies and deduplicate serials for distinct counts under the standard's `measure` rules. A metric table has at most one value per final recipient. Two metric rows that would collapse into the same result fail with `E_GROUP`, even if their values agree.

**Example.** Two wallets hold 600 and 400 tokens and belong to the same principal. A third wallet holds 999.99 for another principal. The first principal qualifies once for a 1,000-token minimum. An additional NIC check reads that principal's score once. Setting the 1,000-token minimum on each wallet instead leaves no qualifying wallets. Both plans use two decimal places.

- [Combined balance](vectors/6529-rollup.plan.json)
- [Individual wallet minimum](vectors/6529-wallet-first.plan.json)
- [Ethereum balances mapped to native principals](vectors/eth-to-6529.plan.json)

## 3. Native holdings

### 3.1. Fungible coins

`coin6529` adds `assetId` (Bytes32), `decimals` (Uint 0–18) and optional `walletMin` (Uint in atomic units). Rows contain only `address` (wallet) and `value` (positive Uint below 2¹²⁸ in atomic units). Raw key is wallet. Use the network's actual asset ID. A symbol, display name or guessed constant cannot identify a coin. Use the ledger's scale for the asset. For each plan, the publisher `MUST` reconcile the scale of every reference to the same asset with source metadata. Equal balances in different assets cannot be added solely because the displayed amounts agree.

The profile covers ordinary wallet balances. Treat account classes, locked balances and system holdings explicitly in the source policy. A principal balance used internally by a different protocol rule cannot be substituted for an ordinary wallet balance.

### 3.2. NFTs

`nft6529` adds `workId` (Bytes32) and `classIndex` (Uint 1–255). Rows contain only `address` (wallet), `serial` (Uint below 2⁶⁴) and `quantity` (positive Uint below 2⁶⁴). The table describes one class of one work on one network.

- **Pooled class.** Every serial is zero. Use one row per owner wallet with its held quantity.
- **Numbered class.** Every serial is positive. Quantity is one. Each serial appears at most once across all wallets. Count individual held units once, excluding burned or pending units. Omit any aggregate summary of those same units.

A table cannot mix both modes. An empty table is allowed. In a `measure` step the token ID is the serial. Measure each work and class separately before combining membership lists.

- [Numbered ownership example](vectors/6529-numbered.plan.json)
- [NFT holdings determine coin amounts](vectors/6529-split.plan.json)

## 4. Native standing

A `metric6529` input names exactly one `metric` below. Rows contain only `address` (principal) and `value` (exact integer string). Raw key is principal. Use no fractional units. Require a mapping only for a different destination network. Never use a handle, a truncated ID, an ENS name or a wallet in place of a principal.

| Metric | Value at the finalized view | Additional field |
|---|---|---|
| `tdh` | Effective principal TDH, unsigned 128-bit. Exclude projected rates and externally extended TDH. | `tdhDay` |
| `nic` | Network Identity Check received, signed 128-bit | None |
| `rep` | Total REP received across all categories, signed 128-bit | None |
| `category-rep` | REP received in exactly one named category, signed 128-bit | `category` |
| `level` | Published principal level, unsigned 16-bit. Levels above 100 are valid. | `tdhDay` |

Use Uint for unsigned fields. For signed values use Signed in the range −2¹²⁷ through 2¹²⁷ − 1. A negative rating is valid for filtering and ranking. A draw or split weight `MUST` be strictly positive. Use `calc` for reproducible transformations within the plan. For a transformation performed outside the plan, describe it and supply a separate nonnegative scores input.

Only TDH and level have `tdhDay`. Its value is a Uint below 2³², or the string `none` before the first TDH day. At one native chain, height and root require one common day for both metrics across the full snapshot comparison scope. This includes empty tables and the value `none`. A conflict gives `E_BINDING`. With `none`, each TDH value must be zero. The principal's level can still reflect REP.

Only category REP has `category`, a Bytes32 category identifier. The all-zero key and all-ones key (64 hexadecimal f characters) are reserved and invalid here.

Use the reported standing for the specified day and rule version. The referenced validator derives levels from TDH and REP. Do not add NIC, count category REP on top of total REP, sum per-wallet levels or infer a value of 100 from a progress bar. A missing category from a partial response, unavailable standing or incomplete scan is unknown. Use explicit zero only with evidence of zero. Validate completeness independently of arithmetic.

**Example.** [All seven inputs](vectors/6529-all.plan.json) combine three principals' NFT ownership and coin holdings with NIC, level, REP, TDH and category REP. Two holders reach the 1,000-coin minimum and pass the standing gates. Their TDH ties. Category REP of 7 beats 6. [The result](vectors/6529-all.result.json) awards one spot.

## 5. Output units and validation

A native recipient can receive a `spot`, an external-profile `right` or one of these closed unit objects. Asset outputs require a plan budget and allow grants. Coin units also allow splits.

| Kind | Remaining fields | Plan budget limit |
|---|---|---|
| `coin6529` | `assetId`, `decimals` as in [section 3.1](#31-fungible-coins) | Below 2¹²⁸ |
| `nft6529` | `workId`, `classIndex`, `serial` as in [section 3.2](#32-nfts) | Below 2⁶⁴ for pooled copies. At most one for a positive serial. |

Violations of field type, shape, presence, range or class mode produce `E_SCHEMA`. Duplicate raw keys produce `E_DUPLICATE`. Apply mapping, grouping and arithmetic errors under [section 7](STANDARD.md#7-results-and-failures). Verification of source truth, issuer authority and actual finality is separate from structural validation. An executor can reproduce a declared plan even when the source cannot be independently checked.

## 6. Worked calculations

[Calculate the four-part score](vectors/four-metrics.plan.json) after restricting the population by level. Use signed values for NIC and REP. Percentiles depend on who is in the population. A missing rating is not an observed zero.

[Check a common delivery wallet](vectors/shared-delegate.plan.json) while keeping the two winners separate. [Count numbered copies](vectors/6529-numbered.plan.json) or take the minimum over specified serials for a set. Across works, use a separate measurement for each work, then apply a minimum to those measurements. [Reuse the selected principals](vectors/linked-serial-1.plan.json) for a numbered asset grant.

## 7. Historical attribution and shared supply

For a dated calculation, include the wallet timeline under the [identity rules](IDENTITY.md). The calendar names the source network. Its subjects on this destination are 32-byte 6529chain principal IDs. Use the pinned native view for a current balance, and the event sequence for elapsed time. Never add the same principal's standing for every historical wallet. The example [90-day plan](vectors/new-day-45.plan.json) illustrates an Ethereum wallet becoming bound to a native principal at day 45.

Publish the treatment of pending and completed merges at each cutoff, the evidence needed to accept a successor, and a hold and appeal procedure for unresolved cases. Preserve the original award under its recorded principal. For ordinary native records with [`historicalGroups`](vectors/successor-group.plan.json), apply that table once for historical attribution. To recognize a merger after the decision, use [`successor`](vectors/later-merger.plan.json) after the [historical checks](IDENTITY.md#later-consolidation). State which principals the new plan excludes and why. A new signer, consolidation or merger alone confers no right to redirect an existing award. Verify authority under the effective policy at claim and fulfillment.

An inventory book keys native coins by network and asset ID. For a numbered NFT, the work, class and positive serial together identify one unique unit on that network. Pooled class balances use serial zero. The [inventory profile](INVENTORY.md) rejects mixing these modes in one class or awarding the same serial twice.

## 8. Public implementation references

*Informative.* The Janus wire representation is a proposal. It does not claim that the validator serves a Janus export. All fixtures are fictional. These public references pin the reviewed revision.

- [Network commitment](https://github.com/6529-Collections/6529-validator/blob/bd0c6069bf03b4440a83034741d14a91654fd318/crates/commit/src/network.rs#L6-L28)
- [Read stamps](https://github.com/6529-Collections/6529-validator/blob/bd0c6069bf03b4440a83034741d14a91654fd318/crates/chain-api/src/api_mode/routes.rs#L67-L80)
- [NFT keys](https://github.com/6529-Collections/6529-validator/blob/bd0c6069bf03b4440a83034741d14a91654fd318/crates/chain-tx/src/nft_ops.rs#L495-L519)
- [Numbered units](https://github.com/6529-Collections/6529-validator/blob/bd0c6069bf03b4440a83034741d14a91654fd318/crates/chain-exec/src/typed/nft.rs#L231-L281)
- [Coin holders](https://github.com/6529-Collections/6529-validator/blob/bd0c6069bf03b4440a83034741d14a91654fd318/crates/chain-exec/src/handlers/asset.rs#L1-L10)
- [TDH and levels](https://github.com/6529-Collections/6529-validator/blob/bd0c6069bf03b4440a83034741d14a91654fd318/crates/chain-exec/src/levels.rs#L1-L30)
- [Rating totals](https://github.com/6529-Collections/6529-validator/blob/bd0c6069bf03b4440a83034741d14a91654fd318/crates/chain-exec/src/typed/ratings.rs#L32-L40)
- [Reserved keys](https://github.com/6529-Collections/6529-validator/blob/bd0c6069bf03b4440a83034741d14a91654fd318/crates/chain-exec/src/ratings/lists.rs#L44-L71)
- [Category read bounds](https://github.com/6529-Collections/6529-validator/blob/bd0c6069bf03b4440a83034741d14a91654fd318/crates/chain-api/src/api_mode/reads.rs#L1401-L1432)

- [Signer types and session boundary](https://github.com/6529-Collections/6529-validator/blob/bd0c6069bf03b4440a83034741d14a91654fd318/crates/chain-tx/src/passkeys.rs#L10-L20)
- [20-byte key addresses](https://github.com/6529-Collections/6529-validator/blob/bd0c6069bf03b4440a83034741d14a91654fd318/crates/chain-tx/src/ids.rs#L132)
- [Rule composition](https://github.com/6529-Collections/6529-validator/blob/bd0c6069bf03b4440a83034741d14a91654fd318/crates/chain-tx/src/versions.rs#L1066-L1076)
- [Wallet policies](https://github.com/6529-Collections/6529-validator/blob/bd0c6069bf03b4440a83034741d14a91654fd318/crates/chain-tx/src/wallet_rules.rs#L1-L27)
- [Identity creation](https://github.com/6529-Collections/6529-validator/blob/bd0c6069bf03b4440a83034741d14a91654fd318/crates/chain-exec/src/handlers/identity.rs#L1-L17)
- [Membership and policy cases](https://github.com/6529-Collections/6529-validator/blob/bd0c6069bf03b4440a83034741d14a91654fd318/crates/chain-exec/tests/rv9_identity_policies.rs#L1-L18)
- [Passkey wallet signing tests](https://github.com/6529-Collections/6529-validator/blob/bd0c6069bf03b4440a83034741d14a91654fd318/crates/chain-api/src/api_mode/tests/passkeys.rs#L1-L15)

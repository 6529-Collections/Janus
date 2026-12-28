# Janus

**Janus is a declarative language for specifying deterministic, independently verifiable allocations of scarce rights such as mint spots, tickets and airdrops.**

**Janus 2.0 · Working Draft 16** · `2.0-wd16` · Experimental

Use this draft for implementation and rehearsal. It still needs [outside review and an issuer rehearsal](janus-2.0/PROCESS.md#promotion-criteria) before live use.

The Janus 2.0 allocation model has [formally verified bounds](#lean-proofs-of-allocation-properties) on total awards and each recipient’s share across all phases.

Janus separates agreement on the inputs from agreement on the computation. Consider a distribution that depends on an Ethereum balance at a given block, a reputation score on 6529chain, the native network of the 6529 community, and an entry in a traditional banking system. Each system has its own rules for establishing a fact. Given those observations, a verifier can compute the allocation without access to any of the three systems.

Janus 2.0 is the proposed replacement for [Janus 1.0](janus-1.0/README.md). In 1.0, a JavaScript program selects wallets from NFT and wallet pools and assigns mint spots. In 2.0, the issuer can combine holdings, reputation and participation history across systems, attribute several accounts to one recipient and allocate fungible tokens, NFTs or other rights as well as mint spots.

Reproducing a 1.0 draw requires the original engine and its ordered inputs. A 2.0 issuer publishes the observations and rules together in a versioned JSON document called a *plan*. The specification fixes rounding, tie resolution, sampling order and error precedence so that independent implementations can reproduce the same allocation or error offline.

Each successful result includes the SHA-256 digest of the [canonical plan](janus-2.0/STANDARD.md#3-encoding-and-identifiers). A later plan can cite earlier results to give priority to entrants who lost previous draws. A verifier can follow the links back to the original plans, replay each draw and check whether the combined awards exceed a [shared supply limit](janus-2.0/INVENTORY.md).

[Formal verification](#formal-verification) covers allocation arithmetic in Lean and concurrent claims and corrections in a bounded TLA+ model. Neither replay nor the proofs can establish whether the issuer disclosed every eligible account or chose a lottery seed fairly.

[Specification](janus-2.0/STANDARD.md) · [Worked examples](EXAMPLES.md)

[Formal proofs and model checking](#formal-verification) · [Property register](janus-2.0/formal/PROPERTIES.md)

## Why Janus?

[Janus](https://ogcma.byu.edu/Janus1.0000_Reid.htm) was the Roman god of gates, doorways and beginnings. The Romans depicted him with two faces, one looking forward and the other back.

An allowlist gives the gatekeeper a list of names. A Janus plan gives everyone the rule for putting a name on that list. Before a distribution, participants can inspect the rule. Afterwards, they can replay the decision and check who received what.

## Replay a distribution

The [sale plan](janus-2.0/vectors/holder-roster.plan.json) awards two spots. The [next plan](janus-2.0/vectors/consolation.plan.json) gives a spot to each qualified entrant who lost. Its [result](janus-2.0/vectors/consolation.result.json) contains a single allocation.

| Phase | Recipient | Amount |
| --- | --- | ---: |
| `next` | `0x3333333333333333333333333333333333333333` | 1 |

Run the [standalone reader](janus-2.0/independent/README.md) from the repository root with Python 3.12. It uses the standard library.

```sh
python janus-2.0/independent/reader.py verify janus-2.0/vectors/consolation.plan.json janus-2.0/vectors/consolation.result.json --links janus-2.0/vectors/holder-roster.plan.json
```

The report gives `status` as `matched` and `ancestry` as `verified`. The reader reproduced the earlier sale and the award to the one eligible entrant who lost. See the [worked comparison](EXAMPLES.md#who-gets-a-second-chance) for a changed roster and a mismatched award unit.

## Language scope

### 1. Inputs

- **EVM state**
  - Native currency and ERC-20 balances
  - ERC-721 ownership and ERC-1155 quantities
  - Historical balances and ownership changes
- **[6529chain state](janus-2.0/6529CHAIN.md)** · 6529chain profile
  - Native coin balances and NFT holdings
  - Total Days Held (TDH) and Network Identity Check (NIC)
  - Total reputation, reputation by category and level
- **Off-chain data**
  - Sets, ordered lists and integer scores in the core language
  - CSV snapshots, membership registers and single sign-on exports under the [external profile](janus-2.0/EXTERNAL.md)
- **[Prior decisions](janus-2.0/IDENTITY.md#3-earlier-rounds-and-linked-awards)**
  - Allocations by phase and recipient
  - Entrant rosters, when recorded, for entry and loss counts

### 2. Identity and attribution

- Map source accounts to recipients on the destination network.
- Aggregate several wallets under one principal.
- Resolve [historical ownership](janus-2.0/IDENTITY.md) at the time of each event.
- Apply an explicit successor mapping when transferring credit for earlier decisions.

### 3. Selection and allocation

- Filter balances, measure holdings and combine populations.
- Rank candidates by multiple criteria and resolve ties.
- Draw without replacement using a supplied seed and optional weights.
- Match candidates across groups with overlapping membership and separate quotas.
- Enforce budgets, phase allocations and per-recipient ceilings.

### 4. Output units

Each plan specifies one destination network and one unit of account. An input asset and the award can have different units.

- The **core** supports mint spots on an EVM network.
- The [asset output profile](janus-2.0/STANDARD.md#4-plan-and-accounting-unit) adds native currency, ERC-20 units, an ERC-721 token or ERC-1155 copies.
- The [6529chain profile](janus-2.0/6529CHAIN.md#5-output-units-and-validation) supports spots, native coins and NFTs.
- The [external profile](janus-2.0/EXTERNAL.md) adds named rights, external recipients and deferred claims.

The [shared inventory profile](janus-2.0/INVENTORY.md) reconciles multiple plans against the same supply.

## Execution and results

For each phase and recipient, Janus sums the awards from every grant or split in that phase. If a recipient earns one spot through a ranking and another through a draw in the same phase, the result contains one entry worth two spots. An absent entry means zero.

Formally, the allocation is a sparse map `(phase, recipient) → uint256`. The [result](janus-2.0/STANDARD.md#7-results-and-failures) lists its positive entries in order of phase and recipient. It also accounts for the capacity used and left over at each step that issues awards. If the plan fails, the executor returns the first applicable error and discards any partial allocation.

## How verification works

Verification by replay costs the verifier a full execution of the plan. The digest identifies which plan to execute. It provides no shortcut for checking the calculation.

1. **Recompute the result.** Run the plan and compare the entire canonical result with the published one. Check amounts, phases, unused capacity and any recorded entrants. The same list of winners can conceal a different allocation.
2. **Verify earlier decisions.** Supply the parent plans. The verifier follows every reference, recomputes the embedded results and checks consistency across the graph. A report can say `matched` while leaving `ancestry` unchecked. Even `verified` ancestry only confirms what the earlier plans recorded. If a sale recorded only its winners, replay cannot recover the losing entrants.
3. **Check the evidence.** Obtain the approved plan digest independently. Check the input rows against the named chain state or original register. A block hash identifies a block. It cannot establish that the issuer included every eligible holder.

Janus stops at the entitlement. A contract or issuer still has to enforce it. An offline inventory check can detect that two plans in the same book exceed supply. A live service must also prevent two concurrent requests from spending the last available unit.

## Formal verification

Lean and TLC passed on revision `025636b45c72`. Both run on manual dispatch. The [validation record](janus-2.0/formal/README.md) lists the models, assumptions and checks.

### Lean proofs of allocation properties

The [Lean model](janus-2.0/formal/lean/Engine.lean) defines a ledger of awards. For any accepted ledger with budget `B` and per-recipient ceiling `C`, let `A(p, r)` be the amount awarded in phase `p` to recipient `r`. Lean checks two bounds across the entire allocation.

- **Budget.** The sum of `A(p, r)` over all phases and recipients is at most `B`. See [ledger_budget](janus-2.0/formal/lean/Engine.lean#L295).
- **Individual ceiling.** For every recipient `r`, the sum of `A(p, r)` over all phases is at most `C`. See [ledger_ceiling](janus-2.0/formal/lean/Engine.lean#L300).

The [phase ledger](janus-2.0/formal/lean/Ledger.lean) contains at most one row for each phase and recipient. Its amount equals the sum of that recipient’s awards in that phase. The [limit parser](janus-2.0/formal/lean/Engine.lean#L336) preserves each accepted explicit limit.

For an omitted budget or personal ceiling, the corresponding bound is the maximum unsigned 256-bit integer. Step caps still apply.

Those bounds alone would hold even if the executor rejected every award. Separate proofs establish when [fair rounds](janus-2.0/formal/lean/Engine.lean#L132) and [capped splits](janus-2.0/formal/lean/Engine.lean#L153) succeed. A [third proof](janus-2.0/formal/lean/Engine.lean#L176) covers funded splits without a personal ceiling.

For a weighted draw, [draw_count](janus-2.0/formal/lean/Selection.lean#L134) counts the accepted sample values that select each recipient for one seat. The proof covers the sampler’s acceptance and rejection rules. The [history bounds](janus-2.0/formal/lean/Selection.lean#L396) relate continuous and cumulative holding time to the observation window.

The [inventory proof](janus-2.0/formal/lean/Inventory.lean) covers each stock key after validation. Opening commitments, active awards and the remaining balance sum to capacity. A release reduces the historical amount the issuer has to carry forward. It leaves the original winner in the record.

The [property register](janus-2.0/formal/PROPERTIES.md) maps each claim to its proof and assumptions. The proofs start from prepared observations. Two Python adapters prepare the observations independently. The test suite compares their outputs before Lean runs. Input preparation remains outside the proofs.

### TLA+ model of concurrent claims

Two issuers can independently see the same last available spot. The [TLA+ model](janus-2.0/formal/tla/Lifecycle.tla) specifies how one authority serializes competing requests, freezes intake and applies corrections. It also models a claim submitted before a deadline but decided after it.

TLC checked [eight invariants](janus-2.0/formal/tla/Lifecycle.tla#L150) over all reachable states in four finite configurations. One configuration combines three competing obligations, two places and a change in claim windows. It tests refusal during the gap between windows and reassignment under the new rules. A separate [release model](janus-2.0/formal/tla/Release.tla) checks partial and full releases against a three-unit supply. The [handover model](janus-2.0/formal/tla/Handover.tla) checks claims racing with two successive releases. A deployed issuer still has to implement the same checks at commit time.

[Reproduce the Lean proofs](janus-2.0/formal/README.md#run-the-allocation-checks) · [Run the TLA+ checks](janus-2.0/formal/README.md#run-the-acceptance-checks)

## Creating and verifying distributions

### Independent workflow

Anyone can create and verify a Janus plan without a 6529 account. You need access to the source data, a way to write JSON and an implementation of the profiles your plan uses.

1. **Collect the inputs.** Query a node or indexer at a specified block, export a register or obtain the original records of earlier decisions. Preserve the source identifiers and the method used to derive each table.
2. **Write the plan.** Generate JSON with a script or adapt the [complete holder plan](janus-2.0/STANDARD.md#1-a-holder-allowlist-in-one-file). Specify the destination, award unit, eligibility rules and allocation steps. For a draw, freeze the entire plan except for the seed, including step IDs and candidates. Publish the seed selection procedure before the seed becomes knowable.
3. **Execute and publish.** Run the [standalone reader](janus-2.0/independent/README.md) with Python 3.12 or use another conforming implementation. Publish the plan, result and their digests with the [evidence required for review](janus-2.0/STANDARD.md#9-publishing-an-allocation).
4. **Verify independently.** Obtain the approved digests and replay the published files, including any parent plans. Replay works offline. Checking the original observations can require historical chain data or access to the source register.

The [worked examples](EXAMPLES.md) include a two-round sale, a disputed roster and a reconciliation of shared supply.

### 6529 applications

**Current tools.** [EMMA](https://6529.io/emma), the 6529 allowlist editor, supports collection snapshots, phase construction and allocation review. The current workflow requires a separate step to encode the underlying data and rules as a Janus 2.0 plan.

**Planned integration.** 6529 has committed to adding Janus tools to **6529 Desktop** and **6529.io** once Janus 2.0 is stable. The integration covers plan creation, execution and verification. The same plans remain usable by independent implementations.

## Implement Janus

The [standard](janus-2.0/STANDARD.md) defines the document format, execution order, errors and verification reports. The normative text governs if an example, schema or program disagrees. State which [roles and profiles](janus-2.0/STANDARD.md#2-scope-and-conformance) your implementation supports.

The [operations](janus-2.0/OPERATIONS.md) and [identity](janus-2.0/IDENTITY.md) annexes are part of the core. The optional profiles cover asset output, 6529chain, external identities and shared inventory. A reader that lacks a required profile stops before execution.

### Check an implementation

- Compare the [reference reader](janus-2.0/replay.py) and [second Python implementation](janus-2.0/independent/README.md). Use the [JSON schemas](janus-2.0/schema) to check document structure. Test behavior against the [plan examples](janus-2.0/vectors/index.json) and [inventory examples](janus-2.0/books/index.json).
- Run the [interoperability suite](janus-2.0/STRESS.md#independent-and-formal-checks). Compare successful results, rejection codes, digests and required report fields.
- Review the [cross-language evidence](janus-2.0/STRESS.md#wd16-independent-trial). A separate coding agent wrote the JavaScript reader from the normative texts alone.

For each comparison, record the exact revision of both readers and the profiles under test. The [review record](janus-2.0/PROCESS.md) distinguishes independent implementations from revisions of an earlier reader.

## Versions and contributions

**2.0** is a working draft. Cite the draft identifier and exact revision when reporting a result. The [draft guide](janus-2.0/README.md) covers changes and migration. Under the [proposed review process](janus-2.0/PROCESS.md), a stable release requires independent implementations to agree on the applicable results, errors and digests. Maintainers have yet to adopt that process.

**1.0** is the [historical JavaScript language](janus-1.0/README.md). To check an earlier distribution, keep its original engine, inputs and result. A [translation to 2.0](janus-2.0/STANDARD.md#11-ens-and-legacy-plans) can change the winners.

To [propose a change](janus-2.0/PROCESS.md#a-change-request), include a small plan, the result or error you expect and the rule you would change. Show whether anyone gains or loses an award.

[Documentation history](CHANGELOG.md) · [Apache License 2.0](LICENSE)

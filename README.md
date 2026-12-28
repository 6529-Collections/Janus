# Janus

**Janus is a declarative language for specifying deterministic, independently verifiable allocations.**

Janus separates agreement on the inputs from agreement on the computation. Consider a distribution that depends on an Ethereum balance at a given block, a reputation score on 6529chain and an entry in a university register. Each system has its own rules for establishing a fact. Given those observations, a verifier can compute the allocation without access to any of the three systems.

In Janus 2.0, the issuer publishes the observations and the rules together in a versioned JSON document called a *plan*. Every step takes its inputs from the plan or from earlier steps. Two implementations can therefore replay a decision years apart without querying a live node or consulting the clock.

The specification fixes the details that can change who wins, down to integer rounding, tie resolution and the order of candidates in a draw. Even a lottery is deterministic once the plan supplies the seed. Replay alone cannot tell you whether the issuer tried a thousand seeds before publishing one.

Each successful result includes the SHA-256 digest of the [canonical plan](janus-2.0/STANDARD.md#3-encoding-and-identifiers). Later plans can use earlier results as inputs. A verifier with the original documents can follow those dependencies and reproduce the entire sequence of decisions, even if the issuer’s application has disappeared.

**Janus 2.0 · Working Draft 13** · `2.0-wd13` · Experimental

[Specification](janus-2.0/STANDARD.md) · [Worked examples](EXAMPLES.md)

[Formal proofs and model checking](#formal-verification) · [Property register](janus-2.0/formal/PROPERTIES.md)

## What the language covers

**Inputs.** A plan can combine ERC-20 balances, ERC-721 and ERC-1155 holdings, historical ownership, participation records and off-chain data such as CSV files or membership exports from a single sign-on system. The [6529chain profile](janus-2.0/6529CHAIN.md) adds native NFTs and coins. It also supports Total Days Held (TDH), Network Identity Check (NIC), reputation, category reputation and levels.

**Identity.** A plan can aggregate several wallets under one principal. A wallet can also change hands. The [identity rules](janus-2.0/IDENTITY.md) let an issuer credit a past event to the principal who held the wallet then, even if another principal holds it today.

**Selection.** A plan can filter or rank a population, weight a draw, match candidates across overlapping quotas and split a fixed budget subject to per-recipient limits. Several plans can draw on the same [inventory](janus-2.0/INVENTORY.md).

**Awards.** Each plan names one destination network and one unit of account, such as a mint spot, a ticket, a fungible token’s atomic unit or an NFT. A token balance can determine eligibility for a mint spot. The same token can also be the award.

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

### Lean proofs of allocation properties

The [Lean model](janus-2.0/formal/lean/Engine.lean) defines a ledger of awards. For any accepted ledger with budget `B` and per-recipient ceiling `C`, let `A(p, r)` be the amount awarded in phase `p` to recipient `r`. Lean checks two bounds across the entire allocation.

- **Budget.** The sum of `A(p, r)` over all phases and recipients is at most `B`. See [ledger_budget](janus-2.0/formal/lean/Engine.lean#L270).
- **Individual ceiling.** For every recipient `r`, the sum of `A(p, r)` over all phases is at most `C`. See [ledger_ceiling](janus-2.0/formal/lean/Engine.lean#L275).

A program that rejected every award would satisfy both bounds. Separate proofs establish when [fair rounds](janus-2.0/formal/lean/Engine.lean#L132) and [funded capped splits](janus-2.0/formal/lean/Engine.lean#L153) succeed. For a weighted draw, [draw_weight](janus-2.0/formal/lean/Selection.lean#L115) counts the accepted sample values that select each recipient in one weighted pick. The proof assumes the accepted range. The sampler’s rejection rule and the choice of seed need separate checks.

The [property register](janus-2.0/formal/PROPERTIES.md) maps each claim to its proof and assumptions. The proofs start from prepared observations. A [Python adapter](janus-2.0/formal/bridge.py) validates the input and prepares wallet histories. Agreement between that code, the specification and the model remains a separate testing question.

### TLA+ model of concurrent claims

Two issuers can independently see the same last available spot. The [TLA+ model](janus-2.0/formal/tla/Lifecycle.tla) specifies how one authority serializes competing requests, freezes intake and applies corrections. It also models a claim submitted before a deadline but decided after it.

TLC checked [eight invariants](janus-2.0/formal/tla/Lifecycle.tla#L132) over all reachable states in three finite configurations. The timed run uses one claim window and enough capacity for every key. The runs with competing demands for the last spot keep time fixed. A deployed issuer still has to implement the same checks at commit time.

[Reproduce the Lean proofs](janus-2.0/formal/README.md#run-the-allocation-checks) · [Run the TLA+ checks](janus-2.0/formal/README.md#run-the-acceptance-checks)

## What you need

We expect most issuers to build plans in an application. A recipient can verify the resulting plan with a different implementation.

- **To create a distribution**, collect the source data and specify the rules. On 6529, [EMMA](https://6529.io/emma) lets creators take collection snapshots, construct phases and review allocations. You can also use an indexer and a script. This draft includes no EMMA converter. To prepare a WD13 plan, start with the [complete holder example](janus-2.0/STANDARD.md#1-a-holder-allowlist-in-one-file) and supply the underlying data and rules. A winners list alone is insufficient for replay.
- **To verify a distribution**, download the plan, published result and any parent plans. The [standalone reader](janus-2.0/independent/README.md) needs Python 3.12 and the standard library. You can replay the files offline without an EMMA account, wallet or RPC endpoint. Checking source evidence can require access to historical state or the original records.
- **To implement Janus**, use the [normative texts](janus-2.0/README.md#specification) and [conformance cases](janus-2.0/STRESS.md). The two Python implementations are available for comparison. Janus imposes no implementation language.

[Run the examples](EXAMPLES.md) to verify a two-round sale, spot an incorrect roster or reconcile several plans against one supply.

## Implement Janus

The [standard](janus-2.0/STANDARD.md) defines the document format, execution order, errors and verification reports. The normative text governs if an example, schema or program disagrees. State which [roles and profiles](janus-2.0/STANDARD.md#2-scope-and-conformance) your implementation supports.

**Core.** Start with [operations](janus-2.0/OPERATIONS.md) and [identity over time](janus-2.0/IDENTITY.md). The core supports EVM mint spots, NFT holdings, fungible balances, ordinary off-chain tables and earlier decisions. Declared CSV and single sign-on sources require the external profile.

**Optional profiles.** The [asset profile](janus-2.0/STANDARD.md#4-plan-and-accounting-unit) adds EVM asset awards. [6529chain](janus-2.0/6529CHAIN.md) defines native assets and identity. A plan can also use [external identities and claims](janus-2.0/EXTERNAL.md) or draw on [shared inventory](janus-2.0/INVENTORY.md). A reader that lacks a required profile stops before execution.

### Check an implementation

- Compare the [reference reader](janus-2.0/replay.py) and [second Python implementation](janus-2.0/independent/README.md). Use the [JSON schemas](janus-2.0/schema) to check document structure. Test behavior against the [plan examples](janus-2.0/vectors/index.json) and [inventory examples](janus-2.0/books/index.json).
- Run the [interoperability suite](janus-2.0/STRESS.md#independent-and-formal-checks). Compare successful results, rejection codes, digests and required report fields.

The two Python readers agreed on all 1,329 requests in the [WD13 comparison](janus-2.0/PROCESS.md#wd13-review-decisions). Both build on the earlier WD12 implementations.

## Versions and contributions

**2.0** is a working draft. Cite the draft identifier and exact revision when reporting a result. The [draft guide](janus-2.0/README.md) covers changes and migration. Under the [proposed review process](janus-2.0/PROCESS.md), a stable release requires independent implementations to agree on the applicable results, errors and digests. Maintainers have yet to adopt that process.

**1.0** is the [historical JavaScript language](janus-1.0/README.md). To check an earlier distribution, keep its original engine, inputs and result. A [translation to 2.0](janus-2.0/STANDARD.md#11-ens-and-legacy-plans) can change the winners.

To [propose a change](janus-2.0/PROCESS.md#a-change-request), include a small plan, the result or error you expect and the rule you would change. Show whether anyone gains or loses an award.

[Documentation history](CHANGELOG.md) · [Apache License 2.0](LICENSE)

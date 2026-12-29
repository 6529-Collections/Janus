# Janus

**Janus is a declarative language for specifying deterministic, independently verifiable allocations of scarce rights and resources, from university places and research grants to computing time and mint spots.**

**Janus 2.0 · Working Draft 42** · Core `2.0-wd23` · Policy `2.0-wd42` · Experimental

Use this draft for implementation and rehearsal. It still needs [outside review and an issuer rehearsal](janus-2.0/PROCESS.md#promotion-criteria) before live use.

Janus 2.0 has two [interfaces](#choosing-an-interface). Lean [proves bounds](#lean-proofs-of-allocation-properties) on total awards and each recipient’s total across phases in a model of the core interface. The verification suite compares core results from the Python and JavaScript readers with that model. Separate [policy proofs](janus-2.0/formal/PROPERTIES.md#policy-decisions) show that a successful bundle debits every required resource and that retiring credit preserves gross awards.

A city can publish its housing policy and still leave an applicant unable to tell why another household received the last available apartment. The same question arises when a research council awards its final grant or a university fills its last place. Across [these and other institutions](APPLICATIONS.md), the answer can turn on how the rules interact. Which quota applies first? Where do unused places go? Who wins a tie?

An institution can commit to an exact rule before it receives the first application. Anyone with the approved plan and the underlying records can then reproduce the decision and compare it with the published result. An applicant can challenge the policy itself, ask for a correction to a record or point to a discrepancy in the calculation. Where records are confidential, the institution can publish the rule for public scrutiny and give independent reviewers access to the evidence.

A university has one open place and one regional place on the same course. The first applicant qualifies for both. The second qualifies only for the open place. If the university fills the open place first and fixes that choice, one seat stays empty. If it allows reassignment, both applicants receive offers. The [admissions example](APPLICATIONS.md#university-admissions) lets anyone replay the second rule without a wallet or blockchain.

Janus separates agreement on the inputs from agreement on the computation. Consider a distribution that depends on an Ethereum balance at a given block, a reputation score on 6529chain, the native network of the 6529 community, and an entry in a traditional banking system. Each system has its own rules for establishing a fact. Given those observations, a verifier can compute the allocation without access to any of the three systems.

Janus 2.0 is the proposed replacement for [Janus 1.0](janus-1.0/README.md). In 1.0, a JavaScript program selects wallets from NFT and wallet pools and assigns mint spots. In 2.0, the issuer can combine holdings and reputation from multiple networks with participation history, attribute several accounts to one recipient and allocate fungible tokens, NFTs or other rights as well as mint spots. Ordinary participation records must share the destination network. A [dated binding calendar](janus-2.0/IDENTITY.md) can attribute an earlier EVM round to recipients on another network.

Reproducing a 1.0 draw requires the original engine and its ordered inputs. A 2.0 issuer publishes the observations and rules together in a versioned JSON document called a *plan*. The specification fixes rounding, tie resolution, sampling order and error precedence so that independent implementations can reproduce the same allocation or error offline.

A core result or policy receipt identifies its plan by a SHA-256 digest. The [core](janus-2.0/STANDARD.md#3-encoding-and-identifiers) and [policy](janus-2.0/POLICY.md#1-interchange) specifications define the bytes to hash. A later core plan can cite earlier results to give priority to entrants who lost previous draws. A verifier can follow the links back to the original plans, replay each draw and check whether the combined awards exceed a [shared supply limit](janus-2.0/INVENTORY.md).

[Formal verification](#formal-verification) covers allocation arithmetic in Lean and concurrent claims and corrections in a bounded TLA+ model. Neither replay nor the proofs can establish whether the issuer disclosed every eligible account or chose a lottery seed fairly.

[Specification](janus-2.0/STANDARD.md) · [Worked examples](EXAMPLES.md)

[Applications across society](APPLICATIONS.md) · [Decisions without a blockchain](APPLICATIONS.md#three-decisions-you-can-replay)

[Formal proofs and model checking](#formal-verification) · [Property register](janus-2.0/formal/PROPERTIES.md)

## Choosing an interface

Use the [core interface](janus-2.0/STANDARD.md) for distributions with source records, identity mappings, draws, phases, linked plans or claims. Existing documents keep their version and digest.

Use the [policy interface](janus-2.0/POLICY.md) when the decision depends on preferences, competing budgets, overlapping quotas, proportional shares or a sequence of offers. A research council can require a grant and laboratory time together. A school can compare two admissions rules and show each applicant how the outcome changes. The [eight policy examples](janus-2.0/policy-examples/README.md) include plans and complete receipts.

The interfaces have separate inputs and results. A policy plan starts with declared applicants, priorities and history. An issuer who derives them from another system must document and verify that step independently.

## Replay a distribution

The [sale plan](janus-2.0/vectors/holder-roster.plan.json) awards two spots. Its `steps` array selects holders with at least 100 million base units, ranks them by balance and awards one spot to each of the first two. Two holders tie at exactly 100 million. With no `tieSeed`, the lower address (`0x22…`) takes the second spot ahead of `0x33…`.

```json
[
  {"id":"eligible","op":"filter","from":"coin","input":"coin","min":"100000000"},
  {"id":"leaders","op":"rank","from":"eligible","by":[{"input":"coin","direction":"desc"}]},
  {"id":"invited","op":"take","from":"leaders","count":"2"},
  {"id":"places","op":"grant","from":"invited","phase":"early","amount":"1","cap":"2"}
]
```

The [next plan](janus-2.0/vectors/consolation.plan.json) gives a spot to each qualified entrant who lost. Its [result](janus-2.0/vectors/consolation.result.json) contains a single allocation.

| Phase | Recipient | Amount |
| --- | --- | ---: |
| `next` | `0x3333333333333333333333333333333333333333` | 1 |

Run the [standalone reader](janus-2.0/independent/README.md) from the repository root with Python 3.12. It uses the standard library.

```sh
python janus-2.0/independent/reader.py verify janus-2.0/vectors/consolation.plan.json janus-2.0/vectors/consolation.result.json --plan-hash dc74cc3839fee066b5f6e878fb98a2f3f1de4653682f3630286771397600b4da --links janus-2.0/vectors/holder-roster.plan.json
```

The report includes these fields.

```json
{"ok":true,"status":"matched","ancestry":"verified","parents":1}
```

The digest pins this example to a particular plan. For a live sale, obtain it from an independent record of approval. The reader reproduced the earlier sale and the award to the one eligible entrant who lost. See the [worked comparison](EXAMPLES.md#who-gets-a-second-chance) for a changed roster and a mismatched award unit.

## Why Janus?

[Janus](https://ogcma.byu.edu/Janus1.0000_Reid.htm) was the Roman god of gates, doorways and beginnings. The Romans depicted him with two faces, one looking forward and the other back.

A gatekeeper can publish a list of names. A Janus plan also records the rule for putting a name on that list. Before a distribution, participants can inspect the rule. Afterwards, they can replay the decision and check who received what.

## Core language scope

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
- Enforce a budget for the plan, a cap for each award step and a ceiling per recipient across all phases. Two steps in the same phase have separate caps.

### 4. Output units

Each core plan specifies one destination network or external identity domain and one unit of account. An input asset and the award can have different units.

- The **core** supports mint spots on an EVM network.
- The [asset output profile](janus-2.0/STANDARD.md#4-plan-and-accounting-unit) adds native currency, ERC-20 units, an ERC-721 token or ERC-1155 copies.
- The [6529chain profile](janus-2.0/6529CHAIN.md#5-output-units-and-validation) supports spots, native coins and NFTs.
- The [external profile](janus-2.0/EXTERNAL.md) adds named rights, external recipients and deferred claims.

The [shared inventory profile](janus-2.0/INVENTORY.md) reconciles multiple plans against the same supply. Each active plan must record its decision time and index before approval. A later correction uses those positions to distinguish earlier obligations from new awards.

## Execution and results

**Core.** For each phase and recipient, Janus sums the awards from every grant or split in that phase. If a recipient earns one spot through a ranking and another through a draw in the same phase, the result contains one entry worth two spots. An absent entry means zero.

Formally, the allocation is a sparse map `(phase, recipient) → uint256`. The [result](janus-2.0/STANDARD.md#7-results-and-failures) lists its positive entries in order of phase and recipient. It also accounts for the capacity used and left over at each step that issues awards. If the plan fails, the executor returns the first applicable error and discards any partial allocation.

**Policy.** A plan can allocate several resources in the same decision. The [research council](janus-2.0/policy-examples/research.json) awards funds and laboratory hours together. Its [receipt](janus-2.0/policy-examples/research.result.json) records a decision and reason for each proposal, including proposals outside the chosen portfolio. Each resource has its own balance. In a queue, the receipt also records each offer and transition. An open offer holds one atomic unit until the applicant accepts or declines it or the offer expires.

## How verification works

For either interface, obtain the approved digest independently and replay the entire plan. A matching digest identifies the approved input. It provides no shortcut for checking the calculation.

For a [policy plan](janus-2.0/README.md#compare-two-admissions-rules), check the full receipt, including decisions, ranks, balances and any offer history. Verify the source of the priorities and prior awards separately. For example, a reader can compute an adjustment from [unused hours](janus-2.0/POLICY.md#carry-between-rounds). The issuer must also show that it closed the original balance when the new decision took effect.

For a core plan, check the result and any links to earlier distributions.

1. **Recompute the result.** Run the plan and compare the entire canonical result with the published one. Check amounts, phases, unused capacity and any recorded entrants. The same list of winners can conceal a different allocation.
2. **Verify earlier decisions.** Supply the parent plans. The verifier follows every reference, recomputes the embedded results and checks consistency across the graph. A report can say `matched` while leaving `ancestry` unchecked. Even `verified` ancestry only confirms what the earlier plans recorded. If a sale recorded only its winners, replay cannot recover the losing entrants.
3. **Check the evidence.** Compare the input rows with the named chain state or original register. A block hash identifies a block. It cannot establish that the issuer included every eligible holder.

Janus stops at the entitlement. A contract or issuer still has to enforce it. An offline inventory check can detect that two plans in the same book exceed supply. A live service must also prevent two concurrent requests from spending the last available unit.

## Formal verification

| Method | Evidence | Boundary |
| --- | --- | --- |
| Core proofs in Lean | Decoded awards satisfy the budget and recipient ceilings. Each grant accounts for its input cap. | Successful execution of the core model on prepared data |
| Policy proofs in Lean | Atomic debits, credit retirement, portfolio selection, share bounds and stability certificates | [Selected properties and their assumptions](janus-2.0/formal/PROPERTIES.md#policy-decisions) |
| Model-checked with TLC | Credit retirement, conditional offers, draw timing, competing claims, corrections, expiry and reuse of released supply | 13 finite configurations |
| Tested across implementations | Results, errors, digests and verification reports | Published examples and generated cases |
| Awaiting external review | Independent implementations and an issuer rehearsal | [Promotion criteria](janus-2.0/PROCESS.md#promotion-criteria) |

### Lean proofs of allocation properties

For a successful core execution, [execute_accounting](janus-2.0/formal/lean/Output.lean#L107) relates the amounts decoded from the Lean model’s result to the limits in the prepared plan. Let `A(p, r)` denote the award in phase `p` to recipient `r`.

- **Recipients.** [Every award row](janus-2.0/formal/lean/Trace.lean#L221) in a successful model run belongs to the source table at that step. For [exact grants](janus-2.0/formal/lean/Trace.lean#L100), the model pays the quantities requested in that order.
- **Coverage.** When the plan declares a population, the [coverage proof](janus-2.0/formal/lean/Coverage.lean) places each winner on the returned entrant roster. With a delivery list, the result has one delivery row per distinct winner.
- **Accounting.** The sum of allocations equals the sum of grants. The [execution trace](janus-2.0/formal/lean/Trace.lean#L174) links each grant or split to its input ID, phase and cap in order. Its granted and unused amounts add up to that cap.
- **Budget.** The sum of `A(p, r)` over all phases and recipients is at most the plan budget.
- **Individual ceiling.** For every recipient `r`, the sum of `A(p, r)` across phases is at most the personal ceiling.

Where the plan permits omission of either limit, the model uses 2²⁵⁶ − 1 for the missing limit.

The [execution proof](janus-2.0/formal/lean/Origin.lean) connects each successful round or split to its payment calculation. A draw returns distinct members up to the requested count or the size of the source, whichever is smaller. A successful match installs the recipients from a certified maximum matching.

The model bounds the allocations it returns when execution succeeds. [Property A16](janus-2.0/formal/PROPERTIES.md#allocation-proofs) gives conditions under which fair rounds and funded splits can record a payment. The [recipient proof](janus-2.0/formal/lean/Origin.lean) shows that checking recipient eligibility cannot change a calculation with valid caps. The [comparison suite](janus-2.0/STRESS.md) also tests plans that must fail and checks which error each reader reports.

The proofs assume that the supplied observations have already passed preparation. Tests compare two independent preparations and the readers’ outputs. The [property register](janus-2.0/formal/PROPERTIES.md) identifies the assumptions behind each theorem.

### TLA+ model of concurrent claims

The [draw model](janus-2.0/formal/tla/Draw.tla) checks two events, an evidence cutoff and a supply hold. An unresolved event prevents a retry even if the other event failed. A second commitment requires a timely cancellation and prior permission. The model assumes authentic positions, verified dispositions and a fixed execution verdict. It tracks a single reserve in isolation from the inventory book. It cannot compel publication or authenticate an event.

Two requests can compete for the same last spot. The [lifecycle model](janus-2.0/formal/tla/Lifecycle.tla) checks acceptance against the current state and preserves the original claim window across corrections. The [handover model](janus-2.0/formal/tla/Handover.tla) checks cumulative releases and the cutoff for new routes. The [two-journal model](janus-2.0/formal/tla/Journals.tla) checks that a correction uses both current journal heads. The [joint model](janus-2.0/formal/tla/Joint.tla) checks two competing proposals against the current book and both journals. The model prevents routing a released award and preserves releases across successive corrections. A pending claim must still name the current book and its target journal when the issuer accepts it. TLC explores finite configurations. An issuer must enforce these checks when committing a live decision.

[Reproduce the Lean proofs](janus-2.0/formal/README.md#run-the-allocation-checks) · [Run the TLA+ checks](janus-2.0/formal/README.md#run-the-acceptance-checks)

The [credit model](janus-2.0/formal/tla/Credit.tla) checks retirement of an old balance when another use can intervene before activation. The [offers model](janus-2.0/formal/tla/Offers.tla) checks what happens when a conditional place expires or an applicant withdraws.

## Creating and verifying distributions

### Independent workflow

Anyone can create and verify a Janus plan without a 6529 account. You need access to the source data, a way to write JSON and an implementation of the profiles your plan uses.

For a policy decision, declare the resources, applicants, priorities and history. Follow the [policy workflow](janus-2.0/README.md#compare-two-admissions-rules) with `python policy.py` from `janus-2.0/`. The policy reader uses the Python standard library.

For a core distribution, follow the steps below. The reference tools require Python 3.12 and `jsonschema`. Run `python -m pip install jsonschema==4.25.1` in the active environment. The standalone core reader uses the standard library.

**Before committing or approving a plan.** Run `python replay.py PLAN` from `janus-2.0/` for the reference reader’s selection notices. For a future draw, test possible final plans. A zero-seed projection alone cannot predict winners. Run `python independent/reader.py verify PLAN --links` and append each required parent path. Inspect the [roster and identity warnings](janus-2.0/README.md#which-entrants-count) and check the evidence for every exclusion. A draw commitment leaves [outcome-dependent failures](janus-2.0/STANDARD.md#checking-a-seed-commitment) unchecked.

1. **Collect the inputs.** Query a node or indexer at a specified block, export a register or obtain the original records of earlier decisions. Preserve the source identifiers and the method used to derive each table.
2. **Write the plan.** Generate JSON with a script or adapt the [complete holder plan](janus-2.0/STANDARD.md#1-a-holder-allowlist-in-one-file). Specify the destination, award unit, eligibility rules and allocation steps. The starter records winners. To count entries or losses later, declare the [entrant roster](janus-2.0/STANDARD.md#decision-time-and-entrant-roster) before approval.
3. **For a draw with future events, publish a commitment.** Before any new outcome is available, fix the inputs, reserve supply and run `commit-seeds PLAN`. Publish the [dated projection and digest](janus-2.0/STANDARD.md#checking-a-seed-commitment) with the [notice](EXAMPLES.md#draw-announcement-template).

   - Identify the edition and the awards each future event can change. List every fixed seed and its source. For each future seed specify the event and conversion. State the failure policy and decision position. Choose strictly increasing seconds for the decision, evidence cutoff, publication deadline and, if applicable, claim opening.
   - After the cutoff second ends, inspect the record frozen at that boundary. A valid value of uncertain timing binds the issuer without supporting endorsement. An unresolved value closes the draw without an award or retry. Publish any fallback schedule in the original notice. An eligible cancellation keeps supply on hold through the [next evidence cutoff](janus-2.0/STANDARD.md#fallback-after-cancellation). Check timely publication, independent verification, fresh approval and the new notice in that order.
   - Publish the result, execution error, cancellation, expiry or unresolved closure by the end of the deadline second. Include supporting evidence. Keep supply on hold until independent verification. When all outcomes bind, an execution error ends the draw.

4. **For a plan with all inputs fixed, execute and publish.** Run the [standalone reader](janus-2.0/independent/README.md) with Python 3.12 or use another conforming implementation. Use `digest PLAN` and `digest RESULT` to compute the two digests. Before publication, check whether combining tables can link people to wallets or disclose membership of a group. Omit confidential evidence. If a public plan would expose participants, publish a narrower declaration and identify what others can verify. Publish the approved plan, result and their digests with the [evidence required for review](janus-2.0/STANDARD.md#9-publishing-an-allocation).
5. **Verify independently.** Obtain the approved digests and replay the published files, including any parent plans. Replay works offline. Checking the original observations can require historical chain data or access to the source register.

The [three-source example](EXAMPLES.md#combine-three-sources) combines ERC-20 balances, reputation on 6529chain and a bank register. Other examples cover a two-round sale, a disputed roster and a reconciliation of shared supply.

### Command reference

Run the [standalone reader](janus-2.0/independent/README.md) or the [reference reader](janus-2.0/README.md) from `janus-2.0/`. Replace uppercase arguments with file paths, except for the digest, event second, CSV kind, chain and input ID.

| Task | `python independent/reader.py` | Reference command |
| --- | --- | --- |
| Calculate awards | `plan PLAN` | `python replay.py PLAN` |
| Compute a canonical digest | `digest FILE` | `python replay.py --digest FILE` |
| [Compare draw projections](EXAMPLES.md#auditing-a-cancellation) | Reference tool only | `python compare_draw.py ORIGINAL_PROJECTION NEW_PROJECTION` |
| Prepare a draw | `commit-seeds PLAN` | `python replay.py --commit-seeds PLAN` |
| Check a seed commitment and decision second | `check-seeds PLAN DIGEST EVENT_AT` | `python replay.py --check-seeds PLAN DIGEST EVENT_AT` |
| Compare awards | `verify PLAN RESULT` | `python replay.py --verify PLAN RESULT` |
| Check a pinned plan and its ancestry | `verify PLAN RESULT --plan-hash DIGEST --links PARENT` | `python replay.py --verify PLAN RESULT --plan-hash DIGEST --links PARENT` |
| Import a CSV | `csv KIND CHAIN CSV` | `python portable.py csv KIND CHAIN CSV` |
| Check an import | `check-csv PLAN ID CSV` | `python portable.py check-csv PLAN ID CSV` |
| Check shared supply | `book BOOK` | `python inventory.py BOOK` |
| Check a book append | `extend OLD NEW` | `python portable.py extend OLD NEW` |
| Route claims | `claims PLAN JOURNAL` | `python external.py claims PLAN JOURNAL` |
| Check a journal append | `extend-claims PLAN OLD NEW` | `python portable.py extend-claims PLAN OLD NEW` |
| Reconcile a replacement | `replace OLD NEW JOURNAL` | `python portable.py replace OLD NEW JOURNAL` |
| Check carried claims | `carry BOOK PLAN JOURNAL` | `python portable.py carry BOOK PLAN JOURNAL` |
| Compare a book receipt | `verify-book BOOK RECEIPT` | `python portable.py verify-book BOOK RECEIPT` |
| Compare a claim receipt | `verify-claims PLAN JOURNAL RECEIPT` | `python portable.py verify-claims PLAN JOURNAL RECEIPT` |
| Compare a replacement | `verify-replacement OLD NEW REPORT JOURNAL` | `python portable.py verify-replacement OLD NEW REPORT JOURNAL` |
| Read JSON Lines | `batch` | `python portable.py batch` |

The replacement commands here show one journal. Supply all required [closing journals](janus-2.0/INVENTORY.md#predecessor-and-journal-checks) in order, possibly none. A matching book or claim receipt alone cannot establish continuity or permission to route an award after a release.

The [portable reference interface](janus-2.0/portable.py) accepts the commands in the middle column. Both Python readers accept [batch requests](janus-2.0/STANDARD.md#portable-command-interface) for every `2.0-wd23` profile. For `2.0-wd42` policy plans, use [`policy.py batch`](janus-2.0/POLICY.md#1-interchange).

### 6529 applications

**Current tools.** [EMMA](https://6529.io/emma), the 6529 allowlist editor, supports collection snapshots, phase construction and allocation review. The current workflow requires a separate step to encode the underlying data and rules as a Janus 2.0 plan.

**Planned integration.** 6529 has committed to adding Janus tools to **6529 Desktop** and **6529.io** once Janus 2.0 is stable. The integration covers plan creation, execution and verification. The same plans remain usable by independent implementations.

## Implement Janus

The [core standard](janus-2.0/STANDARD.md) and [policy specification](janus-2.0/POLICY.md) each define a document format, execution order, errors and reports. The normative text governs if an example, schema or program disagrees. State which [core roles and profiles](janus-2.0/STANDARD.md#2-scope-and-conformance) or [policy capabilities](janus-2.0/POLICY.md#janus-policy-profile) your implementation supports.

The [operations](janus-2.0/OPERATIONS.md) and [identity](janus-2.0/IDENTITY.md) annexes are part of the core. The optional profiles cover asset output, 6529chain, external identities and shared inventory. A reader that lacks a required profile stops before execution.

### Check an implementation

- Compare the [reference reader](janus-2.0/replay.py) and [second Python implementation](janus-2.0/independent/README.md). Use the [JSON schemas](janus-2.0/schema) to check document structure. Test behavior against the [plan examples](janus-2.0/vectors/index.json) and [inventory examples](janus-2.0/books/index.json).
- Run the [interoperability suite](janus-2.0/STRESS.md#independent-and-formal-checks). Compare successful results, rejection codes, digests and required report fields.
- Compare the [WD42 policy readers](janus-2.0/trials/wd42/README.md). The first comparison found differences in historical priority and plan hashing. The record identifies the corrections and gives commands to repeat the comparison.
- Review the [cross-language evidence](janus-2.0/STRESS.md#wd23-independent-trial). A coding agent built the [WD23 JavaScript reader](janus-2.0/trials/wd23/README.md) from the six WD23 normative texts alone. Its first submission matched on the tested cases. The [WD22 record](janus-2.0/trials/wd22/README.md) documents the earlier correction to coin identity. The formal workflow compares the core model in Lean with both Python core readers and the WD23 JavaScript reader. WD22 corrects a [WD21 verification error](janus-2.0/trials/wd21/README.md#later-findings). See the [WD20 discrepancies](janus-2.0/trials/wd20/README.md#later-findings) on scores and asset histories and the [WD21 resource boundary](janus-2.0/trials/wd21/README.md#file-size-limit).

For each comparison, record the exact revision of both readers and the profiles under test. The [review record](janus-2.0/PROCESS.md) distinguishes independent implementations from revisions of an earlier reader.

## Versions and contributions

**2.0** is a working draft. Cite the draft identifier and exact revision when reporting a result. The [draft guide](janus-2.0/README.md) covers changes and migration. Under the [proposed review process](janus-2.0/PROCESS.md), a stable release requires independent implementations to agree on the applicable results, errors and digests. Maintainers have yet to adopt that process.

**1.0** is the [historical JavaScript language](janus-1.0/README.md). To check an earlier distribution, keep its original engine, inputs and result. A [translation to 2.0](janus-2.0/STANDARD.md#11-ens-and-legacy-plans) can change the winners.

To [propose a change](janus-2.0/PROCESS.md#a-change-request), include a small plan, the result or error you expect and the rule you would change. Show whether anyone gains or loses an award.

[Documentation history](CHANGELOG.md) · [Apache License 2.0](LICENSE)

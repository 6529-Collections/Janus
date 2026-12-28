# Operations and linked awards

The [standard](STANDARD.md) defines how to select recipients and allocate awards. This annex extends those rules to scores, portfolios, holding periods, earlier awards and overlapping groups. The distinction between selection and allocation matters throughout. A `match` can fill every seat in a group. A subsequent grant determines how many units those recipients earn.

Every step has an ID in `id` and the specified `op`. Each operation below defines its additional fields. The standard defines the field types, error order and common inputs. Sections marked Example are informative.

Every step produces an immutable result. Numeric steps return a table and a sequence of its keys. An omitted value never means zero except where an operation explicitly defines that default.

**Janus 2.0 · Working Draft 40** · Normative annex · `2.0-wd23`

## 1. Calculate a score

`calc` takes `from` (sequence), `fn` and `args` (nonempty ordered array). For each candidate, evaluate every argument. With no candidates, perform the static checks but no per-candidate domain tests, even for constants. See [empty](vectors/empty-negative-root.plan.json) and [populated](vectors/populated-negative-root.plan.json) square roots. Preserve the input sequence order. Each argument has one of two forms.

- `{"constant":"10"}` contains a Signed constant.
- `{"input":"art"}` names a numeric table. A missing candidate raises `E_MISSING`. The optional additional field `"missing":"zero"` explicitly substitutes zero for that argument. A missing table reference always fails.

Use exact integer intermediates. Every step's final numeric values `MUST` fit Signed. Shape or argument count errors are `E_SCHEMA`. A nonpositive divisor, negative square root argument or reversed clamp bounds gives `E_DOMAIN`. Detect missing values before domain errors, and domain errors before output range violations.

| Function | Arguments | Result |
|---|---|---|
| `add`, `mul` | One or more | Sum or product |
| `sub` | Two | First minus second |
| `div` | Two | Floor of first divided by positive second. −1 divided by 2 gives −1. |
| `min`, `max` | One or more | Smallest or largest |
| `sqrt` | One | Greatest nonnegative integer whose square does not exceed the argument |
| `clamp` | Value, lower, upper | Raise to lower if smaller, lower to upper if larger |
| `percentile` | One | Position in the candidate population in basis points, with equal values sharing their mean position |

For percentile, let N count candidates, L count strictly lower values and T count equal values, including this candidate. For N greater than one, return floor(5000 × (2L + T − 1) / (N − 1)). One candidate gets 10000. An empty population produces no rows. Filtering before the calculation changes the population. Compute each criterion separately before weighting. Authors `MUST` state the units and rationale for combining different metrics in publication materials.

**Example.** [Composite standing](vectors/composite-rep.plan.json) adds TDH to a bounded REP bonus. [Four metrics](vectors/four-metrics.plan.json) filters at level 20, then weights TDH, art REP, curation REP and NIC percentiles at 40, 30, 20 and 10. The common factor of 100 is immaterial for ranking. [Quadratic weighting](vectors/quadratic.plan.json) turns 100, 10000 and 1000000 into 10, 100 and 1000 tickets. A weighted draw uses the same table as its weights.

## 2. Compare portfolios

### 2.1. Breadth and full sets

`breadth` takes `sources`, an array of distinct sequence references. Count one for every source including the recipient. Emit the union in ascending recipient order with the counts as values. Duplicate references fail. If two distinct references overlap, both count. To count artists, first union all contracts and works for each artist into one sequence. The issuer `MUST` publish the classification. The executor cannot determine independently whether two pseudonyms refer to one person.

`measure` with `metric` equal to `sets` counts complete copies of the specified set under [section 6.1](STANDARD.md#61-measure-holdings). For sets across tables use `calc` with `min` on the common membership or use explicit zero for missing quantities. Use `quantities` on a grant for one award per set.

- [Artist breadth](vectors/artist-breadth.plan.json)
- [One spot per full set, up to ten](vectors/full-sets.plan.json)

### 2.2. Equivalent coins across networks

`portfolio` takes `sources` (distinct references to positive `balances` or `coin6529` tables) and `policy` (Text). The policy declares a one-for-one equivalence between display units. State the chosen population and treatment of backing assets, escrow and wrapped tokens. Publish the cutoffs and justify the equivalence. A mere ticker match is insufficient evidence.

Reject repeated source IDs with `E_DUPLICATE`. Reject a repeated asset with `E_PORTFOLIO`, even at a different height. EVM asset identity comprises chain, kind and contract when applicable. Native coin identity comprises network ID and asset ID.

Use the maximum decimals D over all referenced tables. Map wallets and apply grouping within each source first. For each recipient in the union, sum each atomic balance multiplied by 10 raised to (D minus that source's decimals). Absence in a sparse balance input contributes zero. Emit the union in ascending recipient order. The result has D decimals. Check the final sum against Uint.

This rule cannot establish the market value of dissimilar coins or detect economic double counting across different IDs. Publishers `MUST` disclose incomplete tables. A portfolio requiring conversion rates needs an explicit conversion policy and inputs outside this operation.

- [600 on one chain plus 400 on another](vectors/cross-chain-sum.plan.json)
- [One atomic unit short](vectors/cross-chain-below.plan.json)

## 3. Time and prior participation

### 3.1. Historical balances

A history `MAY` include `network` (Chain). Without bindings, omission means quantities already expressed for destination subjects. An explicit network without bindings `MUST` equal the destination. With bindings, the source is the calendar network and an explicit network `MUST` match it. An incompatible network gives `E_TIMELINE`, including for empty histories. Invalid Chain syntax or range gives `E_SCHEMA`. Raw wallet histories from a different network require a calendar. Document any prior projection. A network label alone cannot perform a conversion.

A `history` input can specify a `bindings` reference under the [identity annex](IDENTITY.md). Its remaining fields are `id`, `kind`, `source`, `method`, `start`, `end` and `rows`. Source and method are Text. The interval uses Uint Unix seconds, includes start, excludes end and requires end greater than start. Document the asset, unit, event source, full interval, opening rule, event ordering and mapping policy in the source and method. For a history with neither `bindings` nor `asset`, each row uses the destination address form. If either field is present, each row uses a raw EVM wallet address. Apply this syntax check before checking network compatibility. There is no implicit network lookup. The input can represent a balance of a coin, a token, or a previously documented derived quantity.

### Asset histories

A history `MAY` add `asset` for a raw EVM holding. Require an explicit EVM `network` and the exact `native`, `erc20`, `erc721` or `erc1155` output unit shape and bounds. Use a specific token ID for an NFT. ERC-721 opening and change values must be zero or one. Shape and range failures give `E_SCHEMA`. A structured history describes atomic quantities for raw wallets on that chain before any calendar mapping. Enforce EVM wallet syntax even without `bindings`. For an Ethereum asset history with a 6529chain or external destination and no calendar, a principal or alias in a row gives `E_SCHEMA`. With valid wallet rows and no earlier failure the network mismatch gives `E_TIMELINE`. The same mismatch applies to an empty history. Leave asset absent for derived quantities and other networks. Document those in prose as before.

Compare every pair of structured rows for the same network, asset identity and raw wallet, including unused histories. Apply the rule within a plan, across all book plans including evidence, and across the reachable ancestry graph. For a nonempty overlap require equal decimals where applicable, equal balances immediately before the overlap and identical effective changes inside it. Compare each numeric (at, index) and resulting value. Ignore changes repeating the previous value. Include the start and exclude the end. Omitted rows assert nothing. A conflict gives `E_BINDING` in the snapshot pass. The graph-wide display rule also covers disjoint windows. Review wallet coverage separately.

For ERC-721 require at most one distinct raw wallet with value one per network, contract and token ID across this same scope. Count overlapping observations of one wallet once. At each second retire ending windows and add opening observations together before the first event. Check ownership then and after each numeric (at, index), applying all changes at that key together. A transfer can debit and credit at the same key. Adjacent windows need no continuity. Two concurrent owners give `E_BINDING` even when they resolve to the same principal.

### History rows and time metrics

A row has `address`, `opening` (Uint balance immediately before the interval's first event) and `changes`, a possibly empty array of objects containing Uint fields `at`, `index`, `value`. The `value` is the balance after that event. The field `at` gives a second inside the interval and `index` orders changes within that second. Require strictly increasing numeric (at, index) pairs per row. Each raw address occurs once. Include explicit zero rows for candidates known never to have held an asset. Missing accounts have no history. Histories are usable only through a `time` step.

Group rows using the selected group table and sum opening balances by representative. At each distinct (at, index), apply all its member changes together. The net effect of an internal transfer can be zero. Check the opening total and every resulting total against Uint during each consuming `time` step in execution order. Validate shape, bindings and coverage even for unused histories. An unused history has no aggregate range check. The issuer `MUST` assign the same event key only to changes that are simultaneous for this rule. With a `bindings` reference apply the [time-varying binding rules](IDENTITY.md) instead of fixed grouping. Supply the ordering and evidence needed to reproduce simultaneous changes.

Readers compare values only during the overlap between two history windows. Touching intervals share no included positions. Before treating two adjacent histories as continuous evidence, reconcile the first closing balance with the next opening balance. Apply any change at the shared boundary to the second window. Do the same for adjacent identity calendars. A successful replay alone cannot establish that continuity.

**Deriving event positions.** The issuer chooses the observation unit. Report it in `method` with the rule for deriving each index. For an EVM log history, order blocks by height within each second and logs by transaction and log order within each block. Number the ordered events from zero within the second. Keep both sides of one transfer at the same position. For transaction or block histories, group changes by transaction or block first and report the final balances for that unit. Keep indices consistent across wallets, assets and overlapping windows. Retain the source positions and the mapping to event keys. A plan using end-of-block balances cannot support a claim about uninterrupted ownership between logs. The [internal transfer](vectors/internal-transfer.plan.json) preserves the group balance. With [separate positions](vectors/brief-interruption.plan.json) the group briefly falls below the threshold.

`time` requires `history` (reference to the history input) and `metric`. Only duration and continuous require the additional `threshold` (positive Uint). Emit in ascending recipient order.

| Metric | Exact result |
|---|---|
| `min`, `max` | Extremum over opening and every post-event balance, including distinct changes in the same second |
| `average` | Floor of the sum of balance × seconds at that balance divided by interval length |
| `duration` | Total seconds at or above the threshold |
| `continuous` | Seconds at or above threshold in the final uninterrupted stretch. Zero when below at the end. A dip and recovery in one second resets the start of that stretch. |

**Example.** If an owner sells at second 40 and buys again at 70 in a 100-second window, duration is 70 and continuous is 30. To demand no interruption, require the minimum throughout the interval. To establish first ownership, test a maximum of zero over a complete lifetime including creation. Endpoints alone cannot establish either assertion.

- [Duration](vectors/holding-duration.plan.json)
- [Continuous](vectors/holding-continuous.plan.json)
- [First ownership](vectors/first-time.plan.json)
- [Internal transfer](vectors/internal-transfer.plan.json)

### 3.2. Reusing an award

A `record` carries an earlier result into the current plan. The original plan supplies two facts that the allocation rows alone cannot establish. Its unit gives meaning to the amounts and its choice of population determines whether the result records entrants who lost.

A `record` input can add `index` alone or with `bindings` under the [identity annex](IDENTITY.md). Its required base fields are `id`, `kind`, `source`, `method`, `at` (Uint Unix second), `result` (a complete successful `2.0-wd23` result) and `resultHash` (Digest). Source and method are Text. Name the original event, entrant evidence and exact original plan. Without dated attribution the recorded chain `MUST` equal the current output chain. Dated attribution requires the original EVM chain of the calendar.

A record is a sequence of winners in ascending subject order and a numeric table of their positive totals across all phases. A delivery address never replaces the winning subject. Always check the original plan unit before using numeric totals. The result binds its plan by digest and carries no unit. Quantities remain raw counts without rescaling.

#### Checking the award unit

A record `MAY` declare `expectedUnit`. If present, validate it as a complete [unit object](STANDARD.md#4-plan-and-accounting-unit) for the embedded result’s chain, including all domain, syntax and range checks on unit fields. A malformed unit gives `E_SCHEMA`. This assertion has no budget of its own. It adds no currency observation, mapping or profile requirement to the child. It does not change record values or the embedded result digest.

When replaying links or an inventory book, compare each expectation against the original parent plan’s unit. Require equal keys and values recursively, ignoring object key order. A mismatch gives `disagreement` in link mode and `E_LINK` in a book. Check each incoming edge, including unused inputs and repeated references. An omitted expectation imposes no unit comparison. Standalone execution cannot establish the parent unit and does not compare expectations across records.

#### Validating an embedded result

1. Validate the entire embedded success shape at `E_SCHEMA` before reference checks. Require the `2.0-wd23` version, a valid Chain within range, and a valid plan digest. Require allocation and grant fields within their individual Uint bounds and positive allocation amounts. Require allocation recipients and delivery subjects in the **embedded** chain's domain and valid wallet syntax. Forbid `deliveries` even when empty on an external result. Match recipient syntax has the exception below. The parent determines which optional outputs occur.
2. For an embedded match row, test the syntax of its recipient against the union of the three address forms first. Malformed syntax gives `E_SCHEMA`. A valid address from the wrong domain for the recorded chain gives `E_RECORD` during consistency checks, even when the digest is correct.
3. An ordinary record can supply `historicalGroups`, an ID naming a `groups` input in this plan. The input can appear anywhere in the input array. An unknown or wrong-kind ID gives `E_REF`. Combining `historicalGroups` and `bindings` on one record gives `E_SCHEMA`. The plan root cannot supply `historicalGroups`. A record cannot supply `entered` outside the embedded decision. Either misplaced field gives `E_SCHEMA`.
4. A bad sum of individually valid scalars is a consistency failure, `E_RECORD`. Apply the repeated decision rule in [historical attribution](IDENTITY.md#3-earlier-rounds-and-linked-awards). Verify the digest. Check sorted unique (phase, recipient) pairs and every winner's presence in the embedded roster when present. Check award and grant sums agree within Uint, each grant's awarded plus unused fits Uint, and all match and grant step IDs are distinct. Where present, delivery subjects equal the sorted distinct winners. Each match uses distinct recipients on the same network. Treat these consistency failures as `E_RECORD`.
5. For ordinary records apply that record’s `historicalGroups` once if specified, keeping any address absent from that table. Otherwise keep the original address. For dated records, use the subject at the specified event instead. Sum awards by representative and deduplicate entrants. Each representative has at most one win and one entry for each record. A later inventory release does not rewrite the result. Counting both the original win and a separate reissue can count two wins. Choose and disclose the records that define the intended history.

An embedded decision requires Uint `at` and `index`. Only `entered` is optional. When present it is an array, possibly empty, of addresses in the embedded chain domain. Shape violations give `E_SCHEMA`. Match the decision second and effective index to the record even without a roster. When the embedded decision includes entrants, require them in strictly ascending order. Violations give `E_RECORD`.

Use the embedded roster for attribution when present, even when it is empty. Otherwise use only distinct winning addresses. A participation step using `entries` or `losses` `MUST` use only records with an embedded decision containing `entered`, otherwise give `E_RECORD` in the static record pass. A win count or a direct winner reference needs only the awards. Apply any [successor lookup](IDENTITY.md) after historical checks.

#### Verifying the parent plans

A record binds a previous output. To verify the link, replay the exact parent plan and compare the entire result. A verifier claiming verified ancestry `MUST` follow all referenced parents, require successful byte-equivalent canonical results, detect cycles and report missing sources as unavailable.

After successful replay, check snapshot bindings under [Standard section 5.2](STANDARD.md#52-snapshot-and-cross-chain-selection). Then compare [decision facts and attribution](IDENTITY.md) across the root and the union of all reachable parents, including unused record edges. Compare siblings and ancestors together. Snapshot conflicts give E_BINDING. Decision conflicts and impossible asserted positions of parents without decisions give E_RECORD, even when every result matches. An unrelated file outside that graph contributes no decision facts.

A matching digest of a supplied result alone cannot establish authorship or eligibility. Verify entry evidence independently. The supplied evaluator's `--links` mode checks parent files by computed plan digest.

| Validation pass | Scope | Failure |
| --- | --- | --- |
| Shape and explicit decision cutoff | Complete plan and embedded fields | E_SCHEMA |
| Identifier, reference, duplicate and mapping checks | All inputs and steps in standard order | E_ID, E_REF, E_DUPLICATE, E_MAP |
| Calendar, raw facts and grouping | All rows including unused inputs | E_TIMELINE, E_BINDING, E_GROUP |
| Result consistency, entrant sets, positions and participation | All local records before successor lookup for historical equality | E_RECORD |
| Portfolio asset identity | Repeated asset in one portfolio | E_PORTFOLIO |
| Input sums | Grouped balances and scores above Uint | E_OVERFLOW |
| Parent replay | Whole graph in the order in Standard section 8 or Inventory section 3 | Link status or E_LINK |
| Graph consistency | Source views, then decision consistency and asserted positions | E_BINDING, E_RECORD |

#### Counting entries, wins and losses

`participation` takes `from`, `records` and `metric`. Supply an array of record IDs in strictly increasing (at, index) order with distinct plan hashes. Treat an absent index as zero. A time or reuse conflict gives `E_RECORD`.

For each current candidate start all counters at zero and scan records in order.

- A missed event does nothing.
- An entry increments entries.
- A win increments wins and resets losses to zero.
- An entered loss increments losses.

Return `entries`, `wins` or `losses` in candidate order. The window starts at the first supplied record. Publish its coverage.

Excluding past winners from a new list establishes only that the remaining candidates did not win. To require prior entry, filter on a positive `entries` count from a committed roster.

**Example.** The [entry history](vectors/loyal-entrant.plan.json) grants one ticket plus the loss count. For a separate weighted draw, clamp that value to six before using it as a weight. A win resets the next draw to one ticket. A current candidate with no prior entries also starts with one. To require prior participation, filter on entries first. For several prizes, reuse one record in separate plans. A numbered native NFT plan can select a different winner from the same ordered record for each serial. Use a [shared inventory book](INVENTORY.md) to check aggregate supply and unique serials. The issuer separately checks delivery.

- [Entry history](vectors/loyal-entrant.plan.json)
- [Coins](vectors/linked-coins.plan.json)
- [An edition](vectors/linked-edition.plan.json)
- [First serial](vectors/linked-serial-1.plan.json)
- [Second serial](vectors/linked-serial-2.plan.json)

## 4. Selection, quotas and inventory

### 4.1. Seeded ties

A `rank` step `MAY` include `tieSeed` (seed). Compare the stated numeric criteria exactly as in [section 6.3](STANDARD.md#63-order-and-take). Only when all compare equal, compare the 32-byte SHA-256 digests of the ASCII string below in ascending unsigned byte order. Substitute the literal seed, step ID and canonical recipient, with no brackets or trailing newline. If the digests also tie, use ascending recipient ID.

```
janus:2:tie:<tieSeed>:<id>:<recipient>
```

A lower-ranked entrant cannot change this order. Reusing a seed and step ID repeats the same tie priority across populations. Use distinct independently selected seeds for unrelated lotteries. The seed provenance rule in [section 10](STANDARD.md#10-privacy-security-and-extensions) applies.

[47 leaders and a 20-way tie for 3 places](vectors/last-three-of-fifty.plan.json)

### 4.2. Overlapping communities

`match` takes `groups`, an ordered array of objects with `input` (distinct sequence reference) and `seats` (Uint). Each recipient can fill one seat across this step. Fill as many seats as possible. This precise search picks a deterministic maximum-cardinality assignment. It protects the number of seats already filled in earlier groups. A reassignment can change their occupants. It does not maximize an aggregate preference score.

1. Start with no seats. Process groups in order. In a group, attempt its seats one by one, up to the smaller of capacity and candidate count.
2. For each new seat, discard the previous search's visited set and predecessor links. Start a FIFO queue containing that seat. Mark the seat visited. For each dequeued seat, scan its group's candidate sequence in order.
3. When a candidate is occupied, skip it immediately if its seat is already visited, including the current seat. Otherwise mark that seat visited, record its predecessor seat and connecting candidate exactly once, and enqueue it. Never replace a recorded path. When a candidate is free, immediately stop searching.
4. Assign the free candidate to the seat being scanned. Working back along predecessor links, give each predecessor the candidate displaced at the previous step until the new seat is filled.
5. If the queue empties without a free candidate, discard the new seat and skip the remaining attempts for this group. Continue with the next group.

Emit recipients by successful seat creation order after all reassignments. Append one `matches` report with `id` (step ID) and `rows` containing `{group,recipient}` in that order. Group is the input ID. An empty match produces an empty row array. Matching alone consumes no budget. Use its output as the source of a grant or subsequent selection.

**Example.** With one seat per group and lists [A,B], [B,C], [A,B], the first two seats initially hold A and B. The third search queues both occupied seats. The first cannot rewrite the path to the second. When the second reaches C, B moves to the third. Emit A, C, B. Taking one selects A.

[Two groups competing for one member](vectors/overlap-match.plan.json)

### 4.3. Budget, per-person limits and variable awards

Optional `perRecipient` is a single plan-wide Uint ceiling across all phases. Keep totals by final subject, initialized to zero. Deduct only actual awards from budget and personal room. The total is checked before any delivery routing.

`account` takes `from` and `metric`. For each candidate report `awarded` so far, `room` (ceiling minus personal total) or `remaining` (same unspent global budget for each). Preserve order. The latter two need their respective declared limits. A missing required limit produces `E_REF`. The alternative `take` with `remaining` set to true uses the unspent global budget as a count, useful for one-unit awards. It does not subtract individual ceilings.

#### Grants in rounds

Every grant rejects negative requests with `E_DOMAIN`, including a grant in rounds. Zero requests get no award. A `grant` with optional Boolean `rounds` set to true grants up to each candidate's request. Reduce demands to available personal room. Spend at most the smaller of the step cap and remaining budget. In the absence of an explicit budget, use remaining Uint capacity for rounds. Give one unit to each candidate with unmet demand in sequence order, repeating until capacity or demand is exhausted. An equivalent implementation finds the largest affordable number of complete rounds bounded by the highest demand, then makes one partial pass. Rounds count only this step's awards. Past steps affect available inventory and personal room.

#### Proportional splits with a ceiling

For a `split` with a ceiling, calculate the remaining room for each recipient. Start with the full step cap and original weights. If no candidate remains, report any unspent amount as unused.

Otherwise compare each remaining recipient's exact proportional share against room **before rounding**. For every recipient whose share meets or exceeds their room, allocate precisely their room, subtract the total of these allocations and remove them together. Repeat until no such recipient remains.

Apply [section 6.5](STANDARD.md#65-grant-and-split) largest remainder once to the residual budget and remaining weights. Reject a split if actual cumulative awards exceed the plan budget. Even when capacity is zero the normal positive-weight checks apply.

- [Fair rounds](vectors/fair-rounds.plan.json)
- [50, 25, 25](vectors/redistribute.plan.json)
- [Unfillable budget](vectors/unused.plan.json)
- [Earlier awards count](vectors/prior-awards.plan.json)

## 5. Identity and delivery

Apply the same-view binding check in [section 5.2](STANDARD.md#52-snapshot-and-cross-chain-selection) across every mapped table. Network, state and wallet together determine the binding. A changed rule label cannot disguise a different recipient at the same view. A verified identity policy `MUST` also check the authenticity and completeness of the binding records. The [identity annex](IDENTITY.md) defines historical ownership changes.

A plan `MAY` include `delivery`, an array of objects containing `subject` (destination subject) and `wallet` (nonzero 20-byte wallet in the EVM address format). Subject keys are unique. A row can name an unsuccessful candidate. Every actual winner `MUST` have a row when delivery is declared. Omit nonwinners from the result. Emit `deliveries` as the corresponding rows sorted by subject. Without a declaration omit this field and make no routing assertion.

Two distinct principals can nominate the same wallet. Their original entitlement rows and ceilings stay separate. No delivery table changes eligibility, grants authorization or establishes that any wallet can redeem an award. Verify delegation and settlement permissions independently.

- [Shared wallet](vectors/shared-delegate.plan.json)
- [Conflicting bindings](vectors/reject-binding-conflict.plan.json)

Delivery wallets are interpreted on the plan destination network, including owner wallets for a native principal. Cross-network routing requires a separate claim policy where supported.

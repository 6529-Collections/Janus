# Identity over time

With a binding calendar, a wallet's balance belongs to the subject bound to it at each event. A new binding moves the current balance for future calculations. It gives the new subject no earlier holding time, entries or wins.

This annex supplements the [operations](OPERATIONS.md) rules. A calendar describes which subject received credit for a wallet at each event. A record identifies an earlier decision. A successor table determines who inherits credit in the current plan after the original attribution checks.

**Example.** A wallet holds 100 coins for 90 days. It joins a 6529 principal exactly 45 days into the period. That principal receives 45 qualifying days. It [misses the 90-day requirement](vectors/new-day-45.plan.json) and [meets a 45-day requirement](vectors/new-day-45-exact.plan.json). A delivery authorization has no effect on these numbers.

**Janus 2.0 · Working Draft 38** · Normative annex · `2.0-wd23`

## 1. Binding input

A `bindings` input supplies a complete calendar for the included wallets. It is neither a numeric table nor a selection sequence. A plan can contain at most one such input per source network. Use the following fields, all required. Apply the standard's UTF-8, address, Uint and digest rules.

| Field | Meaning |
|---|---|
| `kind`, `id` | Literal `bindings` and the input ID |
| `network` | EVM or 6529chain source Chain of the owner wallets, never an external scope |
| `source`, `method` | Text identifying the event source, scope, ordering, source cutoffs and treatment of bindings |
| `evidence` | SHA-256 digest of the published source evidence bytes. The synthetic examples use the canonical raw timeline row array. |
| `start`, `end` | Uint Unix seconds, start included and end excluded. Require start below end. |
| `rows` | Array of wallet timelines, possibly empty |

Each row has a unique `address` (the nonzero 20-byte owner wallet), an `openingSubject` and an ordered `changes` array. The `openingSubject` field gives the binding immediately before the first event at `start`. Each change has `at` (Uint Unix second inside the interval), `index` (Uint event index within that second) and `subject` (new binding). Require strictly increasing numeric pairs (at, index) per wallet. The change array can be empty. The last binding continues until replaced or the exclusive end. Coverage asserts that no other change occurred during that interval. This applies even to unused portions of a calendar. Two overlapping calendars that conflict in a later portion can invalidate an otherwise consistent book.

A subject is a destination principal for 6529chain, a destination address for EVM, a scoped alias for an external destination, or the literal `unbound` for a known period without a binding. Missing evidence is never an unbound assertion. An issuer `MUST` disclose the source and completeness of the timeline and how events share an ordering with balance changes. A replay verifies the supplied timeline. It cannot authenticate an external binding, catch a missing event or infer the rules for synchronizing independent networks.

## 2. Historical holdings

To apply a calendar, add `bindings` (ID of that input) to a `history` input. The history's row addresses then identify raw wallets on the calendar's network. Require coverage of the complete history interval and an explicit timeline for every included wallet. A calendar can cover a wider interval and additional wallets. Without this field, the [fixed grouping rules](OPERATIONS.md) still apply. A static group credits the representative for the full interval, even if membership changed. Use a calendar for event-time attribution.

**Calendar coverage.** A calendar end is a coverage boundary. A dated change is a claim about an event. Execution can accept unused changes after the decision, even at a later index in the same second. A reviewer `MUST NOT` certify that such a calendar was observed by the decision position. For a prospective draw, publish the calendar as known at commitment. End the calendar at the latest required history end or one second after the latest cited record, whichever is later. Cover only intervals for which the issuer can support every binding. A prospective draw cannot rely on a future observation.

1. Resolve the binding immediately before the history window using changes strictly before its start. Initialize each wallet with the opening balance declared for that window. Count each bound balance once for its subject. Retain unbound balances without crediting anyone.
2. Merge each wallet's binding changes and balance changes in numeric (at, index) order inside the history window. For each key, subtract its old balance from its old subject if bound. Apply all changes at that key, then add its new balance to its new subject if bound. If only one field changes, carry the other forward.
3. Combine all wallet deltas for each subject at that key **before sampling**. Observe no intermediate state within a single event. Two distinct events in the same second can still break a continuous streak. Apply the history arithmetic checks even for zero-duration states.
4. Include every subject bound to a supplied wallet during the window or at its opening. Its balance is zero whenever no included balance belongs to it. Measure over the full window, including those zeroes. Do not divide an average by bound time alone. Do not give a principal an implicit row when there is no evidence for it.
5. Return the selected time measure in ascending subject order under [section 3.1](OPERATIONS.md#31-historical-balances). In particular, `continuous` counts the final uninterrupted qualifying stretch. The minimum observes the opening state as well as all subsequent events. An opening of zero followed by a binding at the first second can therefore have a minimum of zero and full elapsed duration.

**Example.** A 100-unit wallet belongs to P for 40 seconds, Q for 45 seconds, and no one for 15 seconds in a 100-second window. Average credited balances are [40 and 45](vectors/new-average.plan.json). The unbound 15 seconds earn no credit. An [atomic swap](vectors/new-swap.plan.json) preserves both subjects' balances. A [later event within the same second](vectors/new-momentary-gap.plan.json) exposes an intervening low balance.

## 3. Earlier rounds and linked awards

For an ordinary record without a calendar, a well-formed embedded chain different from the plan destination gives `E_RECORD` during result consistency checks. For a calendar record, a well-formed embedded chain different from the calendar network gives `E_TIMELINE` during coverage checks.

Two different rounds can map the same wallet to different representatives. Supply a separate `historicalGroups` reference on each ordinary record whose original attribution requires it. Repeated citations of the same decision still have to agree.

A `record` can add `index` (Uint) on every network. Optional `bindings` (calendar ID) requires an explicit index. The calendar record uses the calendar's EVM source network and its embedded result `MUST` have that chain. Entries and winners then use source wallet addresses. Native results already name principals. Use the ordinary record form for those results. The calendar must cover the record second.

Verify the original result against its original plan before claiming the link. For attribution, use the latest binding at or before (record.at, record.index). A binding at that exact key applies to the round. Use the recorded decision event. A later delivery leaves that attribution unchanged. Every address used for attribution must have an explicit, bound subject. If a round includes an unbound address in that set it cannot use this form. Preserve it as a wallet-level record or publish a separate documented eligibility decision. Never silently drop a committed entrant. When the original decision grouped wallets, the recorded representative alone carries the award. Inspect the original grouping before using its calendar.

Sum winning amounts for each resolved subject. Count at most one entry and one win per subject for that round, even when two of its wallets entered. A win resets the loss streak. A later change cannot move that event to the wallet's current principal. Require strictly increasing (at, index) pairs for participation steps. Omission means index zero.

### One account of a decision

Use the embedded result's `planHash` as the decision key. Inspect every record, including unused inputs. For each key require all of the following.

1. The same `resultHash`, second and **effective index**. A record without an index asserts zero. Never infer another position from a different copy.
2. The same resolved subject within each destination chain or external domain for **every address in the attribution set**, including committed entrants who lost. Derive that set from the common result. Use the embedded decision roster when present, otherwise only distinct winners.

For each ordinary record apply its optional `historicalGroups` lookup once, retaining each address absent from that table. If omitted, keep every original address. Neither `groups` nor `successor` changes this check. Resolve a calendar record at its event by the named calendar. Compare the resulting address for each entrant, even if the resulting set of winners would be unchanged.

Return `E_RECORD` on conflict. Apply this check within one plan, across all evidence and active plans in a [book](INVENTORY.md) and across the root and every reachable parent when [verifying ancestry](OPERATIONS.md). Compare calendars over their full overlap before checking attribution at the cited event. Different local input names, methods, calendar names and later ownership changes are permitted. A single participation step still forbids repeated plan hashes, even for consistent records.

### Later consolidation

A follow-up `MAY` identify a groups input in the plan field `successor`. First check historical attribution exactly as above, before this lookup. Then for all records in this plan only, map each resolved subject once through that table, keeping it unchanged if absent. Sum winner quantities and deduplicate entrants and winners under these final keys for execution, including numeric record references and participation. Two prior entrants now sharing one key receive one entry. If either won, the combined key won. Different plans can use different successor policies.

This lookup leaves candidates in other inputs unchanged. Use `groups` to combine current inputs and `successor` to combine records. Both fields can name the same table.

**Current candidates.** After successful root execution in plan verification, including links-only, the verifier `MUST` report `successorSources` if any successor source still appears among the root's current candidates. Return distinct addresses in ascending order. Compare the keys of all set, list, score, balance, holdings and native table inputs after wallet minima, mapping and current grouping, even on unused tables. Include every `time` step's output keys. Exclude records, other step outputs and raw histories. Omit the field when empty. This warning has no effect on the result. Authors must express current candidates under the intended keys. As for every groups table, chains and self-links within the table fail with E_GROUP. The calendar restriction below still protects dated balance history.

**Example.** A and B entered, and A won. Later both join P. Keep their original record unchanged. Use a successor table mapping A and B to P, and include P among current candidates. P has one win and no losses. An older book can continue to show A and B separately.

| Example | Outcome |
|---|---|
| [The same win as a wallet and a different owner](vectors/one-wallet-two-modes.plan.json) | `E_RECORD` |
| [One committed loser changes owner](vectors/wd11-committed-conflict.plan.json) | `E_RECORD` |
| [One copy omits the index required by the embedded decision](vectors/same-round-two-orders.plan.json) | `E_RECORD` |
| [One path cites `other` then `lottery`, the second cites `other` then `later`](vectors/same-round-indexed-control.plan.json) | Win last, zero losses |
| [A later transfer](vectors/after-decision.plan.json) | Earlier winner preserved |
| [Conflicting evidence branches](books/calendars-branches.book.json) | `E_BINDING` |
| [Consistent branches](books/consistent-branches.book.json) | One winner |

### Evidence of event order

A publisher `MUST` associate one ordering of events on the original network with the decision. Translate local indices to that ordering before submission. Keep a decision record binding the event ID, exact plan and result digests, time, ordering and position when indexed, and the evidence for the full entrant set. Confirm these facts before endorsing ancestry or eligibility. An executor can detect contradictory copies. It cannot establish which one is true.

**Example.** At second 40, event 1, wallet A moves from P to Q. A winning decision at event 0 credits P. Placing that same decision at event 1 instead credits Q. Citing both positions for the same decision in a single plan fails. Two distinct prizes can rely on the same consistent decision.

- [Before the change](vectors/new-entry-before.plan.json)
- [At the exact change](vectors/new-entry-after.plan.json)
- [Two indexed rounds](vectors/new-entries-at-event.plan.json)

## 4. Consistency and failure order

Apply the standard's static checks, even to unused inputs. A timeline's resolved subject `MUST NOT` itself be a source key in the selected static group table. Check every row, even unused ones. The sole exception is a calendar used by a record and by no history. In that case resolve the calendar at the event, check historical attribution and apply only the successor lookup once. A second grouping pass would rewrite historical identity. Static groups can still be used by unrelated inputs.

| Condition | Error |
|---|---|
| Invalid address, timestamp or range, or changes for one wallet with repeated or out-of-order event positions | `E_SCHEMA` |
| A record specifies `bindings` without `index`, or combines `bindings` with `historicalGroups` | `E_SCHEMA` |
| Missing calendar reference or wrong referenced type | `E_REF` |
| Repeated raw wallet row in the same input | `E_DUPLICATE` |
| Multiple calendars for a network, incomplete window, missing wallet, record source incompatible with its selected calendar or unbound entrant | `E_TIMELINE` |
| Timeline subject also subject to static regrouping | `E_GROUP` |
| A record’s second or effective index differs from the position in its [embedded decision](vectors/time-only-position.plan.json) | `E_RECORD` |
| A sampled aggregate exceeds Uint | `E_OVERFLOW` |

Within a plan, across evidence and active plans in a [shared inventory book](INVENTORY.md) and across the entire reachable ancestry graph, compare calendar rows for the same destination chain, source network and wallet. For each overlapping interval require the same subject immediately before its start and the same sequence of effective changes through the exclusive end. Ignore repeated assignments to the already active subject. Reject contradictions with `E_BINDING`. Disjoint intervals need no equality check. Snapshot checks extend to evidence under [Standard section 5.2](STANDARD.md#52-snapshot-and-cross-chain-selection). Check the entire overlap even outside the cited events.

Calendar events use seconds and event indices. Native roots and EVM block hashes do not, by themselves, establish where a snapshot falls in that order. The source reviewer `MUST` check the correspondence and completeness before claiming a history agrees with a separately supplied snapshot. Only disclose wallet links that the issuer has authority to publish.

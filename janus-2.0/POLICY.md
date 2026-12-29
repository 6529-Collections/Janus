# Janus policy profile

A university can assign places using preferences on both sides. A foundation can fund a proposal only if it can also provide laboratory time. A public workshop can reserve places, expire invitations and promote people from a waiting list. This profile specifies those decisions over a fixed record.

**Janus 2.0 · Working Draft 42** · Normative · `2.0-wd42` · Policy interface 1

The policy interface is self-contained. The key words MUST and MUST NOT have their usual RFC 2119 meanings. The separate `2.0-wd23` interface continues to handle the original plans, books and claims. Do not mix their rows, versions or report formats. A policy executor MUST support sections 1 through 8 except for two optional capabilities. One permits duties (section 2). The other permits divisor apportionment with `dhondt` and `webster` (section 3). The full profile includes both. Identify supported capabilities before exchanging plans. All examples here assume the full profile.

## 1. Interchange

One request is one UTF-8 JSON array. Every object is closed. Braces in field lists name all required members, in any order. Arrays preserve order, including empty arrays unless a rule requires entries. Use only strings for scalars. A valid JSON number, Boolean or null in place of a string is a shape error. Strings use exact Unicode scalar values. Reject duplicate decoded keys, unpaired surrogates, invalid UTF-8, a byte order mark, non-JSON constants and trailing data as `E_JSON`. Accept only JSON whitespace. Evaluate decimal strings with exact integers and compare rational numbers exactly.

- ID is a string matching the entire ASCII pattern `[a-z][a-z0-9-]{0,47}`. A resource, person, group, step or pool has a distinct ID within its own kind. An ID can recur in another kind. Use opaque aliases for real participants.
- N is a string of one to eighteen ASCII decimal digits without leading zeros except `"0"`. P is positive N. Counts, indices, amounts and times in results are also minimal decimal strings, with no output digit limit. Time means integer Unix seconds. Positions start at 1. All ID references are strings. A CLI or batch request with an unknown command, a non-string command or a missing command is a usage error.
- Hash an accepted plan by SHA-256 of its UTF-8 JSON with object keys sorted in ascending ASCII order recursively, no whitespace and no escapes. Valid plans contain only printable ASCII keys and values that need no escaping. Preserve array order. Write the digest as 64 lowercase hexadecimal digits. Compare outputs as typed JSON values ignoring object member order only.

The command name and argument count determine the request shape. Each P or Q below stands for an inline plan, R for a supplied JSON value and X for a person ID. The following arrays are the only requests.

| Request | Result |
| --- | --- |
| `["run",P]` | Receipt under section 7 |
| `["verify",P,R]` | `{"status":"matched"}` if R equals the entire computed receipt, otherwise `{"status":"disagreement"}` |
| `["explain",P,X]` | Individual report under section 7 |
| `["compare",P,Q]` | Counterfactual report under section 7 |
| `["extend",P,Q]` | Receipt of Q after the prefix checks in section 6 |

A CLI MUST accept `policy.py COMMAND FILE...` with the executable name chosen by the implementation. Read P, Q and R as JSON files and X as a literal argument. Print one JSON response and LF. Exit 1 on any error or disagreement, otherwise 0. For `batch` with no further arguments, read one inline request array per LF-delimited input line, including a final unterminated line if nonempty. Emit one JSON response per line in order, with no other stdout. A final LF creates no extra request. Exit 0 despite individual errors. No network, ambient randomness, mutable inventory or local clock can affect a decision.

### Errors and order

Return exactly `{"error":"CODE"}` on failure. Stop at the first failing stage and discard all intermediate allocations.

1. CLI command and arity (`E_USAGE`), then file access (`E_IO`) and JSON decoding (`E_JSON`) per file left to right. For batch, decode the whole line first (`E_JSON`), then check array, command and arity (`E_USAGE`). Check the literal X shape next (`E_SCHEMA`).
2. For each plan argument in order, complete validation and execution before the next. An object with a `janus` member other than the required string gives `E_VERSION`. All other document defects, including unknown fields, duplicate IDs, bad references, inconsistent bounds, cycles, malformed events and limits on array sizes, give `E_SCHEMA`. Validate the entire shape and all static constraints before executing anything. R is data for comparison only.
3. An otherwise valid plan requiring an omitted optional capability gives `E_UNSUPPORTED`. Then check all algorithm bounds in section 8 (`E_LIMIT`). Execute in step order. A valid request with unsatisfiable mandatory constraints gives `E_INFEASIBLE`. Section 6 specifies dynamic `E_EVENT` failures.
4. Only after all plan executions check the command-specific conditions (`E_REF` for an unknown X, `E_SCOPE` for incompatible comparisons, `E_PREFIX` for invalid extensions).

A host unable to process an in-bounds plan MUST separately report resource exhaustion. It cannot claim a policy error or emit a partial receipt. The reporting channel and encoding are implementation choices.

**Implementation note.** The Python reader uses `{"status":"exhausted"}` for a host limit it can report, such as a JSON decoder running out of stack on a deeply nested value supplied to `verify`. The CLI exits 1. In batch mode the reader reports the affected line and continues when possible. A host failure gives no verdict. Retry the same bytes on a host with sufficient resources. Only section 8 sets the bounds for `E_LIMIT`.

## 2. Plan and state

The plan has exactly `{janus,id,round,resources,groups,people,history,steps}`. Use `"janus":"2.0-wd42"`. The ID identifies the allocation program. The current `round` is P. The other fields are arrays.

| Field | Row and constraints |
| --- | --- |
| `resources` | 1–32 rows `{id,kind,precision,capacity,limit}`. Kind is `right`, `seat` or `duty`. Precision is N from 0 to 18. Capacity and the per-person limit are N. |
| `groups` | Up to 256 rows `{id,parents}`. Parents are distinct group IDs. The directed graph must have no cycle. |
| `people` | 1–10,000 rows `{id,groups}`. Groups are distinct group IDs. |
| `history` | Up to 100,000 rows `{person,resource,round,received,used}`. Each triple of person, resource and past round occurs once. Round is P below the current round. Received and used are N with used at most received. |
| `steps` | 1–64 steps of the forms below. Each has a unique step ID. Every referenced person, group or resource must exist. |

All row sets, pools, lists and collections in the step definitions are arrays. Empty ones are permitted unless a lower bound is stated.

One atomic unit represents 10 to the power of minus `precision` display units. Perform all calculations on atomic units. Each input amount can contain at most 18 digits. At precision 18 the largest capacity is 0.999999999999999999 display units. Choose a lower precision to represent a whole unit or more and record the conversion. A seat always has precision zero. A duty is an optional capability. Its positive quantity assigns a burden such as hours of service. Keep each kind separate and never subtract a duty from an entitlement. No result confers enforcement authority.

Each person counts toward all direct groups and every ancestor, once per group even through a diamond. Group membership does not merge identities. A person can count toward several constraints at once. Enrollment, historical grouping, uniqueness, common ownership and authorizations are issuer assertions. Publish evidence and mapping rules with the plan.

Begin with all capacities and per-person limits untouched. Each award consumes the same quantity from both the global balance of that resource and its remaining limit for the person. Never use another resource to offset a shortfall. All steps see all earlier debits. Use `room` for a person's remaining limit, independent of the global balance. An order or group limit within a step applies to that step alone.

### History and priority

Within the covered interval, combine all applications by the same person for the same resource in a round into one history row. If none succeeded, record zero received. Absence means no application. Before approval the issuer MUST fix the interval, units, opening balances and application criteria. The reader uses only the supplied rows.

For a queue the issuer MUST publish the cutoff and the rule for counting applications. Record one unit for each person in `accepted` at that cutoff. For `declined`, `expired`, `withdrawn`, `pending`, `ready`, `waiting` and `inactive`, the rule must say whether to record a zero or omit the person. Use the designated queue snapshot once. Never add together successive views of the same offer.

- `received` is the gross quantity awarded in that round, summed across steps. Preserve it when a unit is later consumed, expires or passes into a new award. Count a new award in its own round, including any reissued units. Thus `least` measures gross awards across rounds.
- `used` counts units of that award that have been consumed, expired or otherwise retired by the history cutoff. Count each closed unit once. The evidence MUST distinguish actual consumption from other closures. The remaining quantity is available credit.

Compute the following quantities for each person and resource.

- `total` sums received. `last` is the greatest round with positive receipt or zero. `credit` sums received minus used across all rows.
- `losses` counts zero receipts strictly after last. `wait` is the current round minus the earliest such unsuccessful round, or zero if there is none. A skipped round contributes elapsed time but no loss.
- Sorting by `listed` preserves the input sequence. `least` sorts by ascending total. `rotation` sorts by ascending last. `waiting` sorts by descending wait. `losses` and `credit` sort by descending value. All ties retain input order. These six strings are the order choices. Within each ordering operation use the specified resource.

### Carry between rounds

A `share` step with `carry:"unused"` adds the full available credit to each applicant’s request ceiling. The issuer MUST obtain authority to retire that credit in full, even if the new award is smaller or zero. Activation makes the new decision binding. The issuer MUST check that the credited units remain available and retire them exactly once in the same action that activates the plan. If the issuer cannot do both, it MUST NOT activate the plan. A preview, a failed plan or priority by `credit` alone retires nothing.

Keep the approved plan and its history unchanged. In each later history that includes a source row, set `used` to `received` on that row after the carry. Record the new gross award and its own closures separately. Several steps can read the same snapshot under section 3. The issuer closes the source units once for the whole plan. The issuer MUST prevent concurrent use or carry of the same units and keep evidence linking each source award to its retirement. A reader cannot verify those external actions from the plan.

**Example.** A receives five hours in round 1 and consumes two. Round 2 reads `received:"5"` and `used:"2"`. Carry raises A’s maximum from five to eight. A receives and consumes eight. Round 3 records `(received, used)` as `(5, 5)` for round 1 and `(8, 8)` for round 2. A’s total is 13 and credit is zero.

Round 3 has eight hours. A and B have weights 3 and 1, zero minima, maxima of five and personal limits of eight. B has no prior credit. Hamilton with carry gives A five hours and B three. Reusing `(5, 2)` would give A six and B two. Both histories can pass the reader’s checks. The issuer must substantiate which units closed.

## 3. Proportions and representation

A step has `{id,op,resource,cap,method,order,carry,rows}`. Use `op:"share"`. The cap is N. Order is a section 2 choice. Carry is `none` or `unused`. Only a share step permits an extra optional field `guarantee`. Its value g is P. The window consists of rounds from current round minus g through current round minus one, inclusive. If the person applied in every one of the preceding rounds in this window and received zero in each, raise that person's minimum to at least one atom before section 3 calculations. A window extending before round 1 never qualifies. Rows are distinct by person and contain `{person,weight,min,max}` with P weight, N bounds and min at most max. Sort rows using the chosen order. Their positions are the reported ranks.

Every share step reads the same historical rows for the person and resource. Prior awards change the remaining capacity and personal room but leave credit and the guarantee window unchanged. If two steps both apply `unused` to the same person and resource, each adds the full credit to its own maximum. If both apply a guarantee, the second minimum can exceed the remaining room. To apply an adjustment once, specify it in one step only.

A guarantee is a mandatory minimum. Three qualifying applicants cannot share a cap of two. A qualifying applicant with an effective upper bound of zero also makes the whole plan infeasible. Both cases return `E_INFEASIBLE`.

A share step can allocate any kind of resource. Method `hamilton` implements largest remainders. Methods `dhondt` and `webster` implement the optional apportionment capability. An organization or party can appear as a person when allocating seats. These methods also work for hours or duties.

1. The step budget is the smaller of cap and remaining capacity. On `unused` add credit to each maximum request. Leave the minimum unchanged. The upper bound is the smaller of the resulting request and room. Fail with `E_INFEASIBLE` if any minimum exceeds its upper bound or the sum of minima exceeds the budget.
2. Give each person their minimum. For `hamilton`, divide the residual budget among people with headroom in proportion to positive weights. If anyone's exact residual share meets or exceeds their headroom, give all such people their remaining room up to their upper bound simultaneously, remove them, subtract those awards and recompute. Otherwise give each the floor of their exact share, then one more unit to each of the largest fractional remainders until exhausted. Break ties in priority order. Stop on exhaustion of budget or candidates.
3. For the divisor methods give one remaining unit at a time to the highest quotient among rows below their upper bounds. If a row holds s units in this step including its minimum, divide its weight by `s+1` for `dhondt` or `2s+1` for `webster`. Break ties in priority order. Stop when nobody has room or the budget runs out.

Give each row one decision. Use reason `ceiling` when its upper bound is zero, `unfunded` for any other zero award, `filled` for a positive award equal to its upper bound and `partial` otherwise. A ceiling can reflect a zero request.

### Can adding a seat cost someone a place?

**Informative example.** Hamilton lacks house monotonicity. With weights 5, 3 and 1 in listed order, set all minima to zero and all request and personal ceilings to nine seats. Increase both the cap and capacity from four seats to five. Hamilton changes the allocation from (2, 1, 1) to (3, 2, 0). The third applicant loses a seat. The `compare` report includes `{"person":"p2","resource":"unit","before":"1","after":"0"}` for that applicant.

On the same inputs, both divisor methods move from (3, 1, 0) to (3, 2, 0). With fixed weights, priorities, minima and effective upper bounds, each extra unit continues the same sequence of quotient choices. Earlier awards in that step remain in place.

## 4. Funding proposals and bundles

A step has `{id,op,resource,mode,order,rows,quotas}` with `op:"fund"`. Resource names the primary unit. Each distinct applicant has one row `{person,score,min,items}` with N score and P min. Items are a nonempty array of `{resource,amount}` with distinct resources and P amounts. Include the primary resource. The minimum cannot exceed the primary amount. Multiple items require the full primary amount as minimum. Award every item of a bundle together or none.

Mode is `greedy`, `count`, `score` or `priority`. Order admits the section 2 choices for the primary resource plus `score` for descending score and `ratio` for descending score divided by the full primary request. Resolve ties by input position. The ranks are positions after ordering.

Quotas form an array. A quota `{group,measure,min,max}` has N bounds with min at most max. Measure is the string `people` or `units`. Each group and measure pair occurs at most once. Count selected members of the group, or sum their primary awards in this step, respectively. All bounds are inclusive.

- `greedy` requires all quota minima to be zero. In priority order, try each full request. For a single item give as much as possible subject to request, remaining supply, personal room and all applicable remaining group unit maxima. Skip if less than the minimum or a group headcount maximum would be exceeded. Skip a bundle unless every item fits in full. Continue after a skip. Use `capacity` for skipped rows, `full` or `partial` for selected rows.
- All other modes require every minimum to equal the primary request. Consider subsets containing full requests only. A feasible subset respects all quotas, all remaining capacities and every person's room in every requested resource. If none exists return `E_INFEASIBLE`. For `count` maximize number selected. For `score` maximize the sum of selected scores. For `priority` give no numeric objective. Resolve every tie by preferring inclusion at the first differing position in priority order. This also completely orders the subsets in `priority` mode. Reasons are `full` for selected and `excluded` otherwise. A losing row can be feasible in a different portfolio.

To implement a minimum guarantee across the applicants use one constrained step. Splitting it into independent steps can change the answer. The `ratio` rule ranks proposals by one named cost. It never converts hours into currency.

## 5. Preference matching

A step has `{id,op,mode,rows,places}` with `op:"match"` and mode `deferred` or `serial`. Rows are `{person,choices}`, distinct by person. Each choices list gives distinct resources in strict preference order. Places are `{resource,priority}`, distinct by resource. Each is a seat resource. Priority is a list of distinct applicants in strict priority order. Each choice must name a declared place. Every priority entry must name a row. Ties must be resolved before supplying either list. Omission by either side makes the pairing unacceptable.

In both modes one applicant receives at most one seat in this step. Each place can fill its remaining capacity. A pairing needs positive personal room. Use only mutually acceptable pairings with room. The original row position is the decision rank.

- For serial dictatorship (`serial`) visit applicants in row order. Assign each their first available acceptable choice.
- For applicant-proposing deferred acceptance (`deferred`) put all applicants in a FIFO queue in row order. Pop the first applicant. If they have another acceptable choice, propose to the next such place, never repeating an attempt. The place tentatively holds up to its capacity in priority order from its existing holds and the new proposal. Append a rejected or displaced person to the queue. Anyone out of choices leaves the queue. Stop at an empty queue and debit final holds only.

Use reason `assigned` on success, `unmatched` otherwise. For the stability test, consider only mutually acceptable pairs for which the applicant had positive personal room at the start of this step. A pair blocks the outcome when both conditions hold. The applicant prefers that place to their outcome, counting an acceptable place as better than no assignment. The place either has a vacancy or ranks the applicant above an assigned person. With fixed strict priorities and independent capacities, deferred acceptance leaves no blocking pair. Serial order need not satisfy this condition. Do not add lower quotas or couples to these semantics.

## 6. Conditional offers and waiting lists

A step has `{id,op,resource,start,until,ttl,pools,events}` with `op:"queue"`. It must be the sole step. Each offer reserves one unit. Use one resource and one offer per person over the entire replay. Start and until are N with start at most until. The lifetime ttl is P. The frozen record covers all admitted events and deadlines through `until`, inclusive. The `events` array records actions the issuer admitted to the queue. Keep late or refused attempts in a separate evidence log. A reader checks every supplied transition. An invalid transition rejects the entire replay with `E_EVENT`.

Pools in declared order have `{id,seats,order,first,fallback,release,conditional}`. The `seats` value is P. The sum cannot exceed resource capacity. Release is N at least start. Conditional is `yes` or `no`. First and fallback are person ID lists without duplicates within a list. A person can appear in several lists. Independently sort each list by the pool's section 2 order. At and after release append its sorted fallback to its sorted first list, retaining only the first occurrence of each person. Existing offers stay in place.

An event has `{at,person,action}` with N time and action `qualify`, `accept`, `decline` or `withdraw`. Supply nondecreasing times within the frozen interval. An out-of-order or out-of-range timestamp is a static schema error. No wall clock applies. Process events at the same timestamp in array order.

### Replay

Start with all people unseen. Visit start, all releases in range, all event times, all newly scheduled expirations in range and until in increasing time order. Visit each distinct timestamp once. Never iterate over empty seconds.

1. Expire all outstanding offers whose deadline equals the timestamp, in original offer order. An offer at t has deadline t plus ttl. Expiration always precedes an event at that deadline. A confirmed acceptance never expires.
2. Apply all releases effective by that time and refill vacancies. Visit pools in declared order, filling each until full or out of candidates. Offer to the earliest unseen person on the active combined list with positive resource limit. Skip people already offered anywhere, including former holders. A conditional offer starts in `pending`. Any other offer starts in `ready`. Record its pool, original one-based position on that pool's active list and offer time. First-list rank never changes on release.
3. Process events at that timestamp in array order. Refill after **each** event before processing the next one. A person in `pending` can qualify and become `ready`. Only `ready` can accept and become `accepted`. Either pending or ready can decline and become `declined`. Only accepted can withdraw and become `withdrawn`. On expiration the state becomes `expired`. Invalid transitions, including activity before an offer, return `E_EVENT`. Decline, withdrawal and expiration vacate the place. Never reinstate a former holder.

Assign only accepted units. Pending and ready offers hold capacity without an award. All other people receive zero. Return one decision per plan person. Use the final state as reason for every offered person and the rank at offer. For a never-offered person, use reason `waiting` if present on any active list, `inactive` otherwise, with rank zero in either case. A zero personal limit prevents an offer even to someone on a waiting list.

Each transition appends one log row `{at,pool,person,state}` with the new state. For equal timestamps preserve exact processing order. Qualification evidence, identity checks and atomic admission of a new revision belong to the issuer. A valid replay alone cannot rule out a competing branch.

For `extend` both plans must be queues. Q must be identical to P except for until and events. Its until must be strictly later. The prior events must be an exact prefix and every new event must have time strictly greater than the old until. An empty suffix permits time alone to advance the queue. Enforce these conditions even when both final assignments happen to agree.

## 7. Reports

A receipt has exactly `{janus,planHash,decisions,balances,log}`. Use the policy version and the digest of the entire plan. Array order is normative.

- Emit one decision `{step,person,rank,reason,awards}` per participating row in each step, **in step order and then plan people order**, independent of rank. Queue decisions include everyone. Each awards array contains only positive `{resource,amount}` rows in plan resource order. Emit an empty array for a rejection. Step is the step ID. Rank is a decimal string. A person outside a step's rows has no decision for that step.
- Emit one balance `{resource,awarded,held,unused}` per resource in plan order. Awarded totals positive awards, held counts outstanding offers and unused equals capacity minus both. Unoffered reserved seats still count as unused. For non-queues held is zero and log is empty. For queues use the section 6 log.
- `explain` returns exactly `{planHash,person,decisions,log,context}`. For each returned decision add one context row `{step,applicants,selected,ahead}` in the same order. Count all decisions for that step, the ones with at least one award and the ones with a positive rank strictly below this person's rank, respectively. For a queue, ahead is always `"0"` because pool positions are local. Filter the two receipt arrays to X in existing order. Include both even if empty. In deferred acceptance, `ahead` counts earlier applicant rows. It tells you neither how a place ranks the applicant nor how many people won seats ahead of them. Exact portfolio exclusion does not imply personal ineligibility. The individual report exposes no other person's ID in a person field. It is not a proof of exclusion or anonymity.
- `compare` requires equal plan ID and round and the same mapping from resource ID to kind and precision. It permits different capacities, limits, participants, events and rules. Return `{beforeHash,afterHash,changes}` with both plan digests and a row `{person,resource,before,after}` for each changed total award across all steps. Treat absent values as zero. Sort by ascending ASCII person ID then resource ID. No change in rank, reason or hold alone produces a row. Compare the full receipts to audit those differences. This command does not activate either plan.

### Worked request

A small workshop has seven hours. Two groups request up to five hours each in proportion to weights two and one. Both have a floor of one. The residual five hours have exact shares ten thirds and five thirds. The higher remainder earns the last hour. The final amounts are four and three.

```json
["run",{
  "janus":"2.0-wd42","id":"workshop","round":"1",
  "resources":[{"id":"hour","kind":"right","precision":"0","capacity":"7","limit":"5"}],
  "groups":[],"people":[{"id":"a","groups":[]},{"id":"b","groups":[]}],"history":[],
  "steps":[{"id":"allocate","op":"share","resource":"hour","cap":"7","order":"listed",
    "method":"hamilton","carry":"none","rows":[
      {"person":"a","weight":"2","min":"1","max":"5"},
      {"person":"b","weight":"1","min":"1","max":"5"}]}]
}]
```

## 8. Conformance bounds and evidence

These are per-plan limits after successful static validation. Exceeding any of them is `E_LIMIT` even if an earlier step would fail during execution. There are no implicit search timeouts that change the answer.

- Count at most 16 applicants in each non-greedy fund step. Across those steps sum two to the power of each step's applicant count. The maximum sum is 131,072. This bound applies even to implementations using faster search.
- Across divisor methods sum the declared caps. Allow at most 100,000 in total. Hamilton has no such work bound.
- A queue allows up to 128 pools and 30,000 events. Count at most 100,000 combined entries across first and fallback lists. These three are algorithm bounds.
- For matching count choices and priority entries together across all steps, up to 200,000 entries. Across share, fund and match count up to 100,000 applicant rows in total.

The allocation authority MUST freeze the plan, mapping evidence and choice of algorithm before relying on a decision. Record the exact edition, plan digest, approval, decision time, population and any conflicts. Verify the evidence for the published inputs separately. Verifiers MUST check that the plan hash matches the approved version before acting on a receipt. A different plan and its own internally matching receipt do not demonstrate compliance. Use access controls for sensitive histories, explanations and comparisons.

For source facts from the earlier Janus format, replay the original plan with its own version, verify links and retain the approved receipt. Document each projection to policy IDs and atomic quantities. Record any omissions, group assignments, aggregation and unit conversion. This is a new declaration. The policy receipt authenticates neither that import nor the completeness of the source. Never combine budgets across the two interfaces without external reconciliation.

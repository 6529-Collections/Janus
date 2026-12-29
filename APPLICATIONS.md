# What can a society allocate?

A university has one place left. Two applicants qualify. Who gets the offer, and what would have to change for the other applicant to get it?

A research council faces a similar choice when it awards its last fellowship. A water cooperative faces it when members request more water than the reservoir can supply. An allocation rule specifies **who competes for what, in what order, under which limits**. A [Janus plan](janus-2.0/STANDARD.md) makes the calculation reproducible from the supplied facts.

[Replay three decisions](#three-decisions-you-can-replay) · [Browse the catalogue](#a-catalogue-of-scarce-resources)

[Combine on-chain and institutional records](#who-gets-the-computing-time) · [Check the limits](#where-the-calculation-ends)

## Three decisions you can replay

The examples use [external identities and named rights](janus-2.0/EXTERNAL.md). Nobody needs a wallet. Each institution supplies its own list of applicants. A, B, C and D abbreviate fictional aliases within one decision. The same letter in another plan identifies a different applicant.

Run each command from the repository root with Python 3.12. Look for `"status":"matched"`. The plans omit dates, so the reader also reports `undated`. They illustrate one decision each. A live issuer would need a cutoff, evidence for each input and a record of the rules it approved.

### University admissions

A course has one open place and one regional place. A ranks ahead of B on the open list. Only A qualifies for the regional place.

| Rule | Open | Regional | Total offers |
| --- | --- | --- | ---: |
| Fill the open place first and leave that offer fixed | A | Vacant | 1 |
| Allow reassignment to fill both places | B | A | 2 |

The [admissions plan](applications/admissions.plan.json) uses the second rule. The [matching algorithm](janus-2.0/OPERATIONS.md#42-overlapping-communities) first assigns A to the open place. It moves A to the regional place when it finds that B can fill the open one. The `matches` rows in the [result](applications/admissions.result.json) explain why B received an offer. A separate `grant` issues one offer per applicant.

```sh
python janus-2.0/independent/reader.py verify applications/admissions.plan.json applications/admissions.result.json
```

This works because both places admit the student to the same course. If students rank several universities and each university ranks students, the choice of matching procedure matters. The core rule maximizes the number of filled seats under its group rules. The [policy example](janus-2.0/policy-examples/README.md#which-applicant-loses-a-place) compares serial choice with deferred acceptance under strict preferences and independent capacities.

### Research grants

A foundation offers two fellowships of equal value. Proposals need 80 points for merit. The panel ranks qualifying proposals by merit and breaks ties by feasibility.

| Proposal | Merit | Feasibility | Decision |
| --- | ---: | ---: | --- |
| A | 96 | 83 | First offer |
| B | 91 | 85 | Below the cutoff |
| C | 91 | 94 | Second offer |
| D | 79 | 99 | Below the merit threshold |

The [research plan](applications/research.plan.json) applies `filter`, `rank`, `take` and `grant` in that order. If B's feasibility score rose from 85 to 95, B would replace C. Raising D's feasibility score would have no effect. A reviewer can distinguish a disputed score from a [misapplied rule](applications/research.result.json).

```sh
python janus-2.0/independent/reader.py verify applications/research.plan.json applications/research.result.json
```

The panel still judges merit. A different problem arises when each proposal requests a different amount and the foundation wants the highest scoring portfolio within a budget. The [portfolio example](janus-2.0/policy-examples/README.md#why-does-the-highest-score-lose) compares feasible combinations under two budgets and three quotas. Exact selection allows up to 16 proposals per step.

### Government services

Three residents request three hours each at a city workshop with seven hours available. The city publishes the queue A, B, C. It gives each resident one hour per round in queue order.

After two rounds each resident has two hours and A receives the seventh. The [workshop plan](applications/workshop.plan.json) sets `rounds` to `true`. The [result](applications/workshop.result.json) assigns **3, 2, 2**. If the city processes one resident at a time and gives each up to three of the remaining hours, the result is **3, 3, 1**. The [comparison test](janus-2.0/tests/applications.py) uses three single-person grants in rounds for this alternative. Removing `rounds` from the original plan would request nine hours at once and produce `E_CAP`.

```sh
python janus-2.0/independent/reader.py verify applications/workshop.plan.json applications/workshop.result.json
```

Each resident knows how many hours they can book. The city still has to find a time when the resident, instructor and equipment are all available.

## A catalogue of scarce resources

A useful way to classify a decision is to ask what changes hands when one more applicant succeeds.

| Object of the decision | Example | What another applicant loses |
| --- | --- | --- |
| A place | Admission to a course | One available seat |
| A share | Part of a grant fund | A claim on the remaining budget |
| Time or use | An hour on a telescope | Access during that hour |
| Priority | The next appointment | An earlier turn |
| A chance | Entry in a limited draw | One opportunity to compete |
| A permission | A seasonal fishing permit | Part of the authorized capacity |
| A voice | A turn at a public hearing | Time to address the meeting |
| Recognition | A named prize | A distinction with a fixed number of recipients |
| A contingent claim | The first place on a standby list | Priority if someone withdraws |

The scarce item can be one step removed from the obvious one. Digital files can have unlimited copies while access to a staffed research facility remains scarce. The same hospital can allocate research grants, training places and clinic time under entirely different rules.

The tables describe hypothetical uses across society. Each question concerns one decision within a larger process. A reader can reproduce that step when the issuer supplies its inputs and expresses the rule in Janus.

### Education, research and opportunity

| Setting | What is scarce? | What can a reviewer check? |
| --- | --- | --- |
| Early childhood | Nursery places, subsidized care hours, holiday programs | Which families receive offers after sibling priority and a district quota? |
| Schools | School places, language tracks, after-school clubs, bus passes | Who receives a place when catchment and open lists overlap? |
| Universities | Course offers, oversubscribed seminars, exchange places, dorm rooms | Who clears prerequisites and gets a first offer under the published tie rule? |
| Education finance | Scholarships, fee waivers, travel bursaries, textbook vouchers | How many awards remain after renewals and a one-award limit? |
| Research funding | Fellowships, seed grants, conference support, publication fee waivers | Which proposals cross the quality threshold and win the funded places? |
| Scientific facilities | Telescope hours, beam time, laboratory slots, sample access | How much of a run goes to each approved team after institutional caps? |
| Training and work | Apprenticeships, internships, returnships, training budgets | Who qualifies for the next cohort after earlier participants are excluded? |
| Professional practice | Exam places, certification sessions, mentoring time, supervised placements | Which applicants missed the last session and have priority this time? |

### Public services and civic life

| Setting | What is scarce? | What can a reviewer check? |
| --- | --- | --- |
| Shared households | Common rooms, vehicle access, equipment, weekend use of a shared home | Who gets first choice of a holiday week after previous turns are counted? |
| Housing | Offers of a particular unit type, rent vouchers, renovation grants | Which eligible households receive offers from a dated waiting list? |
| Municipal services | Workshop hours, library devices, tool loans, garden plots | How many units does each household receive before anyone gets a second turn? |
| Public appointments | Permit interviews, document appointments, inspection visits | Which applicants receive invitations from a backlog at the cutoff? |
| Care and support | Respite hours, accessible transport bookings, caregiver vouchers | How are approved hours divided among applicants with stated limits? |
| Health programs | Outreach appointments, screening invitations, equipment loans | Who receives an invitation from an independently approved eligibility list? |
| Disaster recovery | Repair grants, equipment kits, temporary workspace, replacement vouchers | Which verified claims remain unfunded after earlier assistance counts toward a cap? |
| Migration and exchange | Application windows, interview slots, sponsorship places | Who receives permission to apply under published quotas? |
| Civil society | Legal clinic hours, translation support, community organizer stipends | How much capacity goes to each eligible group after a common minimum? |
| Public deliberation | Speaking time, petition hearings, meeting seats, citizens' panels | Can the panel fill its reserved places without counting one participant twice? |
| Public duties | Jury invitations, election staffing, committee rotation, standby lists | Who comes up for invitation after exemptions and prior service? |
| Justice and review | Hearing places, mediation sessions, pro bono representation | Which accepted cases receive an appointment in this round? |
| Representation | Delegate seats, committee memberships, assembly observer passes | Which people fill reserved or at-large places under a specified selection rule? |

### Land, infrastructure and the commons

| Setting | What is scarce? | What can a reviewer check? |
| --- | --- | --- |
| Food and essentials | Food boxes, meal vouchers, fuel coupons, supply kits | How many units go to each registered household when supplies run short? |
| Water | Irrigation units, drought allowances, well permits | How much can each approved user draw under the seasonal ceiling? |
| Agriculture | Grazing permits, seed lots, shared machinery hours, storage space | Which farms get a first round before larger requests receive additional units? |
| Fisheries and conservation | Catch units, harvesting permits, restoration grants | How many units remain after earlier awards against the same quota? |
| Energy | Charging credits, interconnection invitations, cooperative generation credits | Who receives the next offer when capacity opens on a particular feeder? |
| Environment | Retrofit rebates, emissions allowances, recycling credits | How do prior grants reduce the amount available to each site? |
| Transport | Parking permits, ferry vehicle spaces, commuter passes, accessible ride credits | Who can use a reserved place and which unused places pass to the open list? |
| Freight and trade | Berth hours, rail freight capacity, import permits, warehouse space | How much capacity does each operator receive within one specified window? |
| Communications | Spectrum permit invitations, bandwidth quotas, community network access | Which qualified operators receive identical units within a service area? |
| Public land | Campsite permits, park entry windows, trail access, moorings | Who gets a permit when applicants outnumber places and repeat wins are capped? |
| Urban commerce | Market stalls, street vending permits, event permits | Which businesses receive offers after a limit per common owner? |

### Markets, culture and digital resources

| Setting | What is scarce? | What can a reviewer check? |
| --- | --- | --- |
| Finance | Subscription allotments, investment capacity, matching funds | How much of an oversubscribed issue goes to each applicant under the rounding rule? |
| Cooperatives | Patronage credits, shared equipment, member rebates | How do measured contributions and a per-member ceiling interact? |
| Insurance and mutual aid | Payouts from a capped fund, emergency loans, recovery vouchers | Which approved requests remain partly unmet after the common ceiling applies? |
| Workplace scheduling | Leave approvals, preferred shifts, overtime offers, remote work days | Who gets first choice after taking earlier rounds into account? |
| Procurement | Invitations to tender, pilot contracts, identical purchase lots | Which qualified suppliers receive lots under a concentration limit? |
| Philanthropy | Matching grants, microgrants, donor-funded places | Which organizations qualify after related applications are combined? |
| Competitions | Finalist places, prizes, invitations, wildcard entries | Who advances when judges tie at the cutoff? |
| Culture | Residencies, commissions, rehearsal rooms, exhibition places | Which applicants qualify through several panels but can accept only one award? |
| Events and sport | Tickets, team entries, volunteer passes, training sessions | Who gets a second chance after losing the previous draw? |
| Media | Airtime, debate minutes, publication places, advertising inventory | How many units go to each accepted participant after a common first round? |
| Computing | GPU hours, storage, API calls, inference credits | What remains for contributors after academic and funding allocations? |
| Information and attention | Featured listings, recommendation slots, editorial review places | How many positions remain after a per-publisher limit? |
| Data access | Research dataset licenses, supervised analysis sessions, archive requests | Which approved projects receive access invitations this quarter? |
| Open source | Maintainer stipends, bounty shares, conference travel, review hours | Which contributors qualify from merged work across many projects? |
| Online communities | Beta invitations, moderation seats, proposal slots, delegation rights | Which accounts count together, and who already received a place? |
| Unique identifiers | Domain names, call signs, short codes, account handles | Which applicant has priority when several seek the same name in one registration window? |
| Intellectual property | Limited licenses, translation rights, production options | Which applicants receive the available licenses for one territory? |
| Digital assets | Mint spots, tokens, NFT editions, airdrops | How do holdings, reputation and past participation combine across networks? |

## Who gets the computing time?

A cooperative buys 10,000 GPU hours a month. It issues a fungible credit redeemable for one hour. An applicant can qualify through all four pools and receive at most 100 credits in total.

| Order | Pool | Input | Rule |
| ---: | --- | --- | --- |
| 1 | Students | Enrollment exports from 20 universities | Distribute up to 3,000 credits in rounds. |
| 2 | Funders | Contributions in USDC on Ethereum | Divide 2,000 credits in proportion to contributions. |
| 3 | Researchers | Positive AI category reputation on 6529chain | Divide 2,000 credits in proportion to the integer square root of reputation. |
| 4 | Developers | Contributors with merged work in 50 repositories | Distribute 3,000 credits plus any unused credits from the first three pools in rounds. |

The cooperative maps each source account to a common recipient before awarding credits. For students and developers it gives first priority in each round to applicants who entered last month and received nothing. That requires the earlier entrant roster as well as the winners. The issuer must specify how to break any remaining ties. The order of the pools matters because only the first 100 credits fit under the personal ceiling.

Suppose ten students receive 100 credits each. If both proportional pools spend their full amounts, developers can receive **5,000** credits. A student already at 100 cannot receive more as a funder, researcher or developer. If too few developers have room, some credits remain unused.

**How many credits remain?** Give the last [grant in rounds](janus-2.0/OPERATIONS.md#grants-in-rounds) a cap of 10,000 and request 100 credits per developer. The plan budget limits the step to the remaining 5,000. If developers receive all 5,000, their step reports `awarded: "5000"` and `unused: "5000"`. The latter measures room under that step's cap. The plan has **zero** credits left because `10,000 − 1,000 − 2,000 − 2,000 − 5,000 = 0`.

The [policy interface](janus-2.0/POLICY.md#3-proportions-and-representation) can divide hours directly, with explicit precision, minima and demand limits. The core interface supports [proportional splits](janus-2.0/OPERATIONS.md#43-budget-per-person-limits-and-variable-awards) for fungible assets such as a [native coin](janus-2.0/6529CHAIN.md#5-output-units-and-validation) with zero decimals. A cooperative that records ordinary hours as a named `right` can use `grant` with whole-hour requests and rounds. Applying the core operation `split` directly to that right gives `E_REF`. Changing the distribution rule can change the recipients' shares.

Universities verify enrollment and repository maintainers decide which contributions to merge. A verifier with the frozen observations can reproduce the awards offline. Establishing that every eligible student or contributor appears in the data requires separate evidence. The operator still has to redeem the credits and schedule the machines.

## Where the calculation ends

**Define the unit.** A place on a shortlist, an offer, a claim and a completed transaction are different events. A shortlist for a permit gives its holder no authority to exercise that permit. Only the responsible institution can issue the permit or decide an appeal.

**Define the population.** A person, household, firm, proposal and account can give five different answers to the same question. The [identity rules](janus-2.0/IDENTITY.md) apply the mappings the issuer supplies. They cannot discover common ownership or tell whether an omitted person qualified.

**Specify the choice that moves the last unit.** Changing a tie rule, filling a reserved pool earlier or counting previous winners can change who benefits. If the rule uses chance, publish the [draw commitment](EXAMPLES.md#check-a-draw-against-an-earlier-commitment) before the outcome becomes available. Replaying a draw checks what the seed produced. The issuer still has to justify the source and timing of the seed.

**Check the direction of the transfer.** A jurisdiction can also distribute burdens such as jury duty, curtailment of electricity use or a share of common costs. Janus records nonnegative quantities of a named unit. A selection list or a quantity of curtailment can be useful to an administrator. The result cannot debit an account, impose a penalty or order someone to serve.

**Identify decisions that require another system.** Examples include resolving a disputed assessment, pricing an auction, matching couples to joint placements and scheduling equipment across time and location. Publishing the answer from another system as a Janus input lets a reviewer check subsequent steps. It leaves the earlier decision outside the replay.

**Decide who can see the evidence.** A reviewer needs the underlying inputs to reproduce a decision. Publishing a digest alone cannot provide them. Even aliases can identify people in a small cohort. An institution can publish the rule and synthetic examples while restricting actual records to authorized reviewers. In that case the public can test the rule and only reviewers with access can reproduce the real result.

**Account for what happens next.** Shared [inventory](janus-2.0/INVENTORY.md) can expose two plans drawing against the same supply. The institution still has to prevent competing acceptances, record withdrawals, resolve appeals and deliver the awards. Read the [issuer guide](janus-2.0/ISSUER.md) before relying on a result.

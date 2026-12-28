# Eight allocation plans

Each case pairs a synthetic plan with its expected receipt. Use the [commands in the draft guide](../README.md#compare-two-admissions-rules) to replay the plans. The [policy specification](../POLICY.md) defines each calculation.

## Which applicant loses a place?

A wants X first and Y second. B wants only X. C wants only Y. X ranks B above A. Y ranks A above C. Each school has one place.

| Rule | X | Y | No place |
| --- | --- | --- | --- |
| [Deferred acceptance](schools.json) · [Receipt](schools.result.json) | B | A | C |
| [Serial choice](serial.json) · [Receipt](serial.result.json) | A | C | B |

In the first plan, X initially holds A. B displaces A, who then displaces C at Y. In the second, A takes X before B can apply. Both plans fill every seat. Only the first respects the priority of B at X when B would otherwise go without a place.

## Why does the highest score lose?

The [research council](research.json) has 1,000 budget units and six laboratory hours. Every proposal needs both resources.

| Proposal | Score | Cost | Hours | Groups |
| --- | ---: | ---: | ---: | --- |
| A | 98 | 700 | 4 | Campus, house |
| B | 95 | 500 | 3 | Lab, house |
| C | 93 | 400 | 2 | Campus, lab |
| D | 89 | 100 | 1 | None |

Campus and lab both belong to the region. Exactly two recipients must come from the region, at most one from the house. Campus awards cannot exceed 750 budget units. C counts once toward the regional quota.

A and B exceed the house limit. A and C exceed the budget. A and D miss the regional minimum. The [winning portfolio](research.result.json) funds B, C and D for a total score of 277. It consumes both budgets exactly. An explanation for A reports exclusion from the selected portfolio. A reviewer needs the competing proposals and the constraints to reconstruct why.

## Who receives the next offer?

At second 3, A has withdrawn, B has declined and C holds an offer. One place remains reserved. The [opening plan](opening.json) and [receipt](opening.result.json) record that position.

At second 4 the reserve opens to the fallback list. D qualifies and accepts at second 5. At second 6 C's offer expires before the next response. E takes that place. The [extended plan](promotions.json) and [receipt](promotions.result.json) preserve all earlier events. A change to any earlier event would fail the prefix check even if D and E still received both places.

## How do shares and duties rotate?

| Decision | Rule | Result |
| --- | --- | --- |
| [Seven hours](hours.json) | Give each participant one hour, then divide five hours in a ratio of two to one by largest remainders. | [4 and 3 hours](hours.result.json) |
| [Seven delegates](delegates.json) | Apply Webster quotients to weights of 60, 25 and 15. | [4, 2 and 1 seats](delegates.result.json) |
| [Two duties](rotation.json) | Rotate equally weighted assignments. Only `p0` served in the previous round. | [`p1` and `p2` serve](rotation.result.json) |

These receipts record quantities. The issuer remains responsible for checking prior service, scheduling the hours and carrying out the decisions.

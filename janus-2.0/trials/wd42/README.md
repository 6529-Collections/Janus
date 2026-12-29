# WD42 policy reader trial

A separate implementer received only the seven texts identified by the [WD42 manifest](standard.json). The implementer wrote a [JavaScript reader](policy.cjs) and a [JSON decoder](wire.cjs) without seeing the Python code, examples, expected results or comparison tests. The implementer also supplied [115 requests](policy-requests.json). Both optional capabilities were in scope.

## First comparison

The first submission differed on 15 of 9,601 requests from the Python suite and 21 of its own 115 requests. The original JavaScript file had SHA-256 digest `1a4f4f7edd0d3dca259f9644cc3f7b324c58feb748e230bb92af4ea37531aa70`. This directory contains the corrected, formatted version.

- The reader used the order name as the history key. The corrected code maps `least` to total receipts, `rotation` to the last award round and `waiting` to the waiting interval.
- Sorting the supplied rows changed their order before hashing. The reader now sorts a copy and hashes the original plan.

## Repeat the comparison

Run the [policy checks](../../STRESS.md#policy-comparison) from `janus-2.0/`. The corrected readers agreed on the original 9,716 requests and six additional cases that combine allocation steps. The suite compares complete receipts and errors. After the trial, [section 3](../../POLICY.md#3-proportions-and-representation) gained an informative example of a seat loss when the budget grows. Nine further requests cover that example across all three methods. Eleven more requests check how repeated steps use credit and guarantees, personal room in matching, acceptance at expiry and the precision limit. A further 19 requests cover credit retirement, gross priority and infeasible guarantees. The [carry rule](../../POLICY.md#carry-between-rounds) specifies how an issuer records the old and new awards. The guide also names both optional capabilities and explains `ahead` and the Python reader’s exhaustion report. The allocation rules remain unchanged. The tests for individual algorithms use independent calculations or invariants. Agreement on finite tests cannot establish that both readers interpret every plan correctly.

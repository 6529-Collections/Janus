# Janus 2.0 offline checks

An implementation can select the right winners and still return the wrong amounts, accept a changed roster or report the wrong error. These checks compare complete results, receipts, rejection codes and required verification fields. The [comparison suite](tests/interop.py) exercises both maintained Python readers.

**Working Draft 42** · Core `2.0-wd23` · Policy `2.0-wd42`

[Run the checks](#run-the-checks) · [Compare implementations](#independent-and-formal-checks)

[Interpret a rejection](#separate-a-failed-plan-from-a-failed-test) · [Read the independent trial](#wd23-independent-trial)

## Policy comparison

Run these commands from `janus-2.0/` with Python 3.12 and Node.js 22.12. Both use the same frozen examples. The [independent trial](trials/wd42/README.md) records the first discrepancies and the changes to the JavaScript reader.

```sh
python tests/policy_cases.py --stress
python tests/policy_cases.py --stress --reader trials/wd42/policy.cjs
```

Each reader matched 9,761 requests, 12 raw lines and six CLI cases. The [generator](tests/policy_cases.py) uses seed 6529. It checks 2,000 splits against exact fractions, 2,000 portfolios against exhaustive combinations and 2,000 admissions problems for blocking pairs. It enumerates 640 ordered two-event histories and tests malformed records, limits and combined decisions. These counts include overlapping checks. Only the smaller run without `--stress` runs on pull requests.

Run `python tests/policy_cases.py --scale --reader trials/wd42/policy.cjs` separately. This compares 2,200 mixed plans and their reversed step orders. Five boundary cases test the 10,000 person limit, the 100,000 applicant row limit and a full 100,000 unit divisor allocation. The scale run can hold several large receipts in memory.

## WD42 core comparison

The same independent implementer also wrote a separate reader for the six core texts and profiles. Its first submission agreed on 12,732 forward requests across four overlapping sets. All 151 requests from that implementer agreed with the reference reader, the standalone Python reader and the earlier JavaScript reader. Further comparisons covered 112 raw input lines, 793 inventory outcomes and 3,759 changes to published results. The repository includes the corrected [policy reader](trials/wd42/README.md).

The WD42 core submission remains in a separate review archive. Reproducing those figures requires that archive. The digests below identify the original submission, including the manifest for the reader’s modules, fixtures and trial inputs. The [WD23 core comparison](#wd23-independent-trial) runs from this checkout.

| Artifact | SHA-256 |
| --- | --- |
| Review archive `wd42-blind-js.zip` | `338613a3fdceae937e9eb9c4c5caa4e9f1aae90c3cd9ded1cf222ef8d639575c` |
| File manifest `freeze.sha256` | `42d3991d57a287dc112fabd49f921edd9a88bfa551cac5b6a073effa35014e32` |
| Core entry point `reader.cjs` | `bfbfc9290503ce21defcacdc571a7bd9e02c2d3735fc78240c61482071a0b3e2` |
| 151 requests `requests.json` | `5486e11ef802479956bd3c6edabd1f3a9848a3f15cd6d3dce9a979bea48eb308` |

## Run the checks

Follow the [Python setup](README.md#check-a-sale-and-its-follow-up), install Node.js 22.12 for the JavaScript checks and run these commands from `janus-2.0/`. Keep assertions enabled. Running Python with `-O` or setting `PYTHONOPTIMIZE` can disable test assertions.

```sh
python replay.py --check
python tests/standard.py
python tests/scope.py --test
python tests/interop.py replay.py
python tests/stress.py
python tests/scale.py
python tests/extensions.py
python tests/external_cases.py
python tests/closeout.py
python tests/revision.py
python tests/catalogue.py
python tests/precedence.py
python independent/test_reader.py
python tests/interop.py independent/reader.py
python tests/stock_matrix.py independent/reader.py
python schema_source.py --check
python tests/policy_schema.py
python tests/interop.py trials/wd23/reader.cjs
python tests/stock_matrix.py trials/wd23/reader.cjs
python tests/applications.py
python tests/reciprocal.py
```

Each command exits with zero on success. The [Replay workflow](../.github/workflows/replay.yml) runs the same checks on pull requests. If a plan differs, replay the named file and compare the result with its `.result.json` file. For an assertion failure, check the input and expected value at the reported line before editing either one.

| Check | Expected result on the supplied data |
| --- | --- |
| [Plan replay](replay.py) | `361 cases agree with recorded results` |
| [Stress cases](tests/stress.py) | `Passed 6735 checks`, including comparisons with separate calculations for splits, fair rounds, history and matching |
| [Scale](tests/scale.py) | 10,000 direct grants, one chain of 100 plans and examples with 204, 900 and 250 winners. Timings vary. |
| [Inventory and bindings](tests/extensions.py) | 1,675 checks including 104 books, followed by simultaneous wallet changes and a 100-plan book |
| [External sources](tests/external_cases.py) | 314 checks on imports, evidence and claims |
| [Closeout](tests/closeout.py) | 12 serialized histories and two admissible successor books |
| [Revision checks](tests/revision.py) | 149 checks on decisions, histories, review fields, digests and error order, plus six invalid commands |
| [Profile catalogue](tests/catalogue.py) | 361 plans and 104 books |
| [Error precedence](tests/precedence.py) | 261 generated requests with individual and combined faults |
| [Second reader](independent/test_reader.py) | 25 reader tests |
| [Schema generation](schema_source.py) | All 16 files match the generator |
| [Inventory matrix](tests/stock_matrix.py) | 768 release cases and 25 timestamp pairs |
| [Interoperability](tests/interop.py) | 3,962 requests with no required differences |

The [plan profiles](vectors/profiles.json) and [book profiles](books/profiles.json) list the capabilities and applicable sections for each example. Tags on malformed inputs describe recognizable fields. The error itself follows the validation order. Run `python tests/catalogue.py --write` after changing the examples, then inspect the changed tags.

The index counts allocation rows. A recipient in two phases contributes two rows. Replay checks every count and verdict. The profile catalogue also checks them against the stored results.

## Requirements and regression tests

| Requirement | Checks to inspect |
| --- | --- |
| Policy 1–2. Interchange, state and priority | [Schema checks](tests/policy_schema.py), [transport and histories](tests/policy_cases.py) |
| Policy 3–4. Shares, grants and bundles | [Exact fractions, feasible portfolios and a seat loss](tests/policy_cases.py) |
| Policy 5–6. Matching and conditional offers | [Blocking pairs, expirations and queue extensions](tests/policy_cases.py), [offer model](formal/README.md) |
| Policy 7–8. Reports and bounds | [Receipt comparisons and scale cases](tests/policy_cases.py), [response shapes](tests/policy_schema.py) |
| Standard 3. Encoding and identifiers | [Raw JSON and batch syntax](tests/wd23.py), [canonical digests](tests/wd20.py) |
| Standard 4. Plans and units | [Caps and limits](tests/stress.py), [rosters and delivery](tests/wd23.py) |
| Standard 5. Observations and identity | [Bindings and histories](tests/extensions.py), [declared sources](tests/external_cases.py) |
| Standard 6. Ordered evaluation | [Independent calculations](tests/stress.py), [model comparisons](formal/check.py), [admissions, grants and workshop hours](tests/applications.py) |
| Standard 7. Results and failures | [Recorded results](vectors/index.json), [combined errors](tests/precedence.py) |
| Standard 8. Commands and reports | [Shared report conditions](tests/wd32.py), [Command comparisons](tests/interop.py), [capability refusal](tests/wd27.py) |
| Standard 9. Publishing an allocation | [Evidence and links](tests/wd24.py), [replacement reports](tests/handover.py) |
| Standard 10. Draw evidence | [Seed effects](tests/wd33.py), [Calendar and threshold](tests/wd30.py), [projection comparison](tests/wd31.py), [Commitment and CLI checks](tests/wd28.py), [timing and cancellation model](formal/tla/Draw.tla) |
| Inventory 3. Replay and debit | [Opening charges and releases](tests/stock_matrix.py) |
| Inventory 4. Receipts and failures | [Receipts](books/index.json), [nested failures](tests/wd24.py) |
| Inventory 5. New plans | [Prefix checks](tests/extensions.py), [chronology](tests/wd23.py) |
| Inventory 6. Replacements | [Handovers](tests/handover.py), [serialized histories](tests/closeout.py), [closing evidence](tests/wd24.py) |
| Inventory 7. Carried awards | [Claim routing](tests/wd17.py), [release amounts](tests/wd20.py), [empty balances](tests/wd24.py) |

## Independent and formal checks

Run these checks locally or dispatch the Replay workflow. The workflow runs Lean on pull requests that change Janus 2.0 or the workflow itself. TLC runs on changes to the workflow, the model directory, `STANDARD.md`, `POLICY.md`, `INVENTORY.md` or `EXTERNAL.md` and on manual dispatch. The [formal setup](formal/README.md) lists the Lean and Java requirements.

```sh
python formal/check.py --reader independent/reader.py
python formal/tla/check.py
```

### Comparing rejection codes and reports

The precedence generator applies 17 individual faults, then every pair of those faults. It reverses the input tables when the change produces a distinct document. It expects the first applicable error in [section 7](STANDARD.md#7-results-and-failures). The matrix covers every static pass, three exact grant errors and incomplete delivery. The [WD15 checks](tests/wd15.py) add 25 requests for five runtime errors in both step orders and 91 requests for 13 book faults alone and in pairs. The latter distinguish duplicate stock keys from repeated plan digests. The [WD17 cases](tests/wd17.py) add 72 checks of cutoffs, claim windows, replacement reports, seed commitments and document depth.

The [WD18 cases](tests/wd18.py) check expected outcomes before comparing readers. They cover 608 publication comparisons, 140 linked timestamp cases, 64 seed checks, 54 grant and limit combinations and five changes to the [three-source allocation](../EXAMPLES.md#combine-three-sources). The publication cases change each scalar in four examples, including values inside arrays. They distinguish JSON numbers from Booleans even when the host language equates them.

The [WD19 cases](tests/wd19.py) cross eight capacity values with eight opening commitments in a book with two debits. The Lean runner checks the same 64 pairs after preparation. Six malformed book commands must return `usage` before any file access. Local checks also cover selection warnings and conflicting block times.

The [WD20 tests](tests/wd20.py) add 108 comparisons covering digest domains, seed projections, carry reports and book continuity. Local controls distinguish list priority from address ordering, isolate a late conflict among 40 plans and exercise an internal exception. WD20 introduced the [manifest check](tests/standard.py). Today it checks the seven current texts against the [current manifest](standard.json) and lists differences from the frozen WD23 trial.

The [WD21 tests](tests/wd21.py) add 324 requests. They compare 108 pairs of plans and books across four destination networks, 96 history cases with and without calendars and 12 checks of capacity reports. Local controls exercise address priority in partial rounds, split remainders and matching. The [workflow tests](tests/scope.py) make temporary Git commits to test selection from the repository root, including a file moved out of the model directory.

The [WD22 matrix](tests/wd22.py) adds 545 requests. It checks 410 combinations of pins and verification modes, 126 malformed calls and nine book admission and replacement cases. Each verification mode must retain its own review fields on a usage error. A plan digest without either a result or `--links` must fail before the reader opens the plan. The [32 published reports](vectors/verification.jsonl) include `usage`, `linked`, `inconsistent` and a successful replacement comparison.

The [report tests](tests/wd32.py) interrupt receipt and publication hashing and check that no premature disagreement survives. They reject contradictory replacement dispositions and execution errors in projection reports. They verify that a reader can match a result before encountering an unsupported parent or reaching a local limit. They check that an unrelated candidate cannot trigger a profile refusal. The [timing tests](tests/wd31.py) check the late-event diagnostic, reported decision positions, projection digests and minimum intervals for a replacement and for opening claims. The [draw model](formal/tla/Draw.tla) explores an unresolved event alongside a late one and checks when the issuer can free supply. The tests do not authenticate the notice or verify an external event log.

The [WD31 checks](tests/wd31.py) test the local draw comparison, including a one-second change to a claim boundary, a new roster, removal of a claim window and an unprojected seed. These tests run alongside portable comparisons. To regenerate the schemas after an intentional change, run `python schema_source.py --write` and inspect the diff.

The [WD30 cases](tests/wd30.py) add five comparisons. They check observations before, at and after a binding change, then distinguish a rescheduled projection from one with a different threshold.

The [WD28 cases](tests/wd28.py) add ten comparisons. They check the published projection digest, mixed seeds, later changes, truncated rosters, assignment order, contradictory observations and replacement notices. WD29 also compares standard error with the expected issuer notices for selections, grouping and binding changes. It checks events that share the decision second.

The [WD27 cases](tests/wd27.py) add six comparisons covering timing evidence, zero seeds, append order, negative requests in rounds and incompatible CSV declarations. They also exercise capability refusals on a root and a linked parent.

The [WD26 cases](tests/wd26.py) add seven requests for deadline checks and incomplete closing lists. Single-command tests compare exit codes and local notices. The matching oracle checks the maximum filled count for every prefix of groups.

The [WD25 cases](tests/wd25.py) add 14 requests covering crossed wallets, matching report order, interrupted holdings, undated or malformed draws and incomplete handovers. Separate checks read the author warnings on standard error.

The [WD24 cases](tests/wd24.py) add 40 requests. They distinguish a failed draw from an invalid commitment, test entries, losses and wins with and without a roster, locate book errors and compare a closing journal with a later one.

The [WD23 cases](tests/wd23.py) add nine requests covering post-step diagnostics, a decision at the cutoff and six append orders. They also check 112 raw lines per reader separately. These include JSON values that a host parser can discard or change before the command handler sees them.

| Section 8 requirement | Checks |
| --- | --- |
| 8.1–8.4. Framing, decoding, argument types and completion | [Raw lines and recovery](tests/wd23.py), [command matrix](tests/wd22.py) |
| 8.5–8.6. Reports and digest roles | [Report comparison](tests/interop.py), [digest cases](tests/wd20.py) |
| 8.7–8.8. Parent traversal and ancestry | [Roster and parent cases](tests/catalogue.py), [link timing](tests/wd18.py) |
| 8.9–8.12. Scope, evidence, warnings and outcomes | [Review fields](tests/wd22.py), [evidence](tests/wd21.py), [verification reports](vectors/verification.jsonl) |

In the published reports, `expected` contains the comparison data. The separate `local` object holds optional reference diagnostics such as `addressTies`. A reader can omit those diagnostics. The reference checks them separately.

The comparison suite includes these cases in its 3,962 requests for results, errors and required report fields. Readers can differ on local diagnostics and optional details of failed comparisons. Both readers accept a line containing `["plan","path"]` in batch mode. Use `python replay.py batch` or `python portable.py batch` for all portable commands.

### Cases where the difference matters

**Changing an opening commitment.** The [opening book](books/opening-fixed.book.json) leaves two badges reserved. The [proposed extension](books/opening-backfill.book.json) adds an earlier award against that reserve. Each book passes on its own. The extension fails with `E_PREFIX` because it changes which awards count against the original commitment.

**Changing a roster.** The [dated sale](vectors/sale-time-only.plan.json) and [roster sale](vectors/holder-roster.plan.json) pick the same winners. Only the second supports a consolation award.

**Changing the order of events.** Check the [conflicting event](vectors/history-index-conflict.plan.json) against the [matching history](vectors/history-overlap.plan.json). The balance at the end of the overlap agrees in both cases. The event index differs.

A [transfer](vectors/wd11-transfer.plan.json) changes two wallets at the same event. The [early credit](vectors/wd11-early-credit.plan.json) case changes one index. A second owner exists only between the events. The history check catches that interval even with a [common representative](vectors/wd11-grouped-early-credit.plan.json) or a [shared calendar subject](vectors/wd11-bound-early-credit.plan.json). A [single transfer](vectors/wd11-bound-transfer.plan.json) under that calendar succeeds. A [two-destination book](books/wd11-two-destinations.book.json) maps the same wallet to a principal and an EVM address.

**Verifying a batch.** Invalid options must leave the batch usable. An unavailable digest cannot match a pin. A resource limit on an irrelevant parent leaves complete links intact.

**Exceeding the accounting range.** Try the [split after an earlier grant](vectors/split-after-grant-max.plan.json). One unit plus the largest Uint overflows. An [explicit ceiling](vectors/split-after-grant-max-ceiling.plan.json) leaves one unit unused. A small budget alone cannot clip a split.

## Separate a failed plan from a failed test

In the [original sale](vectors/holder-roster.plan.json), account `44` falls one atomic unit below the threshold and `55` holds no place on the roster. The [consolation round](vectors/consolation.plan.json) credits a loss only to `33`. The following commands each exit with a nonzero status and report `E_RECORD`.

```sh
python replay.py vectors/unearned-loss.plan.json
python replay.py vectors/absent-player.plan.json
```

The first plan lacks a committed roster. The second omits a winner. The [reversed roster](vectors/entrants-reordered.plan.json) has a matching digest but fails the ordering rule. The [catalogue](tests/catalogue.py) rejects duplicate plan and book inputs. It also checks the extra and missing entrants with and without the original sale. The suite counts each expected rejection as a pass.

A child can change an embedded result and recalculate its digest. The parent test in `stress.py` checks that a reader using the original parent detects the changed winners. Obtain the approved parent digest independently before relying on an ancestry check.

These examples use synthetic data. They do not test a live issuer, network finality, control of an account or settlement. See the [verification limits](../README.md#how-verification-works) before using a replay report.

## WD23 independent trial

The [JavaScript submission](trials/wd23/README.md) agreed on 12,642 requests across four overlapping sets on its first comparison. All 112 raw batch lines and 793 inventory comparisons agreed. Both Python readers also matched the 393 commands from the independent tests. The [trial manifest](trials/wd23/standard.json) records the six texts the author received.

## WD22 independent trial

The [independent JavaScript reader](trials/wd22/README.md) initially treated two tables for one 6529chain coin as separate assets. That mistake affected five of 12,633 requests across four overlapping sets. After one correction, all requests agreed, as did 793 inventory checks and all 366 commands from the independent tests. The [manifest](trials/wd22/standard.json) pins the six texts the author received.

## WD21 independent trial

The [first JavaScript submission](trials/wd21/README.md) agreed on all 12,084 forward requests across four overlapping sets and on 793 inventory checks. Both Python readers agreed on 364 of its 366 requests. The remaining two exceeded the JavaScript file limit by one byte. At the exact limit, all three readers agreed. The [manifest](trials/wd21/standard.json) pins the six normative texts.

## WD20 independent trial

The [first JavaScript submission](trials/wd20/README.md) agreed on the required fields in 11,718 forward requests across four overlapping sets. All 793 stock comparisons and all 569 reverse requests agreed. The [manifest](trials/wd20/standard.json) pins the six texts. The workflow checks the current text hashes separately from the WD23 trial manifest.

## WD19 independent trial

The [JavaScript trial](trials/wd19/README.md) used only the six normative texts. All 11,608 requests across four overlapping sets agreed on the required fields. The stock matrix adds 793 comparisons. Both Python readers also agreed on 288 calls from the JavaScript tests. One of those calls exposed a missing argument check in the Python comparison harness. The [portable tests](tests/wd19.py) now cover that case.

## WD18 independent trial

The [first JavaScript submission](trials/wd18/README.md) agreed with the Python readers on 11,522 forward requests across four overlapping sets. All 793 inventory comparisons and all 312 requests from the JavaScript suite also agreed. The [formal comparisons](formal/README.md#results) cover the same generated plans and distinguish input rejection from execution in Lean.

## WD17 independent trial

The [trial record](trials/wd17/README.md) describes the separate JavaScript implementation and the frozen texts. The first JavaScript submission and both maintained Python readers agreed on 1,937 portable requests, 1,028 generated plans, 7,436 earlier cases adapted to WD17 and 304 unit checks. These 10,705 requests include overlaps. The stock matrix adds 793 separate comparisons. The [reverse trial](trials/wd17/README.md#reverse-comparison) records five file size refusals and agreement on the other 966 requests. The five controls at the reader’s size limit also agreed.

The repository includes the portable suite, the generated plans and the stock matrix. The 7,436 adapted cases and 304 unit checks came from separate local review runs.

## WD16 independent trial

The [JavaScript reader](trials/wd16/README.md) matched all 10,587 forward requests after a correction to the fields returned on invalid commands. A request can occur in more than one set. The last two sets record local review runs outside the portable suite.

| Input set | Requests | First differences | Revised differences |
| --- | ---: | ---: | ---: |
| [Portable comparisons](tests/interop.py) | 1,819 | 9 | 0 |
| [Generated plans](formal/cases.py) | 1,028 | 0 | 0 |
| Earlier cases adapted to WD16 | 7,436 | 9 | 0 |
| Parent unit checks across eight kinds | 304 | 0 | 0 |

Both Python implementations agreed on 337 of 340 reverse requests. The [depth controls](trials/wd16/README.md#differences-at-the-depth-limit) distinguish a resource refusal from an execution verdict. Use the WD16 checkout at `97bc4feb77f2` to repeat that trial.

The [handover checks](tests/handover.py) add 49 replacements and twelve controls to the portable suite. They compare complete reports and cover the order of closing heads, competing claims, disappearing awards, reuse of evidence and successive releases. The [stock matrix](tests/stock_matrix.py) computes expected balances separately.

## WD15 independent trial

Use revision `5c69ff7ea344dfbb28787374ec3c71c68147d0f8` for the WD15 comparisons below. The [JavaScript trial](trials/wd15/README.md) tests whether an implementer can reproduce the same answers from the six normative texts alone. The first submission agreed with the reference reader on all 10,526 forward requests. The sets overlap. A single plan can appear in several requests.

| Input set | Requests | Required differences |
| --- | ---: | ---: |
| [Portable comparison](tests/interop.py) | 1,758 | 0 |
| [Generated plans](formal/cases.py) | 1,028 | 0 |
| Earlier trial cases adapted to WD15 | 7,436 | 0 |
| Parent unit checks across eight unit kinds | 304 | 0 |

The last two rows record additional review runs outside the portable suite. For an independent check of report fields, use the [32 published reports](vectors/verification.jsonl). Each line contains an `argv` array with paths relative to `janus-2.0/` and an `expected` response. Compare required fields and omit local diagnostics.

In the reverse direction, both Python readers matched 542 of 545 requests. The [remaining three](trials/wd15/README.md#where-the-readers-differ) exercise a local depth limit. The trial also covers 793 inventory and timestamp cases. Follow the [trial instructions](trials/wd15/README.md#reproduce-the-trial) to run both directions.

With the [formal tools](formal/README.md) installed, run `python formal/check.py --reader trials/wd15/reader.cjs`. This comparison covered 1,494 plan inputs, including the 1,028 generated plans. The adapter rejected 140 before Lean execution.

## WD14 independent trial

The third implementer used the six normative texts at revision `0c0a2e112f94f1e31b348b79cf03067fadd04538`. The comparison predates the editorial revisions to those texts. The commands above reproduce comparisons between the two maintained readers.

A separate implementer wrote a third Python reader from the six normative texts and the command interface. Its source file had SHA-256 digest `2918a69958bc436c1b4fbbaa873d1575d3fc4356584a24ada5ef65400a8c46b7` before comparison. The repository contains the two maintained readers. The trial reader and its 20 original tests belong to a separate review archive.

| First submission | Requests | Differences |
| --- | ---: | ---: |
| [Portable comparison](tests/interop.py) | 1,610 | 0 |
| [Generated plans](formal/cases.py) | 1,028 | 0 |
| Earlier trial inputs adapted to WD14 | 7,436 | 0 |
| Parent unit checks across eight unit kinds | 304 | 0 |
| Requests from the third reader’s tests replayed by both maintained readers | 738 | 0 |

The last three rows describe additional review runs outside the repository suite. The historical cases use WD14 documents and updated digests. They test agreement on this draft. A reader can still reject earlier wire versions. The unit checks cover absent, matching, reordered, different and malformed declarations, with entrant and winner rosters. Counts can overlap between suites.

The [formal comparison](formal/README.md#where-the-proof-begins) also matched the third reader on 1,478 plan inputs, including the 1,028 generated plans. All three WD14 readers used Python. Agreement leaves open the possibility of a shared interpretation error.

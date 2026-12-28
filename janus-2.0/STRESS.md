# Check Working Draft 14 offline

The Python reader compares each plan with its recorded result or expected
error. The tests also check how awards change when a wallet changes hands,
two claims compete or a later plan cites an earlier winner.

## Run the checks

Follow the [Python setup](README.md#check-a-sale-and-its-follow-up) and run these
commands from `janus-2.0/`. Keep assertions enabled. Running Python with
`-O` or setting `PYTHONOPTIMIZE` can disable test assertions.

```sh
python replay.py --check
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
```

Each command exits with zero on success. The
[Replay workflow](../.github/workflows/replay.yml) runs the same checks on
pull requests. If a plan differs, replay the named file and compare the
result with its `.result.json` file. For an assertion failure, check the
input and expected value at the reported line before editing either one.

| Check | Expected result on the supplied data |
| --- | --- |
| [Plan replay](replay.py) | `351 cases agree with recorded results` |
| [Stress cases](tests/stress.py) | `Passed 6735 checks`, including comparisons with separate calculations for splits, fair rounds, history and matching |
| [Scale](tests/scale.py) | 10,000 direct grants, one chain of 100 plans and examples with 204, 900 and 250 winners. Timings vary. |
| [Inventory and bindings](tests/extensions.py) | 1,662 checks including 91 books, followed by simultaneous wallet changes and a 100-plan book |
| [External sources](tests/external_cases.py) | 314 checks on imports, evidence and claims |
| [Closeout](tests/closeout.py) | 12 serialized histories and two admissible successor books |
| [WD14 comparisons](tests/revision.py) | 149 checks on decisions, histories, review fields, digests and error order, plus six invalid commands |
| [Profile catalogue](tests/catalogue.py) | 351 plans and 91 books |
| [Error precedence](tests/precedence.py) | 261 generated requests with individual and combined faults |
| [Second reader](independent/test_reader.py) | 25 reader tests |
| [Interoperability](tests/interop.py) | 1,610 requests with no required differences |

The [plan profiles](vectors/profiles.json) and [book profiles](books/profiles.json)
list the capabilities and applicable sections for each example. Tags on
malformed inputs describe recognizable fields. The error itself follows
the validation order. Run `python tests/catalogue.py --write` after changing
the examples, then inspect the changed tags.

### Independent and formal checks

The index counts allocation rows. A recipient in two phases contributes two
rows. Replay checks every count and verdict. The profile catalogue also checks
them against the stored results.

Run these additional checks by hand or dispatch the Replay workflow.
Its extended job runs only on manual requests. The [formal setup](formal/README.md)
lists the Lean and Java requirements.

```sh
python formal/check.py --reader independent/reader.py
python formal/tla/check.py
```

The precedence generator applies 17 individual faults, then every pair of those faults. It reverses the input tables when the change produces a distinct document. It expects the first applicable error in [section 7](STANDARD.md#7-results-and-failures). The matrix covers every static pass, three exact grant errors and incomplete delivery.

The comparison suite includes these cases in its 1,610 requests for results, errors and required report
fields. Readers can differ on local diagnostics and optional details of
failed comparisons. Both readers accept a line containing `["plan","path"]`
in batch mode. Use `python replay.py batch` for allocation requests alone.

The [opening book](books/opening-fixed.book.json) leaves two badges
reserved. The [proposed extension](books/opening-backfill.book.json)
adds an earlier award against that reserve. Each book passes on its own.
The extension fails with `E_PREFIX` because it changes which awards count
against the original commitment.

The [dated sale](vectors/sale-time-only.plan.json) and
[roster sale](vectors/holder-roster.plan.json) pick the same winners.
Only the second supports a consolation award. Check the
[conflicting event](vectors/history-index-conflict.plan.json) against
the [matching history](vectors/history-overlap.plan.json). The balance at
the end of the overlap agrees in both cases. The event index differs.

A [transfer](vectors/wd11-transfer.plan.json) changes two wallets at
the same event. The [early credit](vectors/wd11-early-credit.plan.json)
case changes one index. A second owner exists only between the events.
The history check catches that interval even with a [common
representative](vectors/wd11-grouped-early-credit.plan.json) or a
[shared calendar subject](vectors/wd11-bound-early-credit.plan.json).
A [single transfer](vectors/wd11-bound-transfer.plan.json) under that
calendar succeeds. A [two-destination book](books/wd11-two-destinations.book.json)
maps the same wallet to a principal and an EVM address.

The verification tests also check that rejected options leave a batch
usable, that an unavailable digest cannot match a pin and that an
irrelevant parent reaching a resource limit leaves complete links intact.

Try the [split after an earlier grant](vectors/split-after-grant-max.plan.json).
One unit plus the largest Uint overflows. An
[explicit ceiling](vectors/split-after-grant-max-ceiling.plan.json)
leaves one unit unused. A small budget alone cannot clip a split.

## Separate a failed plan from a failed test

In the [original sale](vectors/holder-roster.plan.json), account `44` falls
one atomic unit below the threshold and `55` holds no place on the roster.
The [consolation round](vectors/consolation.plan.json) credits a loss only
to `33`. The following commands each exit with a nonzero status and report
`E_RECORD`.

```sh
python replay.py vectors/unearned-loss.plan.json
python replay.py vectors/absent-player.plan.json
```

The first plan lacks a committed roster. The second omits a winner.
The [reversed roster](vectors/entrants-reordered.plan.json) has a matching digest but fails the ordering rule. The [catalogue](tests/catalogue.py) rejects duplicate plan and book inputs. It also checks the extra and missing entrants with and without the original sale.
The suite counts each expected rejection as a pass.

A child can change an embedded result and recalculate its digest.
The parent test in `stress.py` checks that a reader using the original
parent detects the changed winners. Obtain the approved parent digest
independently before relying on an ancestry check.

These examples use synthetic data. They do not test a live issuer, network
finality, control of an account or settlement. See the
[verification limits](../README.md#how-verification-works) before using a replay report.

### WD14 independent trial

A separate implementer wrote a third Python reader from the six normative texts and the command interface. Its source file had SHA-256 digest `2918a69958bc436c1b4fbbaa873d1575d3fc4356584a24ada5ef65400a8c46b7` before comparison. The repository contains the two maintained readers. The trial reader and its 20 original tests belong to a separate review archive.

| First submission | Requests | Differences |
| --- | ---: | ---: |
| [Portable comparison](tests/interop.py) | 1,610 | 0 |
| [Generated plans](formal/cases.py) | 1,028 | 0 |
| Earlier trial inputs adapted to WD14 | 7,436 | 0 |
| Parent unit checks across eight unit kinds | 304 | 0 |
| Requests from the third reader’s tests replayed by both maintained readers | 738 | 0 |

The last three rows describe additional review runs outside the repository suite. The historical cases use WD14 documents and updated digests. They test agreement on this draft. A reader can still reject earlier wire versions. The unit checks cover absent, matching, reordered, different and malformed declarations, with entrant and winner rosters. Counts can overlap between suites.

The [formal comparison](formal/README.md#where-the-proof-begins) also matched the third reader on 1,478 plan inputs, including the 1,028 generated plans. All three readers use Python. Agreement leaves open the possibility of a shared interpretation error.

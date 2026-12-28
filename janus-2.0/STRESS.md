# Check Working Draft 13 offline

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
```

Each command exits with zero on success. The
[Replay workflow](../.github/workflows/replay.yml) runs the same checks on
pull requests. If a plan differs, replay the named file and compare the
result with its `.result.json` file. For an assertion failure, check the
input and expected value at the reported line before editing either one.

| Check | Expected result on the supplied data |
| --- | --- |
| [Plan replay](replay.py) | `347 cases agree with recorded results` |
| [Stress cases](tests/stress.py) | `Passed 6735 checks`, including comparisons with separate calculations for splits, fair rounds, history and matching |
| [Scale](tests/scale.py) | 10,000 direct grants, one chain of 100 plans and examples with 204, 900 and 250 winners. Timings vary. |
| [Inventory and bindings](tests/extensions.py) | 1,661 checks including 90 books, followed by simultaneous wallet changes and a 100-plan book |
| [External sources](tests/external_cases.py) | 314 checks on imports, evidence and claims |
| [Closeout](tests/closeout.py) | 12 serialized histories and two admissible successor books |
| [WD13 comparisons](tests/revision.py) | 139 checks on decisions, histories, review fields, digests and error order, plus six invalid commands |
| [Profile catalogue](tests/catalogue.py) | 347 plans and 90 books |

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
python independent/test_reader.py
python tests/interop.py independent/reader.py
python formal/check.py --reader independent/reader.py
python formal/tla/check.py
```

The comparison suite checks 1,329 requests for results, errors and required report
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

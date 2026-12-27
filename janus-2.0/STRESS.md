# Check Working Draft 7 offline

The Python reader compares each plan with its recorded result or expected
error. The tests also check how awards change when a wallet changes hands,
two claims compete or a later plan cites an earlier winner.

## Run the checks

Follow the [Python setup](README.md#try-a-consolation-round) and run these
commands from `janus-2.0/`. Keep assertions enabled. Running Python with
`-O` or setting `PYTHONOPTIMIZE` can disable test assertions.

```sh
python replay.py --check
python tests/stress.py
python tests/scale.py
python tests/extensions.py
python tests/external_cases.py
python tests/closeout.py
```

Each command exits with zero on success. The
[Replay workflow](../.github/workflows/replay.yml) runs the same checks on
pull requests. If a plan differs, replay the named file and compare the
result with its `.result.json` file. For an assertion failure, check the
input and expected value at the reported line before editing either one.

| Check | Expected result on the supplied data |
| --- | --- |
| [Plan replay](replay.py) | `264 cases agree with recorded results` |
| [Stress cases](tests/stress.py) | `Passed 6735 checks`, including comparisons with separate calculations for splits, fair rounds, history and matching |
| [Scale](tests/scale.py) | 204, 900 and 250 winners across the three examples. Timings vary. |
| [Inventory and bindings](tests/extensions.py) | 1,630 checks including 59 books, followed by simultaneous wallet changes and a 100-plan book |
| [External sources](tests/external_cases.py) | 314 checks on imports, evidence and claims |
| [Closeout](tests/closeout.py) | 12 serialized histories and two admissible successor books |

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

The first plan adds `44` as an entrant. The second adds `55`.
The suite counts each expected rejection as a pass.

A child can change an embedded result and recalculate its digest.
The parent test in `stress.py` checks that a reader using the original
parent detects the changed winners. Obtain the approved parent digest
independently before relying on an ancestry check.

These examples use synthetic data. They do not test a live issuer, network
finality, control of an account or settlement. See the
[known limits](README.md) before using a replay report.

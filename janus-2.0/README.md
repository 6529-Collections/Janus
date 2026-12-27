# Janus 2.0

Working Draft 8 proposes a format for replaying an allocation offline.
A plan contains the inputs and the steps that select recipients. The result
records how much each recipient earned in each phase. The examples use the
proposed wire version `2.0-wd8` dated 27 December 2026.

> [!WARNING]
> WD8 is experimental. Replay checks declared dates, overlapping observations
> and inventory dependencies. Check the original evidence for missing awards,
> omitted entrants and the dates of opening commitments. A matching result
> cannot establish who approved a plan or whether anyone received an award.

## What changed in WD8

A book has six badges. Two are already reserved. Three rounds award two,
two and one. The [full book](books/all-debits.book.json) exceeds capacity.
The [second book](books/later-debit.book.json) calls Saturday an opening
commitment even though it depends on Friday. WD8 rejects both.

A decision must also follow the records it uses and respect each declared
cutoff. Compare the signup decisions at [189](vectors/signup-decision-189.plan.json)
and [190](vectors/signup-decision-190.plan.json). The register closes at 190.
See the [issuer guide](ISSUER.md#current-balances-and-earlier-wins) for
combining balances while preserving historical awards.

## Try a consolation round

Four accounts hold tokens. Three qualify for a sale. Two earn spots.
The [sale plan](vectors/holder-roster.plan.json) records everyone who
qualified. A [second plan](vectors/consolation.plan.json) awards one spot
to the only qualifying account that lost, the address ending in `33`.

Use Python 3.12 with assertions enabled. Run commands in `janus-2.0/`.
Only the installation needs a package source.

1. Install the schema validator in your Python environment.

   ```sh
   python -m pip install jsonschema==4.25.1
   ```

2. Verify the [published example](vectors/consolation.result.json) and its parent.

   ```sh
   python replay.py --verify vectors/consolation.plan.json vectors/consolation.result.json --links vectors/holder-roster.plan.json
   ```

3. Look for `"ok": true` and `"stage": "complete"`. The report leaves
   `authority` and `settlement` unchecked. A nonzero exit signals a failure.
   Check the reported stage and confirm that you supplied the original files,
   including every parent. See the [offline checks](STRESS.md) for two
   attempts to claim a loss without qualifying.

## Specification

The six normative texts define WD8. The [review proposal](PROCESS.md)
describes the evidence needed for a release.

| For this task | Read |
| --- | --- |
| Encode a plan and compare its result | [Standard](STANDARD.md) |
| Calculate scores, draw winners or allocate limited supply | [Operations](OPERATIONS.md) |
| Attribute past entries when a wallet changes hands | [Identity over time](IDENTITY.md) |
| Reconcile several plans against the same supply | [Shared inventory](INVENTORY.md) |
| Use native assets or standing | [6529chain](6529CHAIN.md) |
| Import a register and handle claims | [External identities](EXTERNAL.md) |

## A festival with no wallet requirement at entry

Three students have 30, 10 and 20 visits. The top two each get two tickets.
The [plan](vectors/festival.plan.json) includes the attendance rows and the
frozen membership list. Only the CSV check needs the original file.

```sh
python external.py check-csv vectors/festival.plan.json attendance external/attendance.csv
python external.py claims vectors/festival.plan.json external/festival-1.journal.json
python external.py extend-claims vectors/festival.plan.json external/festival-1.journal.json external/festival-2.journal.json
python external.py verify-claims vectors/festival.plan.json external/festival-2.journal.json external/festival-2.receipt.json
```

The two members choose the same destination wallet. The final receipt routes
four tickets. No extra ticket leaves inventory and no transfer takes place.
Do not use real account data in examples.
All aliases and proof digests here are fictional. The short, predictable
aliases make examples readable and are unsuitable for production.

Compare the [attendance CSV](external/attendance.csv) and [membership export](external/members.json).

Read the [issuer walkthrough](ISSUER.md) to follow an appeal from the first claim through closeout. It explains the privacy review, authorized releases, claim windows and limits on what an attendance export can prove.

## Four overlapping audiences

The [200-place example](vectors/four-communities.plan.json) reserves 50 places
each for NFT owners, members in enrollment order, exhibition visitors and a
seeded newsletter draw. It matches across groups before awarding one place
per subject. The visitor set prioritizes ascending aliases. Use a list for arrival order. [Check the book](books/auditorium.book.json) or run these commands.

```sh
python external.py check-csv vectors/four-communities.plan.json visits external/visits.csv
python inventory.py books/auditorium.book.json
```

## Shared supply

```sh
python inventory.py books/full.book.json
python inventory.py --verify books/full.book.json books/full.receipt.json
python inventory.py --extend books/opening.book.json books/full.book.json
```

The first command computes the entire receipt. The second compares a claimed receipt with the full replay. The third checks whether the proposed book extends the previous one. Supply an independently trusted predecessor. The tool has no mutable authoritative state. A live issuer must separately serialize acceptance against the current digest.

## Time and ancestry

```sh
python replay.py vectors/new-day-45.plan.json
python replay.py --verify vectors/new-average.plan.json vectors/new-average.result.json
python replay.py --links vectors/new-entry-after.plan.json vectors/prior-1.plan.json
```

Result verification and ancestry verification are separate. The link command requires the explicit files of all parent plans. It checks each referenced result by recomputing its parent. It cannot authenticate who approved these plans or verify off-chain entry and identity evidence.

## Verify a published result

```sh
python replay.py --verify vectors/prior-1.plan.json vectors/prior-1.result.json
python replay.py --verify vectors/one-winner.plan.json vectors/one-winner.result.json --links vectors/prior-1.plan.json
```

Use `--plan-hash` and `--result-hash` with independently obtained digests. Without those arguments the tool checks agreement with the supplied files. Add `--links` for ancestry. The stage field distinguishes the plan, result and ancestry checks. The report names checked parents and lists unchecked input sources. A matched rejection still exits unsuccessfully. Use `--core-only` to rehearse refusal of optional plan profiles before execution. The normal reader supports all profiles.

The [CSV importer](external.py) takes a kind string, a chain string and raw bytes. A numeric chain argument returns `E_CSV`. The header follows the same quoting rules as other fields.

## Files

| Input or tool | Output or companion |
| --- | --- |
| [Plan schema](schema/plan.schema.json) | [Result schema](schema/result.schema.json) |
| [Book schema](schema/book.schema.json) | [Book receipt schema](schema/book-result.schema.json) |
| [Claim journal schema](schema/journal.schema.json) | [Claim receipt schema](schema/claim-result.schema.json) |
| [CSV import schema](schema/import.schema.json) | [Schema source](schema_source.py) |
| [Plan evaluator](replay.py) | [Plan cases](vectors/index.json) |
| [Inventory checker](inventory.py) | [Book cases](books/index.json) |
| [Claim and import tools](external.py) | [Issuer walkthrough](ISSUER.md) |

Run the tools on the original bytes. Parsing JSON first can hide duplicate
keys. The schemas alone cannot check every numeric bound, relationship or
accounting rule. Use the [test suite](STRESS.md) with bounded offline data.

## Check a publication

For books, pass `--book-hash` and `--receipt-hash` to `inventory.py --verify`.
For claims, `external.py verify-claims` accepts `--plan-hash`, `--result-hash`,
`--journal-hash` and `--receipt-hash`. Each takes an independently obtained
digest. The result digest identifies the allocation, even when a later
claim fails. See the [report schema](schema/verification.schema.json)
and [comparison order](STANDARD.md#verification-reports).

## Migrating from Working Draft 7

Keep each original document with its versioned reader. Check decision dates
and raw balances across the whole graph. Separate awards that depend on an
active plan from the opening commitments. Rebuild hashes from parents to
children and obtain fresh approval before relying on the new documents.

Identify the population for each earlier round that contributes entries
or losses and recover the evidence. Obtain fresh approval. Give the decision
its actual second and index. A record without an index asserts zero.
Recompute all parent results before preparing dependent plans. If the
population is unknown, report wins alone. Keep earlier versions and
signatures intact.

The sale plan above commits to the roster after the threshold and before
the rank cutoff. Check the original balances and entry policy separately.
For a merger, use `successor` and update the current candidates. Preserve
historical attribution. Compare claim times with snapshot seconds, history
ends, record seconds and the plan decision time. The festival claim window
opens at second 50 and closes at second 100.

[Documentation history](../CHANGELOG.md) · [Apache License 2.0](../LICENSE)

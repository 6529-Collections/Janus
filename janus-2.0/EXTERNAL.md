# External identities, imports and deferred claims

A festival can reserve tickets for members before anyone connects a wallet. The issuer freezes the membership register, allocates tickets to aliases and records each later choice of destination in a separate claim journal. Several members can choose the same wallet and keep distinct entitlements. The [festival example](ISSUER.md) follows two such claims through review.

A creator can also combine that audience with NFT holders. An offline executor never signs in, calls an issuer or treats a downloaded contact list as verified.

**Janus 2.0 · Working Draft 29** · Normative profile · `2.0-wd23`

## 1. Identity scope and rights

These additions to [the standard](STANDARD.md) are normative and apply together. All object shapes are closed. All fields are required unless marked optional. Use the common encoding, comparison, error order and digest rules. Errors below use the ordinary single-field error object.

- Extend Chain with `external:` followed by a nonzero Digest. This is an issuer-controlled namespace, usable as a plan destination, stock chain, declared source or claim target. It is never a wallet calendar network, EVM block or native state. Use a fresh scope per project or authorized linkage boundary. Publish its issuer and purpose.
- An Address for this domain is `x:` followed by a nonzero Digest. The issuer `MUST` assign opaque random aliases or pseudonyms with equivalent privacy protections. The same string in two domains has no implied relationship. Use the exact alias including prefix for ranking, ordering and draw inputs. External addresses are subjects, never wallets. Their form applies to plain destination tables, groups, histories, calendar subjects, ordinary records, matches and allocations. Raw dated wallets stay 20 bytes.
- A plan with external destination `MUST NOT` declare `delivery`. It can use `spot` or the new unit `{"kind":"right","id":"festival-pass"}`. A right represents one indivisible entitlement under published terms and works on **any** destination. Require the normal Uint budget, even for an empty award. Only grants can issue rights. The inventory key is chain, kind and ID with Uint maximum capacity. Shared rights need a common stock key in one authoritative book or explicit reconciliation across keys, even within one book. The same ID under different kinds does not link stocks.
- The optional plan field `claim` declares a deferred route under [section 4](#4-deferred-claims). It does not change the result shape or the original inventory debit.

Publish the eligibility cutoff, issuer, accounts covered, exclusions, policy for multiple accounts, mapping authority, terms and expiry separately. A pseudonym is an account reference. It cannot establish one unique human. To limit a person to one award, first resolve every known source to a common subject using explicit mappings or groups, then enforce the ceiling.

## 2. Declared sources and SSO

Only `set`, `list` and `scores` inputs can replace their ordinary block snapshot with a declared source. It requires `method` (Text) on that input. A plain input without a snapshot still uses the destination domain.

| Snapshot field | Meaning |
|---|---|
| `kind` | `csv`, `sso` or `register` |
| `chain` | Domain of the rows, any Chain. SSO requires an external domain. |
| `at` | Uint Unix second of the eligibility cutoff |
| `evidence` | Digest of the exact source file. For CSV use the original bytes. For SSO or another register use the issuer's frozen, pseudonymized export. |

A declaration about an EVM or native population uses wallet or principal rows respectively. It makes no statement about a block. Apply [section 5.2](STANDARD.md#52-snapshot-and-cross-chain-selection) mapping exactly when the declared source domain differs from the destination.

**Mapping consistency.** For a given destination, compare mappings across all declared sources by (source domain, at, raw address), even across kinds and evidence files. Keep this key separate from native and block views. Apply it to all active plans and all evidence plans in a book, and to the root and all reachable plans in an ancestry check. A conflict gives `E_BINDING`. As elsewhere, distinct cutoffs or source domains do not share a mapping key. Different source domains require independent mappings even when two aliases look identical.

**CSV consistency.** Within a plan, across all evidence and active plans in a book and across the root and all reachable parents in link mode, compare every CSV snapshot, including unused inputs. The key is (evidence digest, table kind, snapshot chain). Equal keys require identical raw `rows` in the same order. Compare decoded values before mapping, grouping or filtering. A difference gives `E_BINDING` in the snapshot binding pass, even with different cutoffs, IDs, destinations or methods. This comparison needs no source file. The [import check](#3-csv-import-and-evidence-checks) separately checks the bytes.

**Evidence review.** Different table kinds or chains can avoid this comparison even when they cite the same file. Check each declaration against the original bytes. One file cannot have both the score and address headers. A `set` and a `list` derived from identical CSV bytes must describe the same ordered addresses. Treat a contradiction as a source review failure even if execution succeeds.

### Membership and sign-in

The issuer checks sign-in and membership outside Janus. For OpenID Connect use the validated issuer and subject within the intended relying-party context, respecting pairwise identifiers. Never join accounts by email, display name or shared device. A membership decision needs explicit evidence beyond successful sign-in. Freeze eligibility once. A later sign-in can prove control for a claim but cannot recalculate the population. Evidence availability and source accuracy have separate review statuses under [section 8](STANDARD.md#8-reproduction-and-proof).

### Disclosure and participant review

Do not publish credentials, session tokens, raw provider IDs, employee or student numbers, email addresses or unsalted hashes of predictable identifiers. Restrict access to the lookup. Generate a disclosure-specific export before computing evidence digests. Explain residual linkage risks, restricted access and retention. If publishing row data would identify people, restrict the evidence or use a smaller invitation declaration. Report limits on public replay honestly.

Before submission review the combined disclosures across mappings, inputs, results, parent plans, books, journals, receipts and explanations. A random alias can still expose membership when one table links a wallet to that alias and another lists attendees. Select authorized public release, restricted independent verification or a derived invitation with an explicit limit on what is verifiable. Restrict the complete plan itself when needed.

Before selection privately confirm each participant's event, namespace, alias, relevant source facts, cutoff and effective representative against the frozen input revision. Include a correction deadline, appeal contact and recovery route for lost or changed accounts. Bind the alias assignment version and terms to the approval. Resolve disputed assignments before use or disclose and exclude unresolved rows. Do not silently reassign a winning alias when a login changes.

## 3. CSV import and evidence checks

An importer takes a table kind, a source Chain and the original bytes. This is a strict subset of [RFC 4180](https://www.rfc-editor.org/rfc/rfc4180). Decode UTF-8 without a BOM. Accept LF or CRLF between records and one optional final terminator. Reject bare CR, blank records, embedded newlines, unmatched quotes, quotes inside bare fields and text after a closing quote. A field is bare or entirely enclosed in double quotes. Inside quotes a doubled double quote represents one quote. Split only on commas outside quotes. Never trim, case-fold, normalize, evaluate formulas or infer numeric types.

After decoding, require this exact header and the matching field count on every row.

| Table | Header | Output rows |
|---|---|---|
| `set` or `list` | `address` | Array of Address strings for the source Chain |
| `scores` | `address,value` | Array of objects with `address` and `value` (Uint) |

Preserve every data row in file order, even for a set. A header alone means an empty table. Check kind then source Chain before opening the file. Invalid arguments, encoding, syntax, field count or scalar give `E_CSV`. Check the entire file before checking duplicate addresses, which give `E_DUPLICATE`. Return exactly `{"evidence":Digest,"rows":array}` on success.

### Verifying the source file

To verify CSV evidence, first replay the given plan and propagate any rejection. Find the specified input ID with a CSV declaration or return `E_REF`. Import under its kind and declared chain, propagating import errors. Require both the file digest and ordered rows to match or return `E_EVIDENCE`. On success return the import object with two additional fields, `planHash` (the computed plan digest) and `id` (the exact input ID). Use the returned evidence digest in the review detail with the actual reviewer, scope and method. Missing files are unavailable. A plan replay by itself checks only declarations and rows, without opening a file. Two equivalent line endings can give the same rows and different evidence digests.

For physical attendance define the treatment of re-entry, duplicate scans, replacement badges, missing observations and cutoff before aggregating. Supply one row per subject. Supply zero only for a known zero. Use an explicit intersection for a visitors-only ranking. A set yields canonical address order after resolution. A list preserves priority. For random priority use a committed draw. Disclose which one governs oversubscribed groups and that matching can reassign provisional seats.

## 4. Deferred claims

A plan `MAY` include `claim` only for `spot` or `right` and only without `delivery`. The object contains `chain` (any single target Chain), `opens` (Uint Unix second, inclusive), `until` (positive Uint Unix second, exclusive) and `method` (Text describing authorization, cutoff, routing and fulfillment). Require `opens` strictly below `until`. It must be at least as late as every supplied `blockTime` and every declared `snapshot.at` second from [section 2](#2-declared-sources-and-sso). The same lower bound applies for each history `end`, each record `at` and the optional plan decision `at`. Include unused inputs. Missing, reversed or earlier openings give `E_SCHEMA`. No timestamp is inferred from a block number.

A claim routes **all** units of one awarded phase and subject. The target can be a wallet on an EVM chain, a 6529chain principal or an external alias. Several subjects can choose one target. An issuer delivering to a native wallet must separately establish the correct wallet and permission at fulfillment.

### Claim journal and receipt

Supply the original plan and a separate journal. Each journal contains exactly `janus` (`2.0-wd23`), `planHash`, `resultHash` (both Digest) and `claims` (ordered array, possibly empty). Each row contains exactly these fields.

| Field | Rule |
|---|---|
| `phase` | ID of the awarded phase |
| `subject` | Address on the plan destination |
| `address` | Address on the claim target chain |
| `at` | Uint decision second |
| `evidence` | Digest of a separate, privacy-reviewed authorization record for this row |

Apply these checks in order.

1. Replay the original plan, propagating any error. Without a claim policy return `E_REF`.
2. Parse the journal under [encoding rules](STANDARD.md#3-encoding-and-identifiers). Use `E_JSON`, then `E_VERSION` for an explicit wrong version, then `E_SCHEMA` for any shape, range or address defect.
3. Compare both digests to the replay or return `E_LINK`. A digest covers the entire canonical object.
4. Reject repeated (phase, subject) pairs or repeated evidence digests anywhere with `E_DUPLICATE`.
5. In array order require nondecreasing times, each at or after `opens` and strictly below `until`, and a positive allocation for the given pair. Otherwise return `E_CLAIM`.
6. Return exactly `janus`, `planHash`, `resultHash`, `journalHash` (digest of the journal), `routes` (claim rows in order, each augmented by the allocation's `amount` string) and `unclaimed` (remaining original allocation rows in their original order). Include empty arrays. No route creates another inventory charge.

### Extending a journal

For extension, check the new journal then the old one under the same plan. The old claims must be an exact canonical prefix and the candidate strictly longer. Otherwise return `E_PREFIX`. Return the candidate receipt on success. A verifier `MUST` compare the whole receipt.

The issuer must authenticate the claimant, verify control of the target, bind the evidence to this plan, result, phase, subject, amount, target and time, and accept once against the authoritative previous digest atomically. Journal replay cannot prove those facts or prevent competing branches. It never transfers value. An expired, withdrawn or unclaimed award stays charged until separately reconciled.

## 5. Conformance

An implementation of this profile `MUST` support external subjects, rights, declared snapshots, CSV import and verification, journal replay, extension and receipt comparison. Report failed execution, missing evidence and unsupported profiles separately. Issuer adapters can use [OpenID Connect](https://openid.net/specs/openid-connect-core-1_0.html#ClaimStability) or other login mechanisms. No particular sign-in product is required.

A successful `verify-claims` compares the claim receipt against a single plan and journal. It cannot check releases or a superseding book. Before accepting a route, establish the current award under the following procedure.

## 6. Current awards and corrections

These are duties of the live issuer. They add no fields to the offline documents. Report [fulfillment, source verification and current authorization](STANDARD.md#review-scope) separately from replay.

1. Publish the decision clock, acceptance window, queue policy and any separate exercise deadline. Accept only after approval and eligibility freeze and within the declared window, using the decision time. A timely application alone does not reserve a late acceptance. `unclaimed` means unrouted, including after expiry. Publish whether a cap follows the award subject or requires an additional check on the target. The plan ceiling follows the subject.
2. Authenticate the claimant and the chosen target in its own domain. Check wallet control for EVM, current principal policy for a native target and issuer-confirmed account authority for an external alias. At acceptance check the current event revision, approved plan and result, active entitlement, any applicable book revision and authoritative journal head together. Check and commit once as one serialized decision. A new digest alone cannot authorize an already carried award.
3. For a correction, stop affected intake, capture the final accepted heads and resolve any concurrent decision in one order. If a claim won that race, include it in the closing record. If the replacement won, refuse the stale claim. Reconcile each old phase and subject by quantity to exercised, retained, disputed, replaced or explicitly released units. Count each binding obligation once, preserve previous routes and document any authorized supersession separately. Never copy authorization to a new plan. Failed delivery, an unanswered claim or time passing cannot release stock by itself.
4. Bind the successor approval to the prior revision, closeout, new terms and new digests. Retire the old intake before opening the successor. For a fresh claim on an unreleased award use the [carried claim check](INVENTORY.md#7-claiming-a-carried-award) with the original claim window and the current revision. Provide a dispute path and explain the decision to affected participants. A local book or journal replay alone cannot verify that this happened.

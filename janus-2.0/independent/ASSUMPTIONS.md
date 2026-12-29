# Standalone reader assumptions

The [standalone reader](README.md) implements the `2.0-wd23` interface of Janus 2.0 Working Draft 42. For `2.0-wd42` policy plans, see the [separate JavaScript trial](../trials/wd42/README.md). These notes explain how to interpret its reports and reproduce its behavior at the command line. The [standard](../STANDARD.md) governs conformance. For issuer review, also run the [reference reader](../README.md) to identify address priority at selection boundaries and conflicting CSV declarations. The standalone reader also omits the local `selectedPopulation`, `matchOrder`, `laterBindings` and `staticGroups` checks. Inspect these with `python replay.py PLAN`.

## Files and commands

- CLI option tokens start with two hyphens. A malformed batch line is a usage error. Every path is interpreted relative to the caller's working directory unless absolute.
- Optional file pins are literal strings. Operational failures return an object with `ok` set to false and a status. The same convention applies to unavailable files outside verification.
- A wire document can contain up to 128 nested objects and arrays. A parse failure gives `E_JSON`. An unreadable journal gives `unavailable`. A readable journal that fails the replacement checks gives `E_CLOSING`.

## Interpreting evidence

- Verification includes root source rows as soon as plan execution succeeds, even on a later failure. It reports applicable identity warnings and flags a nonempty roster equal to the winners with `winnersOnly`. A completed link check collects warnings by plan digest. For plans with prior records, inspect `ancestry` before relying on earlier awards.
- The test data are synthetic. Review source, eligibility, supply and identity evidence independently.

## Validation boundaries

- For a record with an embedded roster, calendar coverage checks use exactly that roster. A winning address outside it fails the later record consistency pass.
- The chain identifier for 6529chain accepts any Bytes32 network ID. Principal and external namespace IDs must be nonzero. Native NFT mode consistency at a snapshot is checked among nonempty tables. Inventory family checks compare stock and output units.
- The CSV profile admits only addresses, decimal values and literal headers. A comma, quote or newline decoded inside a field cannot form any of those values, so the importer rejects such fields during parsing.

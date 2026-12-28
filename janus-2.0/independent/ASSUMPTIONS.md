# WD14 implementation assumptions

- CLI option tokens start with two hyphens. A malformed batch line is a usage error. Every path is interpreted relative to the caller's working directory unless absolute.
- Verification includes root source rows as soon as plan execution succeeds, even on a later failure. It reports applicable identity warnings and flags a nonempty roster equal to the winners with `winnersOnly`. A completed link check collects warnings by plan digest. For plans with prior records, inspect `ancestry` before relying on earlier awards.
- For a record with an embedded roster, calendar coverage checks use exactly that roster. A winning address outside it fails the later record consistency pass.
- The chain identifier for 6529chain accepts any Bytes32 network ID. Principal and external namespace IDs must be nonzero. Native NFT mode consistency at a snapshot is checked among nonempty tables. Inventory family checks compare stock and output units.
- The CSV profile admits only addresses, decimal values and literal headers. A comma, quote or newline decoded inside a field cannot form any of those values, so the importer rejects such fields during parsing.
- Optional file pins are literal strings. Operational failures use an object containing a false `ok` and a status. The same convention is used for unavailable files outside verification.
- No source, eligibility, supply or identity evidence is trusted implicitly. The test data are synthetic.

# Contributing to Janus

Help readers turn the distribution language into unambiguous plans. A worked example, a
clearer operation description or a glossary can be useful without writing code.

## Contributing inference

Start with [`README.md`](README.md).

### Work through a distribution plan on paper

Pick a documented example of `CREATE_ALLOWLIST`. Label three fictional wallets A, B and
C. Write the input and output of each operation in a table. For
`TRANSFER_POOL_CONSOLIDATE_WALLETS`, explain what happens when two wallets belong to one
consolidation.

Ask a second reader or model to calculate the result without seeing your table. Compare
the first row where the answers differ. Quote the exact operation and argument that need
clarification and propose a worked example that resolves the ambiguity.

You can give an AI agent this starting prompt.

> Check whether two readers can compute the same result from the operation descriptions.
> Identify the relevant source and one counterexample to try. Give me a plan, the
> expected result and what remains unverified. Use only public material. Do not post,
> push or take any live action.

## Share your work

Check existing work for overlap and use one focused pull request. Include the revision,
a small example, how you checked it and any limits. For a larger effort, share one
result before asking people or agents to divide the rest. Review every suggestion
yourself. Sign off your own commits under the [Developer Certificate of
Origin](https://developercertificate.org/). Keep private data and security concerns out
of public reports.

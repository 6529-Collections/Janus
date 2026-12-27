# Janus

Janus describes how a distribution plan assigns mint spots or other awards.
For example, a creator can offer a spot to each of the two largest holders
who meet a balance threshold.

| Version | Where to start |
| --- | --- |
| [Janus 1.0](janus-1.0/README.md) | Read a historical NFT allowlist. Look up the JavaScript operations, their parameters and the order in which they act on a plan. |
| [Janus 2.0](janus-2.0/README.md) | Try Working Draft 10. Replay a plan offline, check its inputs against the evidence you have and compare the awards with a published result. |

Janus 2.0 is a proposal. The [holder example](janus-2.0/STANDARD.md#1-a-holder-allowlist-in-one-file)
uses synthetic data. Replaying it calculates who qualifies. It does not mint
tokens, transfer funds or establish who controls an account.

For an earlier distribution, keep the original plan, engine and result.
Read the [migration notes](janus-2.0/STANDARD.md#11-ens-and-legacy-plans)
before comparing awards across versions.

[Documentation history](CHANGELOG.md) · [Apache License 2.0](LICENSE)

# Janus 1.0 operation reference

Janus 1.0 is a language embedded in JavaScript for assigning NFT mint
spots. Use this reference to read a historical plan. The order of its
operations, the state of each pool and the engine revision can all affect
which wallets receive spots.

A plan builds an allowlist in three stages.

1. **Populate the pools.** Gather transfers, token holdings or a list of
   wallets. A token pool preserves the association between tokens and owners.
2. **Organize the distribution.** Each phase contains components. A
   component draws from one or more items, each of which names a pool.
3. **Select and award.** Filter or sort an item, take a subset and apply
   any exclusions. A component can draw wallets across its items and
   assign spots to the remaining wallets.

The [original reference](https://github.com/6529-Collections/Janus/blob/67bd4082f36d18ec6ce9f6e682ec902b2224d756/README.md)
describes the 26 operations below. For a historical distribution, check the
engine revision, inputs and intermediate results. In particular, the engine
can accept a consolidation operation without changing ownership. See the
[implementation and migration notes](../janus-2.0/STANDARD.md#11-ens-and-legacy-plans).

For example, selecting the first ten tokens can leave several tokens
with one owner. Selecting the first ten wallets counts wallets instead.
Keep that distinction when comparing a plan with a [Janus 2.0
translation](../janus-2.0/README.md).

## Create the allowlist and pools

Each operation that creates an allowlist, pool, phase, component or item takes
three strings. Give it a system-wide unique `id`, a short `name` and a
`description` of its purpose. Later references use the string ID of an
existing object of the indicated type.

### `CREATE_ALLOWLIST`

Start a distribution with `id`, `name` and `description`.

### `GET_COLLECTION_TRANSFERS`

Download transfers into a transfer pool. Set `contract` to the ERC-721 or
ERC-1155 contract address (string) and `blockNo` to the last block to
include (number).

### `CREATE_TOKEN_POOL`

Build a token pool from the NFT contract address `contract` (string) through
`blockNo` (number). Set `consolidateWallets` to `true` to request combined
holdings or `false` to keep wallets separate. The optional `tokenIds` string
restricts the pool to the [listed IDs](#filter-an-item-by-token-id).

### `CREATE_CUSTOM_TOKEN_POOL`

Supply `tokens`, an array of objects. Each object gives the wallet address
`owner` (string) and an optional unique token `id` (string). If you omit the
ID, Janus assigns it by position, starting at 1.

### `CREATE_WALLET_POOL`

Supply `wallets`, an array of wallet address strings. The original
reference recommends listing each address once.

### Consolidate wallets

Both operations ask the delegation tool to consolidate wallets at
`consolidationBlockNumber`, a positive integer identifying a block.

| Operation | Pool to consolidate |
| --- | --- |
| `TRANSFER_POOL_CONSOLIDATE_WALLETS` | `transferPoolId` |
| `TOKEN_POOL_CONSOLIDATE_WALLETS` | `tokenPoolId` |

## Build the phases

Each operation also takes the [common strings](#create-the-allowlist-and-pools).

| Operation | Effect and additional parameters |
| --- | --- |
| `ADD_PHASE` | Add a stage to the distribution. |
| `ADD_COMPONENT` | Add a component to phase `phaseId`. |
| `ADD_ITEM` | Attach `poolId` to component `componentId`. Set `poolType` to `TOKEN_POOL` or `CUSTOM_TOKEN_POOL` (string). |

## Filter an item by token ID

Every `ITEM_` operation takes `itemId`. For the two filters, supply
`tokenIds` as a comma-separated string of IDs and inclusive ranges.
For example, `1,2,3,4-10,12` names tokens 1 through 10 and token 12.

| Operation | Effect |
| --- | --- |
| `ITEM_EXCLUDE_TOKEN_IDS` | Remove the listed tokens. |
| `ITEM_SELECT_TOKEN_IDS` | Keep only the listed tokens. |

## Sort an item's wallets

| Operation | Sort key |
| --- | --- |
| `ITEM_SORT_WALLETS_BY_TOTAL_TOKENS_COUNT` | Total number of tokens per wallet in the item |
| `ITEM_SORT_WALLETS_BY_UNIQUE_TOKENS_COUNT` | Number of distinct tokens per wallet in the item |
| `ITEM_SORT_WALLETS_BY_MEMES_TDH` | Each wallet's Total Days Held (TDH) for The Memes at `tdhBlockNumber`, a valid block number |

The original reference names TDH version 1.1 and links to the historical
[community metrics page](https://seize.io/community-metrics). It does not
specify tie handling for these sorts.

## Take or remove part of an item

Set `count` to a positive integer. The original reference recommends keeping
it at or below the number of tokens or wallets in the item, as applicable.
Each operation acts on the current order.

| Operation | Effect |
| --- | --- |
| `ITEM_REMOVE_FIRST_N_TOKENS` | Remove the first `count` tokens. |
| `ITEM_REMOVE_LAST_N_TOKENS` | Remove the last `count` tokens. |
| `ITEM_SELECT_FIRST_N_TOKENS` | Keep only the first `count` tokens. |
| `ITEM_SELECT_LAST_N_TOKENS` | Keep only the last `count` tokens. |
| `ITEM_REMOVE_FIRST_N_WALLETS` | Remove the first `count` wallets. |
| `ITEM_SELECT_FIRST_N_WALLETS` | Keep only the first `count` wallets. |

## Exclude wallets from an item

- `ITEM_REMOVE_WALLETS_FROM_CERTAIN_COMPONENTS` excludes wallets that
  already received spots from components in `componentIds`, an array of IDs.
- `ITEM_REMOVE_WALLETS_FROM_CERTAIN_TOKEN_POOLS` excludes wallets in
  `pools`, an array of objects with `poolId` and `poolType`. The type
  string accepts `TOKEN_POOL`, `CUSTOM_TOKEN_POOL` or `WALLET_POOL`.

## Select wallets and assign spots

Each operation takes `componentId` and acts across that component's items.
Both random selections take a `seed` string and retain only the selected wallets.
Reproducing a draw also requires the original engine and ordered inputs.

| Operation | Additional parameter |
| --- | --- |
| `COMPONENT_SELECT_RANDOM_WALLETS` | `count`, a positive integer. The reference recommends at most the number of distinct wallets across the items. |
| `COMPONENT_SELECT_RANDOM_PERCENTAGE_WALLETS` | `percentage`, an integer or floating-point number. The original describes a positive value and also gives an inclusive range of 0 to 100. Check the engine's treatment of zero. |
| `COMPONENT_ADD_SPOTS_TO_ALL_ITEM_WALLETS` | `spots`, a positive integer. Add that many spots to each wallet across the items. |

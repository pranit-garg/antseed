# weekly-credit.mjs: read-only creator credit query (Node 22, no deps)

`node weekly-credit.mjs --db attribution.sqlite --code <code> [--since 2026-12-09] [--json out.json]` or `--address 0x.. [--address 0x..] --label ".."`. No keys, no signing, no transactions; public Base RPCs (publicnode 50k-block logs, tenderly 10k fallback) and antseedstats.com.

Contracts (Base 8453; registry `deposits()`/`channels()` is read live and wins): Registry `0xf33fC901…31B69B0`, USDC `0x833589fC…bdA02913`, AntseedDeposits `0x0F7a3a8f4Da01637d1202bb5443fcF7F88F99fD2`, AntseedChannels `0xBA66d3b4fbCf472F6F11D6F9F96aaCE96516F09d` (deploy block 44469557, both). Found in `packages/node/src/payments/generated-contract-addresses.ts:6-9,31` and `packages/contracts/deployments/base-mainnet/current.json:62,80,104,113`. ABI: `packages/contracts/payments/AntseedDeposits.sol:54-55,146`, `AntseedChannels.sol:84-85`; the CLI reads balance the same way (`apps/cli/src/proxy/buyer-chain-reader.ts:17,40`).

Numbers per address:
- escrow_now / available / reserved: `getBuyerBalance(buyer)` eth_call now (reserved = locked in open channels).
- wallet_usdc: `USDC.balanceOf(buyer)`, money not yet deposited.
- deposited_7d / withdrawn_7d: sum of `Deposited` / `WithdrawalExecuted` logs (buyer = topic1) since `--since` (block found by timestamp search).
- paid_7d / settles_7d: sum of `ChannelSettled.delta` (buyer = topic2), gross USDC paid to providers incl. the 4% fee. Channels opened = `Reserved` count (JSON).
- *_all_stats: antseedstats.com `/api/v1/buyers/{a}` lifetime spend and deposits (third party, lags chain by minutes). paid_7d_stats: `/buyers/{a}/daily`, whole UTC days only, last 1-2 days often missing.

Limits: install-to-wallet link exists only in our attribution table, never on chain. A deposit made by a relay or another wallet counts for the buyer it names. One person can use many wallets. No per-request usage, tokens or models on chain here (antseedstats has them for buyers who share them). Free-tier usage is not counted. All-time on chain (`--chain-all-time`) needs thousands of tenderly calls because publicnode refuses logs older than its window without a token. 7-day scans take about 4 min (~600 calls).

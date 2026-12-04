# Trust402 — Uniswap integration feedback

Collected while building the proof-gated signer for the Uniswap Trading API
(ETHGlobal Agentic Markets, Continuity Track). Updated as we go.

## Trading API

- (pending) testnet support and the `protocols` / UniswapX relationship on
  Base Sepolia.
- (pending) Permit2 signing flow: whether approval and swap signatures can be
  batched/skipped for a first trade.
- (pending) quote freshness: what the actual TTL is, and how a stale quote
  should be reported (`/swaps` status vs. a re-quote).

## Developer platform

- (pending) API key onboarding for a hackathon bot: what the allowlist /
  permissioned-pool path changes for plain public pools.

## Liquidity (Base Sepolia)

- (pending) whether WETH/USDC CLASSIC quotes return on testnet, and which pair
  to fall back to if `NoRouteFound`.

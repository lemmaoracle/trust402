# Trust402 — Uniswap integration feedback

Collected while building a proof-gated swap agent against the Uniswap Trading
API (ETHGlobal Agentic Markets, Continuity Track). Updated as we go.

## Trading API

### Request schema is stricter than the docs imply
- `POST /quote` rejects `slippageTolerance` as a string (`must be a number`),
  while other numeric fields (amounts) take strings. Easy to trip.
- `routingPreference` only accepts `BEST_PRICE` / `FASTEST`; `CLASSIC` is
  rejected (`must be one of [BEST_PRICE, FASTEST]`). The CLASSIC route on
  testnets is selected through `protocols: ["V2","V3","V4"]`, not through
  `routingPreference`. This is a real point of confusion for a testnet build
  where UniswapX is unavailable: the obvious way to ask for CLASSIC fails.
- Error bodies are clear and useful (`errorCode`, `detail`, `requestId`) — good.

### Auth
- An unauthenticated key returns `401 {"errorCode":"Unauthorized"}` — fast and
  clear, which made it easy to separate "bad request" from "no key" from
  "no route" while building the client.

### Testnet (Base Sepolia 84532)
- The key question we could not answer without an API key: whether
  WETH/USDC returns a CLASSIC route on Base Sepolia at all, or comes back as
  `NoRouteFound` because liquidity is thin. If liquidity is the blocker, a
  documented testnet pair (or a recommended fallback) in the docs would save
  every hackathon team the same dead end.

## Developer platform
- API key onboarding for a hackathon bot: the allowlist / permissioned-pool
  path and whether plain public pools need anything beyond `x-api-key` is not
  obvious from the portal.

## Permit2 / swap signing
- The `signature` + `permitData` pairing (both present or both omitted, and
  `permitData: null` must be dropped entirely) is subtle; a worked example for
  a stacked flow (approval signature → swap signature) would help.
- Quote TTL: the real window between `/quote` and signing before a quote is
  rejected is not stated; we defaulted to 30 s.

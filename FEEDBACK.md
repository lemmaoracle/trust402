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

### Testnet support (the biggest friction)
- **Base Sepolia (84532) returns no route at all** with a valid key:
  `/quote` → `404 UpstreamTimeoutError` ("A routing dependency timed out or
  failed") for WETH→USDC, USDC→WETH and USDC→DAI, at any amount, and with
  `protocols: ["V3"]` alone. Retrying does not help.
- **Ethereum Sepolia (11155111)** and **Unichain Sepolia (1301)** both return a
  CLASSIC quote. On Unichain Sepolia only one USDC address has liquidity
  (`0x31d0…3768F`); a second commonly-listed USDC returns `NoRouteFound`. A
  "testnet token addresses with liquidity" note in the docs would save a lot of
  time.
- We ended on Unichain Sepolia (Uniswap's own chain). A one-line statement of
  which testnets the Trading API currently routes, per pair, would be worth more
  than any other doc in a hackathon.

### Response shape
- The live `/quote` body nests the output under `quote.output` as
  `{amount, token, recipient, minimumAmount}`, not a flat `output` string. Easy
  to get wrong from a first read of the docs; a response example would help.
- `/swap` takes the whole `/quote` body spread at the top level; if you include
  `permitData` you must include `signature` too ("permitData without its
  required peers [signature]"). Clear error, but only found by hitting it.

## Developer platform
- API key onboarding for a hackathon bot: the allowlist / permissioned-pool
  path and whether plain public pools need anything beyond `x-api-key` is not
  obvious from the portal.

## Lemma SDK
- Pinning `@lemmaoracle/sdk` to `0.0.23` made proving fail with
  "Failed to fetch circuit artifact: ipfs://…": that version only resolves
  artifacts from `ipfs.io`. `0.1.3` tries `artifacts.lemma.workers.dev/ipfs/`
  first and then falls back across gateways, so a freshly registered circuit
  proves immediately. Upgrading also required `@lemmaoracle/spec@0.1.0`.

## Permit2 / swap signing
- The `signature` + `permitData` pairing (both present or both omitted, and
  `permitData: null` must be dropped entirely) is subtle; a worked example for
  a stacked flow (approval signature → swap signature) would help.
- Quote TTL: the real window between `/quote` and signing before a quote is
  rejected is not stated; we defaulted to 30 s.

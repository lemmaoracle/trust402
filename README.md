# Trust402

**_Markets trust layer. Bind AI agents with ZK proofs. Let them pay and trade autonomously._**

For AI agents to evolve from simple API callers into true economic actors, they need identity, authorization boundaries, and verifiable audit trails. Trust402 is the trust layer for the [x402 payment protocol](https://github.com/coinbase/x402) that makes this possible — for payments first, and, with the Uniswap gate added at ETHGlobal Agentic Markets, for trades as well.

It equips AI agents with ZK-proof artifacts: committing their credential via Poseidon hashes, proving their role membership and spend limits through Circom circuits (Groth16 on BN254), and submitting both proofs to the [Lemma oracle](https://lemma.frame00.com/) for immutable on-chain settlement.

While this implementation uses Groth16/Poseidon, the underlying Lemma protocol is algorithm-agnostic: developers can register arbitrary ZK circuits (Circom, Halo2, etc.) and swap commitment schemes (Poseidon2, Rescue-Prime, lattice-hash) without protocol-level changes.

Two deployments share this layer: the payment demo runs on Base Sepolia, and the
**Proof-Before-Swap** demo (this event) runs on **Unichain Sepolia** — the Trading
API routes WETH→USDC there, whereas Base Sepolia returns no route.

The result: agents can autonomously pay and trade within cryptographically enforced constraints. No valid proof, no signature. Proof artifacts and their attestations are handled separately from the local Groth16 check.

## How this repository is maintained

Development decisions and strategy for Trust402 are managed in CLUBS, our coordination system. The OpenSpec documents in this repository are snapshots synced from those decisions.

## Packages

| Package | Description |
|---|---|
| `@trust402/roles` | ZK role-enforcement circuits (Groth16 + BN254). Witness builder, `fieldHash`, and on-chain submit. |
| `@trust402/identity` | Agent identity proof (`agent-identity-v1`) — commit, prove, and submit via Lemma SDK. |
| `@trust402/protocol` | Buyer-side `wrapFetchWithProof` — composes proof generation into the fetch pipeline. |
| `@trust402/tool-gate` | Pre-tool hooks (Claude Code `PreToolUse`, OpenCode `tool.execute.before`) that evaluate swap calls against the same proof gate. |
| `@trust402/cli` | CLI for agent identity operations (`trust402` command). |
| `@trust402/demo` | End-to-end demos: the proof-gated swap scenario (this event) and the x402 resource server + agent CLI. |

## Documentation

- [Quickstart](docs/quickstart.md) — install the buyer SDK, create an
  `IdentityArtifact`, and gate a buyer agent's `fetch`.
- [Docs index](docs/README.md) — package map, guides, and limitations.

## Install (buyer SDK)

The buyer-side packages are published on npm under the `@trust402` scope:
`@trust402/protocol`, `@trust402/roles`, `@trust402/identity`,
`@trust402/cli`, and `@trust402/tool-gate`.

```bash
npm install @trust402/protocol
```

```ts
import { wrapFetchWithProof } from "@trust402/protocol";
const fetchWithProof = wrapFetchWithProof(fetch, artifact, gate, client);
```

`artifact` is the agent's `IdentityArtifact` (create it with `@trust402/cli`:
`trust402 create` then `trust402 prove`), `gate` is `{ role, maxSpend }`, and
`client` is a Lemma client from `@lemmaoracle/sdk`. See each package's README
for details. The demo packages are not published; run the demos from this
repository with the Quick Start below.

> Note: `@trust402/sdk` on npm is a separate Trust402 package from the
> `lemmaoracle/lemma` repository (content listings/storefront). It is not this
> buyer-side SDK.

## Continuity — what this event added

This repository already contained the x402 trust layer (`@trust402/roles`,
`@trust402/identity`, `@trust402/protocol`, `@trust402/demo`) — the finalist
project at ETHGlobal Open Agents
([showcase](https://ethglobal.com/showcase/trust402-g33f4)). The work done for
ETHGlobal Agentic Markets — Continuity Track is the **Uniswap gate added on top**:
the `swap-intent` code (`packages/protocol/src/swap-intent*.ts`,
`wrap-signer-with-proof.ts`), the `swap-intent-v5` circuit
(`packages/roles/circuits/src/swap-intent.circom`, `packages/roles/src/swap-intent.ts`),
and the demo swap wiring (`packages/demo/agent/src/swap`, `scenario.ts`). These
land in the commits from "add swap intent and proof-gated signer" onward; `git log`
separates them from the pre-existing Trust402 body.

Uniswap Trading API feedback collected during the build: [FEEDBACK.md](FEEDBACK.md).

## Quick Start

### 1. Install dependencies

```bash
pnpm install
```

### 2. Run the swap demo (this event)

The filmed demo: an agent notices the detergent is running low, proposes a
restock, and — with the user's "yes" — swaps WETH → USDC on Unichain Sepolia
through the proof gate, then pays the store through x402. A second basket
($62 against the $50 limit) reaches the prover and fails: nothing is signed.

The swap path needs a Uniswap API key: copy `.envrc.example` to `.envrc` and
paste `UNISWAP_API_KEY`. See [Configuration](#configuration) for the wallet
and chain details (test ETH for gas, WETH, and USDC on Unichain Sepolia).

```bash
cd packages/demo/agent
pnpm check-quote     # optional: verify the Trading API quote first
pnpm scenario        # the full narrated demo (Enter at each phase, real [y/N] consent)
pnpm scenario --dry  # the same beats with no chain I/O
```

### 3. Run the payment demo (ETHGlobal Open Agents)

Configure the environment:

```bash
cp .env.example .env
```

Edit `.env` and fill in the **Required** section (`AGENT_PRIVATE_KEY`, `HOLDER_PUBLIC_KEY`). `LEMMA_API_KEY` and `RESOURCE_URL` are pre-filled with demo defaults.

> The agent wallet needs USDC on Base Sepolia with EIP-3009 delegation enabled.

See `.env.example` for the full list of optional variables and their defaults.

Start the resource server:

```bash
pnpm demo:resource
```

This starts the x402-paid REST API on `localhost:3001`:

- `GET /ir/:reportId` — Financial data ($0.01 USDC)
- `POST /contract` — High-value contract data ($500 USDC)
- `GET /` — Health check

In a separate terminal, run the demo agent:

```bash
pnpm demo:agent
```

The agent walks through 8 phases:

1. **Agent startup** — loads SKILL.md context
2. **Identity & budget** — generates ZK credential, displays budget table
3. **User query** — simulated financial data request
4. **AI reasoning** — decision process for accessing paid data
5. **First payment** ($0.01) — proof-gated x402 payment succeeds
6. **Attestation verification** — Lemma-verified data integrity check
7. **Budget enforcement** ($500) — proof fails, payment rejected (spend limit exceeded)
8. **Transaction summary** — on-chain proof events and cost breakdown

## Development

```bash
pnpm test           # Run all tests
pnpm type-check     # TypeScript strict check
pnpm lint           # ESLint
pnpm lint:fix       # ESLint --fix
```

Build packages individually. `@trust402/demo` and `@trust402/demo-circuit` write
to the same circuit output directory, so do not run those builds concurrently.

```bash
pnpm --filter @trust402/roles build
pnpm --filter @trust402/protocol build
pnpm --filter @trust402/demo build
pnpm --filter @trust402/protocol test
```

## Architecture

### Proof-Before-Payment Protocol

The fetch pipeline composes two middleware layers:

```
paymentFetch = wrapFetchWithPayment(proofFetch, x402Client)
                         │
              proofFetch = wrapFetchWithProof(fetch, artifact, gate, lemmaClient)
```

1. `wrapFetchWithProof` — generates a ZK role proof before each request
2. `wrapFetchWithPayment` — attaches x402 payment headers to the request

If the proof fails (e.g. spend limit exceeded), the request is rejected before payment is attempted.

### Proof-Before-Swap (Uniswap integration)

The same proof layer gates trades, not just payments. A swap runs the Uniswap
Trading API quote/swap flow, but it never signs on its own — it signs through
`wrapSignerWithProof` (`packages/protocol/src/wrap-signer-with-proof.ts`):

```
signTypedData (Permit2 approval, Permit2 payment, UniswapX order) ─┐
signTransaction                                            ─┴→ gate → nodeSigner
```

Before returning any signature, the gate:

1. resolves the **swap intent** for the request and checks it is the proven one
   (normalized keccak hash match), not expired, recipient is the agent's own
   wallet, and `usdAmount <= usdLimit`;
2. verifies the `swap-intent-v5` proof bound to that intent hash.

Anything else (mismatch, expiry, wrong recipient, over limit, failed proof, or
no intent) fails closed: no signature is produced.

The trade-specific object is the **swap intent**
(`packages/protocol/src/swap-intent.ts`): `chainId`, `sellToken`, `buyToken`,
`amountInMax`, `minAmountOut`, `recipient`, `validUntil`, `deadline`,
`usdAmount`, `usdLimit` (USD cents). The proof is bound to the intent hash, not
to the outer signature digest — Permit2 and UniswapX have different typed-data
shapes, so binding to the intent hash is the one gate that works for both.

### Circuits

| Circuit ID | Package | Purpose |
|---|---|---|
| `agent-identity-v1` | `@trust402/identity` | Proves credential validity (not expired, not revoked) |
| `role-spend-limit-v1` | `@trust402/roles` | Proves agent role + spend limit satisfy payment gate |
| `swap-intent-v5` | `@trust402/roles` | Proves role + USD ceiling + expiry, bound to a public swap intent hash (recipient checked against the intent) |

All use Groth16 with BN254. Poseidon hash inside the circuit; SHA-256 with top-nibble masking outside.

`swap-intent-v5` (`packages/roles/circuits/src/swap-intent.circom`) takes the
swap intent hash as a **public input** and binds it to a private
`attemptedSpend` (the quote-time USD amount) via
`Poseidon4(intentHash, attemptedSpend, intentSalt, nowSec) === intentBinding`.
Because `intentHash` is public and passed through unchanged, a verifier can
reject a proof presented with a different intent hash than the one it proved —
a proof for one trade cannot be reused for another. v5 also constrains
`validUntil`/`deadline >= nowSec`. The recipient is not a separate signal: it
is committed to by `intentHash`, and the verifier checks
`intent.recipient === agentAddress` against the intent preimage. This keeps
the circuit at 10 public signals, the maximum `LemmaProofSettlement` supports
on-chain. Build it from `packages/roles/circuits` with
`pnpm build:swap-intent` after `pnpm build` (the role-spend-limit build
creates the shared ptau).

The current v5 metadata is registered on Lemma with IPFS artifacts and the
Unichain Sepolia verifier `0xC1a0618766238B4f4A3adB58cEBe71bFB4533430`
(deployment tx `0x22257e6650df470c90e2bac3dbb46233561e72b447d673d4232ccf9a84fbdef3`).
The demo verifies the proof's public binding locally, and the signer gate
remains the enforcement boundary.

The gate also supports, when the caller supplies them: a quote-side USD
re-check (`confirmUsd`), a one-time-use guard plus a cumulative ledger
(`replayGuard`, `cumulativeGuard`, `createInMemoryLedger`), and a registered
credential pin (`registeredCommitment`). The intent hash is salted so the
low-entropy trade fields cannot be brute-forced.

### Pre-tool hooks (Claude Code / OpenCode)

The same gate can run before a harness executes a swap tool call. The hook is
the **proof checkpoint**; the **signature gate is the enforcement boundary**,
and the wallet key stays inside the gated tool — never in the hook.

- `evaluateSwapToolCall({ tool, args })` in `@trust402/protocol` builds the
  intent from the tool args, fixes USD from the quote, attempts the proof,
  verifies it, and records the exact intent + proof in an approval ledger.
  It does not pre-deny based on USD, expiry, recipient, or cumulative budget:
  an over-limit trade reaches the prover and fails on the circuit constraint.
- When the proof succeeds, the demo starts `proofs.submit` with
  `circuitId: swap-intent-v5` and the Unichain Sepolia chain ID (`1301`).
  Submission does not block the swap: the intent is already verified locally.
  After the swap, the demo polls the settlement contract for `ProofSettled`
  and prints the `vrf` ID plus the explorer link for the settlement tx before
  moving to the next phase.
- `@trust402/tool-gate` adapts the core to Claude Code `PreToolUse` and OpenCode
  `tool.execute.before`, and provides a file-backed approval ledger for the
  cross-process case.
- The tool's signer gate adds `approvedIntentGuard(approvals)` alongside the
  existing cumulative guard. It finds the newest approval by a coarse,
  quote-independent `tradeId`, resolves the exact approved intent (same salt),
  and re-verifies the stored proof. Stateful constraints and recipient/expiry
  remain enforced inside the signer boundary; `confirmUsd` re-checks the quote.
- Keep the hook config and approval ledger outside the agent-writable project;
  they are trusted policy inputs. The file ledger uses `0700` directories and
  `0600` files, but a hard boundary against a same-user agent requires a
  separate user or process.

Installation, the `settings.json` hook example, the OpenCode plugin, and the
signer-gate seam are in
[`packages/tool-gate/README.md`](packages/tool-gate/README.md).

### What this proof layer does and does not claim

`docs/weak-points.md` lists, code by code, what is wired today and what is
explicitly out of scope. In short:

- **Proof generation is local.** The SDK fetches circuit metadata from Lemma
  and wasm/zkey artifacts from IPFS, then runs Groth16 with snarkjs in-process.
  Non-public witness inputs are not sent to a prover service.
- **The gate sits in front of the signer.** Enforcement strength depends on how
  far the signer is separated (TEE / remote signer / HSM is future work).
- **Credential validity in the swap path** is carried by `agent-identity-v1`
  separately; the demo's `verifySwapGate` checks the credential's expiry and
  revocation alongside the swap proof's binding, but does **not** re-run
  Groth16 locally (that is the verifier contract / `@lemmaoracle/verify`).
- **The gate's USD ceiling is a public input.** The credential's own limit is
  private.
- **Proofs for the same agent share one credential commitment**, so they are
  linkable from attestations.
- **The `swap-intent-v5` trusted setup is a single-contributor demo setup**, not
  a production ceremony. `@lemmaoracle/cauldron` can run the setup in a TEE;
  that migration is future work and has not been executed here.

### Demo: proof-gated swap (`packages/demo/agent/src/swap`)

The demo agent drives the Uniswap Trading API and never signs on its own:

| File | Role |
|---|---|
| `swap/trading-api.ts` | `/check_approval`, `/quote`, `/swap`, headers (`x-agent-info`, router 2.0) |
| `swap/intent.ts` | quote → swap intent (USD from the quoted output, min out from slippage) |
| `swap/pre-tool.ts` | production pre-tool gate: quote → intent → local proof → approval |
| `swap/verify.ts` | `proveSwap`, `verifySwapGate`, `confirmUsdFromQuote`, `fileLedger`, registry |
| `swap/runner.ts` | approved intent → signer gate → `/swap` → send |
| `swap/dry-run.ts` | offline run of the gate pipeline (no network, no key) |
| `scenario.ts` | scenario v2.1 copy: $8 detergent (signed) vs $62 multipack (unprovable) |

The scenario runs the same seam as the production hook: the pre-tool gate
records the exact intent and proof, then `runGatedSwap` looks up that approval
and composes `approvedIntentGuard` with the cumulative ledger. A Permit2
approval or the swap tx is refused before signing unless the stored proof,
recipient, USD re-check, replay guard, and budget all hold. The offline dry run
exercises the gate path without a key:

```bash
cd packages/demo/agent
npx tsx -e 'import("./src/swap/dry-run.js").then(m=>m.dryRunIntake({note:"detergent",quoteOutputUsdc:"8000000"}).then(r=>console.log(r.stage, r.reason??"", r.intent.usdAmount)))'
```

### Lemma SDK

The packages pin `@lemmaoracle/sdk@^0.1.5` (with `@lemmaoracle/spec@^0.1.1`).
Earlier `0.0.23` only fetched circuit artifacts from `ipfs.io`, so a
freshly-registered circuit could not prove until IPFS propagated. `0.1.3` reads
them from Lemma's artifacts CDN first, which serves the same files. `0.1.5`
upgrades `snarkjs` to `0.8.1` (`bfj` 9), removing the vulnerable
`bfj@7 → jsonpath → underscore@1.13.6` chain flagged by `npm audit`.

### Configuration

Secrets go in `.env` or `.envrc` (both git-ignored). `.envrc` may use direnv's
`export KEY=value` form — the demo loader strips `export`, so it works with or
without direnv. The demo needs `UNISWAP_API_KEY` for the swap path; copy
`.envrc.example` to `.envrc` and paste the key. Optional
`SWAP_LEDGER_PATH` / `SWAP_REGISTRY_PATH` persist the one-time-use ledger and
the commitment registry across runs.

The Swap demo runs on **Unichain Sepolia (1301)** — the Trading API routes
WETH→USDC there (Base Sepolia returns no route). The agent wallet needs a little
test ETH for gas, plus WETH and USDC (`0x31d0220469e10c4E71834a79b1f276d740d3768F`;
the other USDC listed for that chain has no liquidity). Optional
`UNICHAIN_SEPOLIA_RPC_URL` (default `https://sepolia.unichain.org`).

Verify the quote before the demo:

```bash
cd packages/demo/agent
pnpm check-quote          # 0.0025 WETH -> USDC on Unichain Sepolia
pnpm run-swap 0.00027     # real proof-gated swap (~$8 USDC)
```

`pnpm scenario` runs the full narrated demo (phase banners, contract box, quote card,
proof gate, and the unprovable basket). `pnpm scenario --dry` runs the same beats at
rehearsal speed with no chain I/O. It still waits for Enter at each phase boundary
and at the final summary so you can rehearse the delivery; the y/N consent is
answered automatically. In the live take, Phase 7 actually attempts the local
Groth16 proof; the over-limit witness cannot satisfy the circuit, so proof
generation fails before any signature. Tune pacing via
`packages/demo/agent/src/pacing.ts` (`DEMO_PACE` scales all waits).

`run-swap` runs a single swap live: `/check_approval` → `/quote` → intent →
local `swap-intent-v5` proof → approval ledger → signer gate → sign → `/swap` →
send. A trade over the mandate reaches the local prover and fails the circuit
constraint (`PROOF_FAILED`), so no approval is recorded and the signer refuses.

### Why ZK here

RBAC decides what is allowed; a harness decides what is attempted; a signature
shows who acted. A ZK proof shows, to anyone, that the attempt stayed inside the
delegated range — without revealing the credential's private limits — and can
leave an on-chain attestation where a verifier is configured. In
this project the proof is bound to the swap intent (chain, pair, upper-bound
amount, min out, recipient, expiry, USD amount/limit), so one gate covers
Permit2 approvals, the swap tx, and the follow-on x402 payment.

See `FEEDBACK.md` for Uniswap Trading API feedback collected during the build.

## License

Apache-2.0

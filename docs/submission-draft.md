# Trust402 — Proof-Before-Swap

## One line
An x402 trust layer for AI agents, extended so an agent can trade on Uniswap but
can only sign a swap that a ZK proof says is inside its delegated budget.

## What it does
Trust402 gives an AI agent a ZK identity, a role, and a USD budget, and gates
every payment on a proof. This submission applies that same proof layer to
trading: the agent drives the Uniswap Trading API, but it never signs directly.
Every signature — a Permit2 approval, the swap transaction, or the follow-on
x402 payment — goes through a signer that refuses to sign unless:

1. a `swap-intent-v2` proof is bound to **this exact swap intent**, whose hash
   is a public input (chain, sell/buy token, upper-bound amount, min out,
   recipient, expiry, USD amount and ceiling);
2. the USD value re-computed from the live quote matches the proven amount;
3. the intent has not been signed before and the running budget holds;
4. the credential's commitment is one the gate registered, and the credential is
   not expired or revoked.

The demo shows an agent buying laundry detergent: it converts WETH treasury to
USDC and pays a store, then refuses a $62 multipack because it exceeds a $50
monthly ceiling — even after the user says "yes".

## Tech stack
- Circom 2.1 + Groth16 / BN254 (Lemma SDK for proving and on-chain attestation)
- TypeScript monorepo (pnpm): `@trust402/roles`, `@trust402/identity`,
  `@trust402/protocol`, `@trust402/tool-gate`, `@trust402/demo`
- Uniswap Trading API (Unichain Sepolia, CLASSIC routes V2/V3/V4)
- x402 (EIP-3009 USDC) for the store payment, with a guarded pay-fetch
- viem for signing and RPC

## Why ZK (short)
RBAC decides what is allowed, a harness decides what is attempted, a signature
shows who acted. A ZK proof shows to anyone that the attempt stayed inside the
delegated range, without revealing the private credential limits, and leaves an
on-chain attestation that the proof was verified before the transaction. The
proof is bound to the swap intent, so one gate covers every signature in the
flow.

## Pre-tool hooks (Claude Code and OpenCode)

The same gate also runs **before** a swap tool executes. A Claude Code
`PreToolUse` hook and an OpenCode `tool.execute.before` plugin both call
`evaluateSwapToolCall({ tool, args })` in `@trust402/protocol`:

```
tool args → stated trade → Uniswap quote (USD fixed) → swap intent
  → swap-intent-v2 proof → verification → approval ledger (intent + proof)
```

The hook does not make a separate USD, expiry, recipient, or budget decision.
Its allow/deny comes from proof generation and verification; an over-limit
trade reaches the local prover and fails the circuit constraint. On refusal the
tool never runs: Claude Code receives `permissionDecision: "deny"` (or exit 2),
and OpenCode rejects the call. On approval the hook records the exact intent,
proof, and nonce; the tool's signer gate finds that approval, re-verifies the
stored proof, and enforces recipient, expiry, replay, cumulative budget, and
quote-time USD before signing. The wallet key stays inside the gated tool,
never in the hook. Both layers use **Unichain Sepolia** (chain ID 1301).

## Continuity
The x402 trust layer existed before the event. The new work is the Uniswap gate:
the swap intent and hash, the proof-gated signer, the `swap-intent-v2` circuit,
and the demo swap wiring — all in commits after "add swap intent and
proof-gated signer". `git log` separates them from the pre-existing body.

## Honest limits
- Proofs are generated locally with snarkjs after fetching circuit metadata from
  Lemma and artifacts from IPFS; the trusted setup remains demo-grade.
- The gate sits in front of the signer; separating the key (TEE/HSM) is future work.
- The demo verifier re-checks proof binding and credential lifecycle locally; it
  does not re-run Groth16 (the verifier contract / `@lemmaoracle/verify` does).
- The `swap-intent-v2` trusted setup is a single-contributor demo setup.
- Credential commitments are linkable across an agent's proofs.

Full list: `docs/weak-points.md`.

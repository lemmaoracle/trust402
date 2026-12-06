> Development decisions and strategy for Trust402 are managed in CLUBS, our coordination system. The OpenSpec documents in this repository are snapshots synced from those decisions.

## Why

The previous OpenSpec snapshot dates from 2026-05-04. This change publishes
the current snapshot. Since that snapshot, the repository gained the
Proof-Before-Swap path (swap intent, signer gate, pre-tool hooks), moved swap
proofs to `swap-intent-v5` with 10 public signals and an on-chain verifier, and
reshaped the filmed demo, none of which the 2026-05-04 snapshot covers. The
snapshot also publishes the specs under the names and shapes the
implementation uses: the spend-limit circuit is registered and proven as
`role-spend-limit-v1` (the `role-spend-limit-v2` name belonged to an earlier
proposal), the identity artifact carries its current shape, and every spec has
the `## Purpose` section required by OpenSpec 1.3.1.

With this change, OpenSpec serves as the current map of the system, published
from the decisions managed in CLUBS.

## What Changes

- Add `swap-intent-v5`: the 10-public-signal circuit, its witness and binding,
  proof generation and submission, local public-input verification, and the
  Unichain Sepolia verifier/registration.
- Add `swap-signer-gate`: the swap-intent model and canonical hashes, the
  proof-gated signer wrapper, the approved-intent guard (including
  `maxSignatures: 2`), the cumulative budget ledger, and the demo runner seam.
- Add `tool-gate-hooks`: the shared pre-tool swap gate, the proof-only approval
  model, the approval ledger, the Claude Code `PreToolUse` and OpenCode
  `tool.execute.before` adapters, config loading, and the signer-gate boundary.
- Add `swap-demo`: the filmed scenario's phase order, the Phase 5 signing card
  before proof, Enter at milestones, the real `[y/N]` consent in Phases 4 and 7,
  the Phase 6 Lemma verification block, and live/dry parity.
- Add `guarded-x402-payment`: the `payFetch` guardrails that sit below the proof
  gate and refuse to sign an x402 challenge that fails origin, path, amount,
  asset, network, payTo, or EIP-712 checks.
- Publish the spend-limit capability under its implemented name,
  `role-spend-limit-v1`, superseding the `role-spend-limit-v2` proposal name,
  and rewrite it to the implemented circuit, public inputs, preset, and
  registration script.
- Update the existing specs to the current implementation: `demo-agent`,
  `demo-tui-pacing`, `highlighted-console-states`, `identity-artifact`,
  `proof-gated-payment`, `ens-resolution`, `keeperhub-alert`, and
  `artifact-auto-gen`.
- Normalize every main spec to the OpenSpec 1.3.1 shape (`## Purpose` plus
  `## Requirements`), remove the duplicated requirements in `demo-resource`,
  and make `openspec validate --specs` pass.
- Add a short note to the README and the top of this change stating that
  development decisions and strategy live in CLUBS and that OpenSpec is a
  snapshot.

## Capabilities

### New Capabilities

- `swap-intent-v5`: The Groth16 circuit that binds a role + USD ceiling proof to
  one exact swap intent within the 10-public-signal on-chain limit.
- `swap-signer-gate`: The signer wrapper that refuses any signature without a
  verified, unexpired, recipient-correct, in-budget, unregistered-free proof
  for the exact approved intent.
- `tool-gate-hooks`: Harness-facing pre-tool evaluation (Claude Code and
  OpenCode) and the approval ledger that carries an approved intent to the
  signer gate.
- `swap-demo`: The narrated Proof-Before-Swap demo and its live/dry execution
  paths.
- `guarded-x402-payment`: The EIP-3009 payment path that only signs an x402
  challenge after all payment guardrails pass.

### Modified Capabilities

- `role-spend-limit-v1`: Supersedes the `role-spend-limit-v2` proposal name
  and describes the implemented circuit, witness, preset, and registration
  script.
- `demo-agent`: Query copy, reasoning pacing, artifact auto-generation prompt,
  and environment variables now match `main`.
- `demo-tui-pacing`: Enter-only pauses, the `[y/N]` consent prompt, and the
  spinner completion callback.
- `highlighted-console-states`: Alternate-screen rendering and truncation values
  now match `printStateChange`.
- `identity-artifact`: The artifact now carries `docHash` and `credential`, and
  role proof options include `attemptedSpend`.
- `proof-gated-payment`: The fetch wrapper accepts the proof/payment config and
  composes the guarded payment path.
- `ens-resolution`: ENS resolves through `ETHEREUM_RPC_URL` (mainnet), not the
  Base Sepolia RPC, and covers both agent and issuer.
- `keeperhub-alert`: The current positional API and optional bearer key.
- `artifact-auto-gen`: The current credential defaults and `.env`/`.envrc`
  loading.

## Impact

- **Code**: none. This change publishes documentation and specs only; it
  changes no runtime behavior.
- **Specs**: five new capabilities, one rename, and nine modified capabilities.
  All specs are normalized to the OpenSpec 1.3.1 shape.
- **README**: adds the CLUBS snapshot note near the top.
- **SDK**: the specs continue to state that all cryptographic operations
  (proving, submission, document encryption) delegate to `@lemmaoracle/sdk`;
  no SDK behavior changes here.
- **Validation**: `openspec validate --specs` passes after the change.

## Non-goals

- Changing any production or demo code, circuit, verifier, or configuration.
- Re-running a trusted setup or redeploying the verifier.
- Designing new proof semantics beyond what `main` already implements.
- Documenting the internal, non-shipped research branches.
- Replacing CLUBS as the system of record for decisions and strategy.

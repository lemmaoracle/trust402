## Context

`main` contains two proof paths that share one Lemma client and one credential
artifact:

- **Proof-Before-Payment** (`wrapFetchWithProof` + `role-spend-limit-v1`) for the
  x402 demo on Base Sepolia.
- **Proof-Before-Swap** (`swap-intent-v5` + `wrapSignerWithProof` +
  `@trust402/tool-gate`) for the Unichain Sepolia demo.

The latest published OpenSpec snapshot covers the May 2026 payment demo. This
change publishes a new snapshot: it describes the current code, not a proposal
to change it.
The spec split follows the trust boundaries the code already draws, so a reader
can tell which component makes which decision.

## Goals / Non-Goals

**Goals:**

- Put the swap circuit, signer gate, pre-tool hooks, and filmed demo into
  `openspec/specs/` with testable requirements.
- Publish the current capability names and claims, replacing the proposal-era
  ones (`role-spend-limit-v2`, the old `IdentityArtifact` shape, any-key
  pauses, 120-character truncation, Base Sepolia ENS).
- Make every main spec pass `openspec validate` under the repository's
  OpenSpec 1.3.1 CLI.
- Record in the README and the change header that CLUBS is the system of record
  and OpenSpec is a snapshot.

**Non-Goals:**

- Editing TypeScript, Circom, Solidity, scripts, or environment defaults.
- Re-running the trusted setup or changing the deployed verifier.
- Turning the specs into a tutorial for the internal research branches.
- Adding requirements for behavior that does not exist on `main`.

## Decisions

### D1: Split the swap path into four capabilities, not one

**Decision**: Use `swap-intent-v5` (circuit and proof), `swap-signer-gate`
(signature enforcement), `tool-gate-hooks` (harness adapters and approvals), and
`swap-demo` (presentation) instead of a single `swap` capability.

**Rationale**: These are the actual trust boundaries. The circuit proves a
statement; the signer gate decides whether a signature may leave the process;
the hook only decides whether a tool call may start; the demo only presents the
result. Collapsing them would hide the fact that the hook is a checkpoint, not
the enforcement boundary.

**Alternative**: One large `proof-before-swap` spec — rejected because a reader
could not tell which layer owns replay protection, USD confirmation, or the
wallet key.

### D2: The circuit stays at 10 public signals

**Decision**: Document 10 public signals and no separate `recipient` signal.

**Rationale**: `LemmaProofSettlement` supports at most 10 public signals. The
buy-token recipient is committed to by `intentHash`; the verifier checks
`intent.recipient === agentAddress` against the intent preimage. Adding a
recipient signal would make the proof impossible to settle on-chain.

**Alternative**: Keep recipient as an 11th public input — rejected because v4
could never settle, which is exactly the failure the v5 change fixed.

### D3: Pre-tool approvals are proof-only

**Decision**: The hook's allow/deny comes from proof generation and
verification, not from a separate USD, expiry, recipient, or cumulative-budget
pre-check.

**Rationale**: A policy check in the hook duplicates the signer gate and can
disagree with it. An over-limit trade reaches the prover and fails on the
circuit assertion (`PROOF_FAILED`); replay, recipient, expiry, USD re-check, and
the cumulative ledger stay in the signer gate. The approval records the exact
intent, proof, and nonce for the signer to re-verify.

**Alternative**: Deny over-limit calls in the hook — rejected because it would
make the hook the policy owner and weaken the claim that the proof and signer
gate enforce the mandate.

### D4: The approval seam uses a coarse `tradeId`

**Decision**: The hook records `intentHash`, `intentId`, and a coarse `tradeId`;
the signer looks up the newest approval by `tradeId`, then proves and verifies
the exact approved intent.

**Rationale**: The hook and the signing tool run in different processes and may
re-quote with a new salt. The salted hash changes across re-quotes; the coarse
key (chain, pair, amountInMax, recipient) does not. `tradeId` is only a lookup
key; the exact salted hash and the stored proof are still checked before
signing.

**Alternative**: Look up by `intentId` or `intentHash` — rejected because a
fresh quote changes the salt or output and would miss the approval.

### D5: `maxSignatures: 2` for the swap tool

**Decision**: `approvedIntentGuard(approvals, { maxSignatures: 2 })` in the demo
runner, composed with `cumulativeGuard`.

**Rationale**: One approval covers exactly two signatures in the Uniswap flow:
the Permit2 approval and the swap transaction. A third signature is refused;
`consume: true` remains available for single-signature tools.

**Alternative**: Consume on first use — rejected because the Permit2 approval
would consume the approval before the swap transaction.

### D6: Document the demo in presentation order, including the card placement

**Decision**: The `swap-demo` spec records Phase 5's signing card as appearing
after the quote/intent is fixed and before proof generation, Enter at each
milestone, a real `[y/N]` consent in Phases 4 and 7, and the Phase 6 second half
waiting on the Lemma settlement transaction.

**Rationale**: These are the recorded, judge-facing beats. The card must be on
screen before the proof spinner so the audience sees what is being proven; the
consent must be real so the refusal in Phase 7 is earned; the settlement block
must show the verification ID before waiting and the transaction link after.

**Alternative**: Describe only the function calls — rejected because it would
lose the timing that the demo depends on.

### D7: Normalize all specs to the OpenSpec 1.3.1 shape

**Decision**: Add `## Purpose` to every main spec, normalize old
`## ADDED Requirements` headings to `## Requirements`, and remove the duplicated
requirements in `demo-resource`.

**Rationale**: Without a Purpose section, OpenSpec 1.3.1 reports every spec as
invalid and `openspec list --specs` shows zero requirements. The duplication in
`demo-resource` made two requirements invisible to the parser. Normalizing is
mechanical and lets `openspec validate --specs` become a useful CI check.

**Alternative**: Leave the old shape and rely on the archived changes — rejected
because the repository's own validation command then cannot be used.

### D8: CLUBS note in the README and at the top of the change

**Decision**: Put the supplied English note at the top of this change and in a
short README section before the package table.

**Rationale**: Judges read the README first; the change header keeps the same
provenance visible in the spec history. The note is used verbatim so the two
places stay identical.

**Alternative**: Put the note only in the README — rejected because the OpenSpec
archive is the artifact a spec-driven-development reviewer opens next.

## Risks / Trade-offs

- **[Specs describe behavior that may change again]** → The specs point at the
  code paths and circuit IDs that exist on `main`; the next change can update
  them the same way. The CLUBS note explains where decisions originate.
- **[The local verifier is not a Groth16 verifier]** → The spec says so
  explicitly: `verifySwapProofPublic` checks binding and lifecycle, while the
  on-chain verifier/attestation is the genuineness boundary.
- **[The hook is not a hard boundary]** → The spec states that config and ledger
  must live outside the agent-writable project and that a same-user agent can
  still tamper; a separate user/process is required for a hard boundary.
- **[Validation strictness could break future changes]** → Normalizing all specs
  now means future changes must include `## Purpose` and valid scenario headers;
  that is the intended OpenSpec workflow.

# Trust402 — Weak points and the honest lines

A code-level check of how far today's implementation (`main`, including the
merged `feat/proof-gated-swap-signer` work) actually matches what the
"why ZK proofs" argument (why-zk-proofs) claims. Organized into three
buckets: **wired**, **draw the line in the submission text**, and
**future work**.

How to read: **Wired** can be shown in code. **Draw the line in the
submission text** means weakening the claim and writing it honestly.
**Future work** is stated explicitly as out of scope this time.

---

## A. Privacy and selective disclosure

### A1. Proof generation is local; only circuit metadata and artifacts are fetched
- **Wired (corrected)**: `prover.prove(client, { circuitId, witness })` in
  `@lemmaoracle/sdk` runs snarkjs in the caller's own process. The `client`
  is used to fetch the circuit metadata, and the wasm/zkey are downloaded.
  The witness is not sent to the service.
- An earlier version of this note said the witness goes through the Lemma API.
  That was wrong. What remains is the runtime dependence described in C3.

### A2. `credentialCommitmentPublic` is fixed, so proofs are linkable
- All proofs of the same agent carry the same commitment. Lining up
  attestations makes them traceable.
- **Draw the line / future work**: "Identity details are not revealed.
  Linkability of the same identity is, however, possible. Per-proof
  commitment transformation / rotation is future work."

### A3. Without a salt in `intentHash`, trades can be matched by brute force
- **Wired (updated in the swap-gate PRs)**: added `salt` to `SwapIntent` and
  mixed it into the hash (`randomIntentSalt` auto-generates 32 bytes).
  Enumerating the low-entropy fields no longer works. The gate's one-time-use
  check (B3) uses `hashSwapIntentFields`, which excludes the salt, so the
  same trade keeps the same id even if the salt changes on a reconnect.

### A4. The effective limit (the gate's `maxSpend`) is a public input
- The credential's `spendLimit` is private, but the gate's `maxSpend` is a
  public input.
- **Fix the Q&A wording**: "The credential's limit is not revealed. The
  gate's limit is a public input."

---

## B. Enforcement strength

### B1. Gate, key, and witness live in the same process
- **Draw the line**: "The gate is designed to sit in front of the signer.
  Enforcement strength depends on how far the signer is separated;
  separation into a TEE, a remote signer, or an HSM is not implemented."

### B2. The credential lifecycle is outside the swap circuit
- `swap-intent-v5` proves the intent's validUntil / deadline. The recipient
  is checked by the signer gate as part of the intentHash preimage. The
  credential's own revocation and expiry are not circuit inputs.
- **Wired**: the signer gate's `verify` also checks the `agent-identity-v1`
  lifecycle (not revoked, within expiry) alongside. Identity validity is
  carried by a separate proof from the swap proof.

### B3. Cumulative limit and nonce one-time use
- **Wired**: the signer wrapper's `replayGuard` composes
  `approvedIntentGuard` (consumes the pre-tool exact intent + proof) and
  `cumulativeGuard` (daily cumulative). A signature with no approval, an
  exhausted approval, or a USD mismatch fails closed. The cumulative amount
  is judged by the persistent ledger. `wrapSignerWithProofWithLedger`
  remains as a backward-compatible helper but is not used on the pre-tool
  path.

### B4. USD conversion is outside the circuit; `attemptedSpend` is self-declared
- **Wired (updated in the swap-gate PRs)**: added `confirmUsd`. After verify
  and before signing, the gate re-computes the USD amount from the quote and
  checks it against the intent's `usdAmount`; a mismatch is `USD_MISMATCH`.
  What the circuit guarantees is only that the declared amount is at or
  under the limit.
- **Q&A wording**: "The circuit judges that the declared amount satisfies
  the limit; the correctness of the conversion is guaranteed by the gate's
  re-check."

### B5. The hook layer is a proof checkpoint; the enforcement base is the signer gate
- `PreToolUse` (Claude Code) and `tool.execute.before` (OpenCode) read the
  trade from the tool args before execution, fix the USD amount from the
  quote, prove / verify `swap-intent-v5`, and record the intent, proof, and
  nonce in the approval ledger. On denial, the tool is not executed.
- The hook does not pre-judge USD, expiry, recipient, or cumulative budget.
  It decides allow / deny by whether a proof can be formed; over-limit
  attempts fail as `PROOF_FAILED` on the circuit assertion. The stateful
  cumulative budget, replay, recipient, and expiry are enforced by the
  signer gate.
- The hook is not a cryptographic enforcement point. It does not work in
  setups where the harness never calls the hook, where the tool name falls
  outside the matcher, or where the agent can change the hook configuration.
  The enforcement base sits in the signer gate inside the key
  (`wrapSignerWithProof`'s proof, recipient, and `confirmUsd`).
- The key lives only inside the gated tool, never in the hook. The hook
  configuration and the approval ledger are trusted policy inputs, so they
  are not placed inside the agent-writable project (e.g.
  `~/.config/trust402` and `~/.local/state/trust402`).
- The file ledger uses `0700` directories and `0600` files, but that is no
  boundary against an agent that can freely touch the filesystem as the same
  user. Separation by user / process is required. The ledger's
  read-modify-write also has no inter-process lock, so for concurrent
  execution, use one gate per agent or replace it with a DB.
- The hook sees only the tool arguments before execution. Re-fetching the
  quote and the final USD confirmation are the signer gate's `confirmUsd`.

---

## C. Issuance and trust

### C1. Credential issuance authenticity is outside the circuit
- **Wired (updated in the swap-gate PRs)**: when `registeredCommitment` (or
  `registeredCommitments`) is supplied, the gate checks the commitment bound
  to the intent against the pinned value; a mismatch fails closed.
  Self-issued credentials do not pass.
- **Remaining line**: the source of the pinned values (the registry) is
  supplied by the demo. Verification of the upstream issuer's signature is
  stated as out of scope.

### C2. The `swap-intent-v5` trusted setup and verifier
- **Draw the line**: "A demo setup ceremony (single contributor). Production
  would use a multi-party ceremony and a different vkey."
- **Future**: `@lemmaoracle/cauldron` can run the setup inside a TEE. Not
  done this time; the current vkey remains the demo one.
- **Current state**: v5 is registered on Lemma with IPFS artifacts. The
  Unichain Sepolia verifier is deployed at
  `0xC1a0618766238B4f4A3adB58cEBe71bFB4533430`. The demo also checks the
  proof's public binding locally.

### C3. Runtime dependence on Lemma / IPFS
- **Draw the line / future work**: circuit metadata comes from the Lemma API
  and the wasm/zkey from IPFS; the Groth16 computation itself runs locally
  with snarkjs. The first run needs the network to fetch the artifacts.
- Attestation submission and local verification with `@lemmaoracle/verify`
  are not wired into the standard flow.

---

## Summary: priorities

Wired (implemented and tested in the swap-gate PRs):
- B3 one-time use (`replayGuard`) and cumulative limit (ledger)
- B4 USD re-computation from the quote (`confirmUsd`)
- C1 pinning of registered commitments (`registeredCommitment`)
- A3 salt in the intent hash
- The hook layer (Claude Code `PreToolUse` / OpenCode `tool.execute.before`)
  and the file-backed approval ledger

To wire on the demo side (outside those PRs' scope; the next step):
- B2 use the identity proof's validity alongside the demo's verify
- B3 ledger persistence (injecting `ledgerStore`)
- C1 supplying the registry

Draw the line in the submission text and README:
- C3 the first run fetches circuit metadata and wasm/zkey over the network
  (proving itself is local, see A1)
- B1 gate and key in the same process (separation is future work)
- B5 the hook layer is a checkpoint; the enforcement base is the signer
  gate, and the hook config and approval ledger live where the agent cannot
  write
- A2 linkability, A4 the public range of the limit, C2 the demo ceremony

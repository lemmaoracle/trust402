## Purpose

Defines the swap-intent-v5 circuit and proof pipeline that bind a role and USD ceiling to one exact swap intent within the 10-public-signal on-chain limit.

## Requirements

### Requirement: Swap-intent-v5 circuit

The system SHALL provide a Groth16 circuit `swap-intent-v5` that proves an
agent holds a required role, that both its credential spend limit and the
attempted trade are within the gate's USD ceiling, and that the proof is bound
to one exact swap intent. The circuit SHALL use Poseidon for inside-circuit
commitments and SHALL take exactly 10 public inputs, the maximum
`LemmaProofSettlement` supports on-chain.

The private inputs SHALL be `credentialCommitment`, `roleHash`, `spendLimit`,
`salt`, `intentSalt`, and `attemptedSpend`.

The public inputs SHALL be, in circuit order: `requiredRoleHash`, `maxSpend`,
`nowSec`, `roleGateCommitment`, `credentialCommitmentPublic`, `intentHash`,
`intentBinding`, `agentAddress`, `validUntil`, and `deadline`.

The circuit SHALL enforce:

1. `roleHash === requiredRoleHash`
2. `spendLimit <= maxSpend`
3. `Poseidon4(credentialCommitment, roleHash, spendLimit, salt) === roleGateCommitment`
4. `credentialCommitment === credentialCommitmentPublic`
5. `Poseidon4(intentHash, attemptedSpend, intentSalt, nowSec) === intentBinding`
6. `attemptedSpend <= maxSpend`
7. `validUntil >= nowSec`
8. `deadline >= nowSec`

The buy-token recipient SHALL NOT be a separate public signal. It is committed
to by `intentHash`, and the verifier SHALL check
`intent.recipient === agentAddress` against the intent preimage.

#### Scenario: Valid proof within role, ceiling, and intent binding

- **WHEN** an agent with role `purchaser`, spend limit 5000, and a swap intent of
  810 USD cents is built against a gate requiring `purchaser` with a 5000-cent
  ceiling, and the witness binds the exact intent hash
- **THEN** proof generation succeeds and the public inputs contain the same
  `intentHash`, `agentAddress`, `validUntil`, and `deadline` that the intent
  carries

#### Scenario: Wrong role

- **WHEN** the credential's role hash does not equal the gate's
  `requiredRoleHash`
- **THEN** proof generation fails because constraint 1 is violated

#### Scenario: Credential spend limit exceeds the gate ceiling

- **WHEN** the credential's `spendLimit` is greater than the gate's `maxSpend`
- **THEN** proof generation fails because constraint 2 is violated

#### Scenario: Attempted spend exceeds the gate ceiling

- **WHEN** `attemptedSpend` is greater than `maxSpend` even though the
  credential's own limit is within the ceiling
- **THEN** proof generation fails because constraint 6 is violated

#### Scenario: Proof presented with a different intent hash

- **WHEN** a proof generated for intent hash A is presented with intent hash B
- **THEN** the verifier rejects it because the public `intentHash` and
  `intentBinding` no longer match the intent preimage

#### Scenario: Expired intent

- **WHEN** `validUntil` or `deadline` is earlier than `nowSec`
- **THEN** proof generation fails because constraints 7 or 8 are violated

#### Scenario: Recipient is not the agent wallet

- **WHEN** the intent's `recipient` is not the `agentAddress` the proof was
  generated for
- **THEN** the verifier rejects the proof before any signature

### Requirement: Swap-intent witness builder

The system SHALL provide `swapIntentWitness(gate, connection, intent,
agentAddress, nowSec)` in `@trust402/roles`, where `connection` supplies
`root`, `salt`, and `spendLimit` from the identity artifact's commit output.

The builder SHALL:

- derive `roleHash` with the same SHA-256 top-nibble masked field hash used by
  `role-spend-limit-v1`;
- compute `roleGateCommitment = Poseidon4(root, roleHash, spendLimit, salt)`;
- reduce the keccak intent hash into the BN254 scalar field with `intentField`;
- compute `intentBinding = Poseidon4(intentHash, attemptedSpend, intentSalt,
  nowSec)`;
- set `credentialCommitmentPublic` equal to `credentialCommitment`;
- express every numeric field as a decimal string.

The binding SHALL be exported as `swapIntentBinding(input)` so a verifier can
recompute it without rebuilding the whole witness.

#### Scenario: Deterministic witness for the same inputs and timestamp

- **WHEN** `swapIntentWitness` is called twice with the same gate, connection,
  intent, agent address, and `nowSec`
- **THEN** both witnesses are identical

#### Scenario: Intent binding matches the circuit

- **WHEN** `swapIntentBinding({ intentHash, attemptedSpendUsd, intentSalt,
  nowSec })` is evaluated
- **THEN** it equals the witness's `intentBinding` for the same values

#### Scenario: Intent hash is reduced into the BN254 field

- **WHEN** a 32-byte keccak intent hash greater than the BN254 prime is passed
  to `intentField`
- **THEN** the result is the hash modulo the BN254 prime, as a decimal string

### Requirement: Swap-intent proof generation and submission

The system SHALL provide `proveSwapIntent(client, witness)` in `@trust402/roles`,
which delegates Groth16 proving to the Lemma SDK `prover.prove` with
`circuitId: "swap-intent-v5"`.

The demo SHALL provide `proveSwap(options, intent)`, which builds the witness
from the identity artifact, the intent salt, and the agent address, and returns
the intent, its keccak hash, and the Lemma proof.

After local public-input verification succeeds, the demo SHALL start
`submitSwapProof(client, docHash, proof, chainId)` with
`proofs.submit({ circuitId: "swap-intent-v5", onchain: true })` and the
Unichain Sepolia chain ID `1301`. Submission SHALL NOT block the swap.

#### Scenario: Proof generated with the expected circuit ID

- **WHEN** a valid witness is passed to `proveSwapIntent`
- **THEN** the Lemma SDK is called with `circuitId: "swap-intent-v5"` and the
  ten public inputs in circuit order

#### Scenario: Submission is non-blocking

- **WHEN** local verification passes and the swap proceeds
- **THEN** `proofs.submit` is started for the swap proof but the trade does not
  wait for the submission to complete

#### Scenario: Submission failure does not undo the swap

- **WHEN** `proofs.submit` fails after local verification
- **THEN** the failure is reported and the already-sent swap is not rolled back

### Requirement: Swap-intent public-input verification

The system SHALL provide `verifySwapProofPublic(options, intent, intentHash,
proof)` for the demo and `verifySwapGate(context, intent, intentHash, proof)`
for the signer gate.

`verifySwapProofPublic` SHALL check that:

- the proof's `nowSec` is within 120 seconds of the verifier clock;
- the public `intentHash` equals the reduced keccak hash of the intent;
- the public `intentBinding` equals
  `Poseidon4(intentHash, intent.usdAmount, intent.salt, proofNowSec)`;
- the public `maxSpend` equals the gate's ceiling;
- the public `agentAddress` equals the configured agent wallet;
- the intent's `recipient` equals the configured agent wallet;
- the public `validUntil` and `deadline` equal the intent's values;
- `credentialCommitmentPublic` equals the artifact's commit root;
- the artifact's agent ID resolves to that same commitment in the registry;
- the credential is neither expired nor revoked.

This check is a **binding check**, not a Groth16 verification. A forged proof
with matching public inputs would pass it; the on-chain verifier and Lemma
attestation are the genuineness boundary. `verifySwapGate` SHALL additionally
reject a trade whose `usdAmount` exceeds the gate ceiling, a reused intent, and
a revoked or expired credential before calling the public-input check.

#### Scenario: Valid proof bound to the trade

- **WHEN** the proof was generated for this intent, this gate, this agent, and a
  live registered credential
- **THEN** verification returns `{ ok: true }` with the intent hash and public
  inputs as the attestation handle

#### Scenario: Stale proof timestamp

- **WHEN** the proof's `nowSec` differs from the verifier clock by more than 120
  seconds
- **THEN** verification fails with `proof timestamp is stale`

#### Scenario: Quote changed after the intent was built

- **WHEN** the public `intentBinding` does not match the intent's current USD
  amount or salt
- **THEN** verification fails with `intent binding mismatch`

#### Scenario: Credential not registered

- **WHEN** the registry has no commitment for the artifact's agent ID, or the
  registered commitment differs
- **THEN** verification fails with `credential not registered`

#### Scenario: Revoked or expired credential

- **WHEN** the committed lifecycle marks the credential revoked or its
  `expiresAt` is at or before the verifier clock
- **THEN** verification fails with the credential lifecycle reason

### Requirement: Swap-intent circuit build and registration

The system SHALL build `swap-intent-v5` after the role-spend-limit build has
created the shared ptau. The build SHALL produce the v5 r1cs, wasm, zkey, vkey,
and `SwapIntentVerifierV5.sol`, and SHALL be exposed as the `build:swap-intent`
script.

The registration script SHALL upload the wasm, zkey, and vkey to IPFS (or use
the `SWAP_INTENT_V5_WASM_URL`, `SWAP_INTENT_V5_ZKEY_URL`, and
`SWAP_INTENT_V5_VKEY_URL` overrides) and register the circuit with the Lemma
SDK `circuits.register` using:

- `circuitId: "swap-intent-v5"`
- `schema: "passthrough-v1"`
- the ten public inputs in circuit order
- an `onchain` verifier read from `SWAP_INTENT_V5_VERIFIER_ADDRESS` on
  `CHAIN_ID` (default `1301`)
- `alg: "groth16-bn254-snarkjs"`

The registered Unichain Sepolia verifier SHALL be
`0xC1a0618766238B4f4A3adB58cEBe71bFB4533430` (deployment transaction
`0x22257e6650df470c90e2bac3dbb46233561e72b447d673d4232ccf9a84fbdef3`).

#### Scenario: Build produces all artifacts

- **WHEN** `build:swap-intent` runs after the role circuit build
- **THEN** `build/swap-intent-v5.r1cs`, the v5 wasm directory, the final zkey,
  the vkey, and `SwapIntentVerifierV5.sol` exist

#### Scenario: Registration carries the verifier and vkey

- **WHEN** `register:swap-intent-v5` runs with the Lemma and Pinata keys
- **THEN** the circuit metadata includes the ten public inputs, the on-chain
  Unichain Sepolia verifier, and the vkey URL

#### Scenario: Pinned artifact URLs are accepted

- **WHEN** the three `SWAP_INTENT_V5_*_URL` variables are set
- **THEN** the script registers those HTTPS URLs instead of uploading to Pinata

#### Scenario: Missing verifier address

- **WHEN** `SWAP_INTENT_V5_VERIFIER_ADDRESS` is unset
- **THEN** the script registers the circuit without an on-chain verifier entry

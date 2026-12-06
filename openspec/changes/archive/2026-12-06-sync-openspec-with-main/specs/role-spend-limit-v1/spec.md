## REMOVED Requirements

### Requirement: Role-spend-limit-v2 Groth16 circuit

**Reason**: The implemented and registered circuit is `role-spend-limit-v1`.
The v2 name was a proposal that never replaced the shipped circuit; keeping it
makes the spec describe a circuit that cannot be proven.

**Migration**: Use `role-spend-limit-v1` and the requirements below.

### Requirement: Witness builder for role-spend-limit-v2

**Reason**: The implemented builder takes `(gate, commitOutput)`, not
`(credential, gate, commitOutput)`, and targets `role-spend-limit-v1`.

**Migration**: Use `witness(gate, commitOutput)`; the credential is represented
by the commit output's normalized sections.

### Requirement: Commit function for role-spend-limit-v2

**Reason**: `@trust402/roles` does not expose a `commit` function. Committing a
credential is the identity package's job; `roles` exposes `register`, `prove`,
and `submit`.

**Migration**: Use `@trust402/identity` `commit`/`register` for the credential
commitment and `@trust402/roles` `register` for the role document.

### Requirement: Prove function for role-spend-limit-v2

**Reason**: The circuit ID and public inputs changed to the implemented v1
circuit.

**Migration**: Use `prove(client, circuitWitness)` with
`circuitId: "role-spend-limit-v1"`.

### Requirement: Submit function for role-spend-limit-v2

**Reason**: Submission targets the implemented v1 circuit and accepts an
optional chain ID.

**Migration**: Use `submit(client, docHash, proofResult, chainId?)` with
`circuitId: "role-spend-limit-v1"`.

### Requirement: Connect function for role-spend-limit-v2

**Reason**: The connect factory now belongs to the v1 pipeline and the shared
Lemma client factory.

**Migration**: Use `connect(apiBase)(apiKey)` from `@trust402/roles`.

### Requirement: Circuit registration for role-spend-limit-v2

**Reason**: The registration script registers `role-spend-limit-v1` with five
public inputs and the `ROLES_VERIFIER_ADDRESS` verifier.

**Migration**: Use `pnpm --filter @trust402/roles register` and the
`role-spend-limit-v1` requirement below.

### Requirement: Updated preset manifest

**Reason**: The manifest shipped in `packages/roles/presets/circuits/` is
`role-spend-limit-v1.json`.

**Migration**: Use the v1 manifest; the public input list is unchanged from the
v1 circuit.

## ADDED Requirements

### Requirement: Role-spend-limit-v1 Groth16 circuit

The system SHALL provide a Groth16 circuit with circuit ID
`role-spend-limit-v1` that proves an agent holds a required role and that its
credential spend limit is within the payment gate's ceiling.

The private inputs SHALL be `credentialCommitment`, `roleHash`, `spendLimit`,
and `salt`. The public inputs SHALL be, in order, `requiredRoleHash`,
`maxSpend`, `nowSec`, `roleGateCommitment`, and `credentialCommitmentPublic`.

The circuit SHALL enforce:

1. `roleHash === requiredRoleHash`
2. `spendLimit <= maxSpend` with `LessEqThan(128)`
3. `Poseidon4(credentialCommitment, roleHash, spendLimit, salt) === roleGateCommitment`
4. `credentialCommitment === credentialCommitmentPublic`

#### Scenario: Valid proof within role and ceiling

- **WHEN** a credential with role `purchaser` and spend limit 5000 is built
  against a gate requiring `purchaser` with a 5000-cent ceiling
- **THEN** proof generation succeeds and the public inputs include the matching
  `credentialCommitmentPublic` and `roleGateCommitment`

#### Scenario: Wrong role

- **WHEN** the credential role hash differs from `requiredRoleHash`
- **THEN** proof generation fails because constraint 1 is violated

#### Scenario: Spend limit exceeds the ceiling

- **WHEN** the credential spend limit is greater than `maxSpend`
- **THEN** proof generation fails because constraint 2 is violated

#### Scenario: Spend limit equals the ceiling

- **WHEN** the credential spend limit equals `maxSpend`
- **THEN** the circuit accepts it because `LessEqThan` is inclusive

#### Scenario: Cross-proof correlation

- **WHEN** a valid proof is generated
- **THEN** `credentialCommitmentPublic` equals the private
  `credentialCommitment`, so the proof can be correlated with
  `agent-identity-v1`

#### Scenario: Commitment mismatch

- **WHEN** the private and public credential commitments differ
- **THEN** proof generation fails because constraint 4 is violated

### Requirement: Witness builder for role-spend-limit-v1

The system SHALL provide `witness(gate, commitOutput)` in `@trust402/roles`,
returning a `CircuitWitness` for `role-spend-limit-v1`.

The builder SHALL derive `roleHash` from the gate's role with SHA-256 and the
top-nibble mask, read `spendLimit` from
`commitOutput.normalized.financial.spendLimit`, derive `salt` from
`commitOutput.salt`, and compute
`roleGateCommitment = Poseidon4(commitOutput.root, roleHash, spendLimit, salt)`.
It SHALL set `credentialCommitment` and `credentialCommitmentPublic` to
`commitOutput.root` and `nowSec` to the current Unix time.

#### Scenario: Deterministic witness

- **WHEN** the same gate and commit output are used with the same clock
- **THEN** the witness is identical

#### Scenario: Role hash is shared with the gate

- **WHEN** the builder derives `roleHash` and `requiredRoleHash` for the same
  role name
- **THEN** both values are identical

#### Scenario: Commitment comes from the artifact

- **WHEN** the builder receives a commit output
- **THEN** `credentialCommitment` and `credentialCommitmentPublic` both equal
  `commitOutput.root`

#### Scenario: Missing spend limit

- **WHEN** the commit output has no `financial.spendLimit`
- **THEN** witness construction fails rather than silently using zero

### Requirement: Role document registration

The system SHALL provide `register(client, { payload, holderKey, schema?,
chainId? })` in `@trust402/roles`. It SHALL encrypt the payload with the holder
key and register the document through the Lemma SDK `documents.register` with:

- schema default `passthrough-v1`;
- issuer ID `trust402-roles` and subject ID `agent`;
- empty Poseidon commitments and an empty revocation root;
- chain ID default `84532`.

It SHALL return `{ docHash, cid }`.

#### Scenario: Successful registration

- **WHEN** a payload and holder key are supplied
- **THEN** the payload is encrypted, registered, and the resulting docHash and
  CID are returned

#### Scenario: Custom chain and schema

- **WHEN** `chainId` and `schema` are supplied
- **THEN** the registration uses those values

### Requirement: Role proof generation and submission

The system SHALL provide `prove(client, circuitWitness)` and
`submit(client, docHash, proofResult, chainId?)` in `@trust402/roles`.

`prove` SHALL delegate to the Lemma SDK `prover.prove` with
`circuitId: "role-spend-limit-v1"`. `submit` SHALL delegate to
`proofs.submit` with the same circuit ID, `onchain: true`, and chain ID default
`84532`.

#### Scenario: Proof uses the v1 circuit

- **WHEN** `prove` is called with a valid witness
- **THEN** the SDK receives `circuitId: "role-spend-limit-v1"`

#### Scenario: Submission is on-chain by default

- **WHEN** `submit` is called without a chain ID
- **THEN** it submits with `onchain: true` and chain ID `84532`

#### Scenario: Proof constraint failure

- **WHEN** the witness violates a circuit constraint
- **THEN** `prove` rejects and no submission is made

### Requirement: Role client factory

The system SHALL provide `connect(apiBase)(apiKey)` in `@trust402/roles`,
returning a Lemma client configured for the role proof pipeline.

#### Scenario: Client creation

- **WHEN** `connect` is called with an API base and then an API key
- **THEN** a configured Lemma client is returned

### Requirement: Role circuit registration and preset

The system SHALL provide a registration script that uploads the
`role-spend-limit-v1` wasm and zkey to IPFS through Pinata and registers the
circuit with the Lemma SDK `circuits.register`.

The metadata SHALL use `circuitId: "role-spend-limit-v1"`, schema
`passthrough-v1`, the five public inputs in circuit order, and an on-chain
verifier read from `ROLES_VERIFIER_ADDRESS` (default
`0x0000000000000000000000000000000000000000`) on `CHAIN_ID` (default `84532`)
with `alg: "groth16-bn254-snarkjs"`.

The preset manifest `packages/roles/presets/circuits/role-spend-limit-v1.json`
SHALL carry the same circuit ID, public inputs, verifier shape, and HTTPS
artifact URLs.

#### Scenario: Registration metadata matches the circuit

- **WHEN** the registration script runs with the Lemma and Pinata keys
- **THEN** the circuit is registered as `role-spend-limit-v1` with the five
  public inputs and the configured verifier

#### Scenario: Default verifier address

- **WHEN** `ROLES_VERIFIER_ADDRESS` is unset
- **THEN** the verifier address is the zero address and the chain ID is `84532`

#### Scenario: Preset reflects v1

- **WHEN** the v1 preset manifest is loaded
- **THEN** it contains `circuitId: "role-spend-limit-v1"` and the five public
  inputs

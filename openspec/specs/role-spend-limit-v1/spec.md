## Purpose

Defines the role-spend-limit circuit, its witness builder, and the role proof pipeline used by the x402 payment demo.

## Requirements

### Requirement: Package split — identity package

The system SHALL provide a `@trust402/identity` package containing `register`, `prove`, `submit`, and `connect` functions targeting the `agent-identity-v1` circuit, plus a re-exported `computeCredentialCommitment`. The package SHALL NOT contain a CLI; all CLI functionality is in `@trust402/cli`.

#### Scenario: Identity registration

- **WHEN** `register` is called with a `LemmaClient`, an `AgentCredential`, and a holder key
- **THEN** it commits the credential through `@lemmaoracle/agent`, encrypts it, registers the document, and returns `{ docHash, cid, commitOutput }`

#### Scenario: Identity prove

- **WHEN** `prove` is called with a `LemmaClient` and a commit output plus the issuer key and MAC
- **THEN** it delegates to `prover.prove(client, { circuitId: "agent-identity-v1", witness })` with the section hashes, lifecycle fields, and commitment

#### Scenario: Identity submit

- **WHEN** `submit` is called with a `LemmaClient`, `docHash`, and `ProveOutput`
- **THEN** it delegates to `proofs.submit(client, { docHash, circuitId: "agent-identity-v1", proof, inputs, onchain: true })`

#### Scenario: Commitment helper re-exported

- **WHEN** a caller imports `computeCredentialCommitment` from `@trust402/identity`
- **THEN** it receives the `@lemmaoracle/agent` helper without reimplementation

### Requirement: CLI consolidation — @trust402/cli

The system SHALL provide a `@trust402/cli` package that serves as the single CLI entry point for Trust402 agent identity operations. The CLI SHALL expose `create`, `validate`, and `prove` commands targeting the `agent-identity-v1` pipeline. The `@trust402/identity` and `@trust402/roles` packages SHALL NOT contain CLI files.

#### Scenario: CLI program name

- **WHEN** the CLI is invoked
- **THEN** the program name is `trust402` and the binary is `trust402`

#### Scenario: Create command

- **WHEN** `trust402 create --agent-id <id> --subject-id <id> --roles <roles> --issuer-id <id>` is run
- **THEN** a validated `AgentCredential` JSON is written to stdout

#### Scenario: Validate command

- **WHEN** `trust402 validate <file>` is run with a valid credential file
- **THEN** "Valid" is written to stdout

#### Scenario: Prove command

- **WHEN** `trust402 prove --credential <path> --api-key <key> --holder-key <hex> --issuer-secret-key <hex> --mac <hex> --issuer-public-key <hex>` is run
- **THEN** the register → prove → submit pipeline executes for `agent-identity-v1` and the result JSON (`docHash`, `cid`, `commit`, `proof`, `credential`) is written to stdout

#### Scenario: Prove dry run

- **WHEN** `--dry-run` is supplied to `prove`
- **THEN** the submit step is skipped while the commit and proof are still produced

#### Scenario: No role-spend-limit CLI commands

- **WHEN** the CLI is inspected
- **THEN** no `witness` or `role-prove` commands exist, as these are programmatic operations handled by the `@trust402/roles` API

### Requirement: Spend limit exceeded notification on proof failure

The system SHALL notify KeeperHub when a role proof fails due to spend limit exceeding the gate ceiling.

#### Scenario: Notification triggered on spend limit exceeded
- **WHEN** `proveRoleFromArtifact` fails because `spendLimit > maxSpend` in the role-spend-limit-v1 circuit
- **THEN** `notifyKeeperHub` is called with event type `spend_limit_exceeded`, the agent ID, the configured spend limit, and the attempted spend amount

#### Scenario: Notification not triggered on other proof failures
- **WHEN** `proveRoleFromArtifact` fails for reasons other than spend limit (e.g., wrong role, expired artifact, network error)
- **THEN** `notifyKeeperHub` is NOT called

#### Scenario: Notification failure does not affect proof error propagation
- **WHEN** `notifyKeeperHub` is called but the webhook request fails
- **THEN** the original proof failure error is still propagated to the caller

### Requirement: Webhook URL configuration in wrapFetchWithProof

The system SHALL accept an optional `webhookUrl` option in `wrapFetchWithProof` for KeeperHub notifications.

#### Scenario: Webhook URL provided
- **WHEN** `wrapFetchWithProof` is called with `options.webhookUrl` set
- **THEN** the URL is passed to `proveRoleFromArtifact` for potential notification use

#### Scenario: Webhook URL not provided
- **WHEN** `wrapFetchWithProof` is called without `options.webhookUrl`
- **THEN** no notification is attempted on proof failure

### Requirement: Package-scoped verifier address environment variables

The monorepo SHALL use package-scoped environment variable names for verifier contract addresses to avoid ambiguity between the `@trust402/roles` and `@trust402/demo` packages.

#### Scenario: Roles registration script uses ROLES_VERIFIER_ADDRESS

- **WHEN** the `@trust402/roles` registration script reads the verifier address
- **THEN** it SHALL use the `ROLES_VERIFIER_ADDRESS` environment variable

#### Scenario: Demo registration script uses DEMO_VERIFIER_ADDRESS

- **WHEN** the `@trust402/demo` registration script reads the verifier address
- **THEN** it SHALL use the `DEMO_VERIFIER_ADDRESS` environment variable

#### Scenario: Root .env.example documents both variables

- **WHEN** a developer inspects the root `.env.example`
- **THEN** it SHALL contain both `ROLES_VERIFIER_ADDRESS` and `DEMO_VERIFIER_ADDRESS` entries with descriptions, and SHALL NOT contain a bare `VERIFIER_ADDRESS` entry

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

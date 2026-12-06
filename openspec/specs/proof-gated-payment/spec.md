## Purpose

Defines the buyer-side fetch wrapper that generates a role proof before every request and composes with x402 payment.

## Requirements

### Requirement: wrapFetchWithProof function

The system SHALL provide `wrapFetchWithProof(baseFetch, artifact, gate,
lemmaClient, options?)` in `@trust402/protocol`.

`options` MAY be either a `WrapFetchWithProofOptions` with `chainId`,
`onProofResult`, `webhookUrl`, `webhookApiKey`, `agentId`, and `attemptedSpend`,
or a `WrapFetchWithProofConfig` with separate `proof` and `payment` options.

For every request, the wrapper SHALL:

1. call `proveRoleFromArtifact` with the proof options;
2. invoke `onProofResult` with the `ProveRoleResult` when supplied;
3. pass the request to the payment/base fetch.

When `payment` supplies `getSigner`, the wrapper SHALL compose `payFetch` below
the proof step, so a 402 challenge is paid only after the proof succeeds and the
payment guards pass. Without a signer, the request passes through unpaid.

A role proof failure SHALL reject the request before any base fetch or payment.
An oracle submission failure SHALL NOT block the request.

#### Scenario: Successful proof-then-fetch

- **WHEN** the role proof succeeds
- **THEN** `onProofResult` receives the result and the base fetch is called
  with the original input and init

#### Scenario: Role proof failure blocks fetch

- **WHEN** the role proof cannot be generated
- **THEN** the wrapper rejects and no HTTP request is sent

#### Scenario: Oracle submission failure does not block fetch

- **WHEN** proof generation succeeds but oracle submission fails
- **THEN** the wrapper logs a warning and calls the base fetch

#### Scenario: Proof callback

- **WHEN** `onProofResult` is supplied
- **THEN** it is invoked once with the role proof result before the fetch

#### Scenario: Guarded payment configuration

- **WHEN** `payment.getSigner` is supplied
- **THEN** the wrapper composes `payFetch` with the configured API base, path
  prefix, allowed payee, and amount cap

#### Scenario: Payment without a signer

- **WHEN** `payment.getSigner` is not supplied
- **THEN** the wrapper does not sign and passes the response through

#### Scenario: Preserves existing request init

- **WHEN** the returned fetch is invoked with a `RequestInit`
- **THEN** the init is passed through unchanged to the base fetch

#### Scenario: Composable with wrapFetchWithPayment

- **WHEN** `wrapFetchWithProof` wraps a fetch that is already wrapped by
  `@x402/fetch`'s `wrapFetchWithPayment`
- **THEN** the proof is enforced before the external payment layer runs

### Requirement: Witness builder for role-spend-limit-v1

The system SHALL provide a `witness(gate, commitOutput)` function that maps a `PaymentGate` and a `CommitOutput` into `CircuitWitness` field elements for the role-spend-limit circuit, computing `roleGateCommitment` via `poseidon-lite` Poseidon4. The `spendLimit` field SHALL be sourced from `commitOutput.normalized.financial.spendLimit` (type `string`), not from a separate `AgentCredential` parameter.

#### Scenario: Deterministic witness generation

- **WHEN** the same gate and commit output are provided with the same timestamp
- **THEN** the witness builder produces identical output

#### Scenario: Identical roleHash for same role name

- **WHEN** the witness builder derives `roleHash` and `requiredRoleHash` for the same role name
- **THEN** both values are identical (SHA-256 with top-nibble masking)

#### Scenario: roleGateCommitment matches circuit Poseidon4

- **WHEN** the witness builder computes `roleGateCommitment`
- **THEN** `roleGateCommitment = Poseidon4(credentialCommitment, roleHash, spendLimit, saltScalar)` using `poseidon-lite`, matching the circuit constraint

#### Scenario: Spend limit sourced from commitOutput

- **WHEN** the witness builder receives a `CommitOutput` containing `normalized.financial.spendLimit`
- **THEN** `spendLimit` is set to `commitOutput.normalized.financial.spendLimit` (already a `string`)

#### Scenario: credentialCommitment sourced from commitOutput

- **WHEN** the witness builder receives a `CommitOutput` from the agent-identity commit step
- **THEN** `credentialCommitment` is set to `commitOutput.root` and `credentialCommitmentPublic` is set to the same value

#### Scenario: Salt sourced from commitOutput

- **WHEN** the witness builder receives a `CommitOutput`
- **THEN** `salt` is derived from `commitOutput.salt` as a BN254 field element scalar

### Requirement: PaymentGate re-export

The system SHALL re-export the `PaymentGate` type from `@trust402/roles` for convenience.

#### Scenario: PaymentGate is importable from @trust402/protocol

- **WHEN** `PaymentGate` is imported from `@trust402/protocol`
- **THEN** it is the same type as `PaymentGate` from `@trust402/roles`

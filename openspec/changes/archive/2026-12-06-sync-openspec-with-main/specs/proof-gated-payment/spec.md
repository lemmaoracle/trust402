## MODIFIED Requirements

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

## Purpose

Defines the cached identity artifact, the role-proof generation built from it, and the result types exposed by the protocol package.

## Requirements

### Requirement: IdentityArtifact type

The system SHALL define an `IdentityArtifact` as a `Readonly` object containing
`commitOutput` (`CommitOutput` from `@trust402/identity`), `identityProof`
(`ProveOutput` from `@lemmaoracle/sdk`), `docHash` (the encrypted document hash
registered with the Lemma oracle), and `credential` (the original
`AgentCredential`).

#### Scenario: Artifact carries the proof and its document

- **WHEN** an `IdentityArtifact` is constructed
- **THEN** it contains `commitOutput`, `identityProof`, `docHash`, and
  `credential`

#### Scenario: Compatibility with CLI prove output

- **WHEN** the CLI `trust402 prove` outputs `{ docHash, cid, commit, proof,
  credential }`
- **THEN** mapping `commit` to `commitOutput` and `proof` to `identityProof`
  produces a valid artifact

### Requirement: proveRoleFromArtifact function

The system SHALL provide
`proveRoleFromArtifact(client, artifact, gate, options?)` that generates a
role-spend-limit proof from the artifact's cached identity data, submits both
proofs to the oracle, and returns a `ProveRoleResult`.

The options SHALL be `chainId`, `webhookUrl`, `webhookApiKey`, `agentId`, and
`attemptedSpend`. When `attemptedSpend` is supplied, the function SHALL build
the witness with that amount as the financial spend limit so the demo can show
the over-budget attempt; otherwise the limit comes from
`artifact.commitOutput.normalized.financial.spendLimit`.

The function SHALL NOT generate a new identity proof; it SHALL submit the
artifact's cached `identityProof` with the artifact's `docHash`.

When proof generation fails with a message containing `spend` or `limit` and a
webhook URL and agent ID are configured, the function SHALL notify KeeperHub
before rejecting. A KeeperHub failure SHALL NOT replace the proof error.

When oracle submission fails, the function SHALL log a warning and return
`undefined` for the failed submission instead of failing the result.

#### Scenario: Successful role proof from the artifact

- **WHEN** `proveRoleFromArtifact` is called with a valid artifact and matching
  gate
- **THEN** it builds the witness, proves `role-spend-limit-v1`, submits the
  identity and role proofs, and returns both proofs with their submissions

#### Scenario: No identity proof regeneration

- **WHEN** `proveRoleFromArtifact` runs
- **THEN** no `commit` or `prove` call is made for `agent-identity-v1`

#### Scenario: Forced over-budget attempt

- **WHEN** `options.attemptedSpend` is `50000` and the gate ceiling is `1000`
- **THEN** the witness uses `50000` and proof generation fails the circuit
  constraint

#### Scenario: Spend limit from the artifact

- **WHEN** `options.attemptedSpend` is omitted
- **THEN** `spendLimit` comes from
  `artifact.commitOutput.normalized.financial.spendLimit`

#### Scenario: Spend-limit failure notifies KeeperHub

- **WHEN** role proof generation fails with a spend/limit error and both
  `webhookUrl` and `agentId` are configured
- **THEN** `notifyKeeperHub` is called before the failure is propagated

#### Scenario: Other proof failures do not notify

- **WHEN** role proof generation fails for a reason that does not mention spend
  or limit
- **THEN** no KeeperHub notification is attempted

#### Scenario: Oracle submission failure does not block the result

- **WHEN** proof generation succeeds but either submission rejects
- **THEN** the function returns the proofs with `undefined` for the failed
  submission

### Requirement: ProveRoleResult type

The system SHALL define a `ProveRoleResult` type containing `identityProof` (ProveOutput), `roleProof` (ProveOutput), `identitySubmission` (unknown), and `roleSubmission` (unknown).

#### Scenario: Type contains all proof and submission data

- **WHEN** a `ProveRoleResult` is returned from `proveRoleFromArtifact`
- **THEN** all four fields are present and correctly typed

### Requirement: IdentityArtifact re-export

The system SHALL re-export `CommitOutput` from `@trust402/identity` and `ProveOutput` from `@lemmaoracle/sdk` for consumers constructing `IdentityArtifact` values.

#### Scenario: Types are importable from @trust402/protocol

- **WHEN** `CommitOutput` and `ProveOutput` are imported from `@trust402/protocol`
- **THEN** they are the same types as from their source packages

### Requirement: Artifact file shape

The demo SHALL persist an `IdentityArtifact` to `ARTIFACT_PATH` as JSON with the
keys `commit`, `proof`, `docHash`, and `credential`, and SHALL parse that shape
back into `commitOutput`, `identityProof`, `docHash`, and `credential`.

If the stored `commitOutput.normalized` contains an error, the demo SHALL warn,
remove the artifact file, and treat it as missing so it can regenerate.

#### Scenario: Round trip

- **WHEN** an artifact is saved and read back
- **THEN** the four fields match the in-memory artifact

#### Scenario: Corrupt normalization

- **WHEN** the stored commit output has a normalization error
- **THEN** the demo deletes the file and prompts for regeneration

#### Scenario: Missing artifact file

- **WHEN** `ARTIFACT_PATH` does not exist
- **THEN** the demo treats the artifact as missing and offers auto-generation

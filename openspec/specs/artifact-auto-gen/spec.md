## Purpose

Defines how the demo agent auto-generates an IdentityArtifact when none exists, including credential defaults, the encryption key requirement, and environment loading.

## Requirements

### Requirement: Auto-generation of IdentityArtifact

The demo agent SHALL provide an auto-generation function that creates an
`IdentityArtifact` when the artifact file is missing and the user confirms
generation.

The function SHALL execute:

1. create the default `AgentCredential`;
2. load the `agent-identity-authority-v1` schema and define it;
3. register via `@trust402/identity.register()` (commit + encrypt +
   `documents.register`);
4. prove `agent-identity-v1` with the demo issuer key and MAC;
5. submit the proof unless proving failed;
6. save the artifact to disk;
7. display the "Agent Identity Completed" state block.

If proof generation fails, the artifact SHALL still be saved with an empty proof
and oracle submission SHALL be skipped. The state block SHALL show
`⚠ Partial — proof generation failed` for the proof row.

#### Scenario: User confirms auto-generation

- **WHEN** no artifact exists and the user answers `y`
- **THEN** the agent runs the schema, register, prove, submit, save, and display
  steps

#### Scenario: User declines auto-generation

- **WHEN** no artifact exists and the user answers anything other than
  `y`/`yes`
- **THEN** the agent exits with an error that the artifact is required

#### Scenario: Proof generation fails

- **WHEN** registration succeeds but identity proving fails
- **THEN** the artifact is saved with an empty proof, submission is skipped, and
  the state block marks the proof as partial

#### Scenario: Auto-generation persists the artifact

- **WHEN** auto-generation completes
- **THEN** the artifact file contains `commit`, `proof`, `docHash`, and
  `credential` for reuse

### Requirement: Default credential values for auto-generation

The auto-generation function SHALL create a credential with role `purchaser`,
`subjectId` equal to the agent ID, `spendLimit` from `MAX_SPEND`, `agentId` from
`AGENT_ID` (falling back to `AGENT_ENS_NAME`, then `agent.trust402.eth`), and
`issuerId` from `ISSUER_ID` (falling back to `ISSUER_ENS_NAME`, then
`issuer.trust402.eth`).

#### Scenario: All identity variables provided

- **WHEN** `AGENT_ID` and `ISSUER_ID` are set
- **THEN** the credential uses those values

#### Scenario: AGENT_ID not set

- **WHEN** `AGENT_ID` is unset
- **THEN** the agent ID falls back to `AGENT_ENS_NAME` and then
  `agent.trust402.eth`

#### Scenario: ISSUER_ID not set

- **WHEN** `ISSUER_ID` is unset
- **THEN** the issuer ID falls back to `ISSUER_ENS_NAME` and then
  `issuer.trust402.eth`

### Requirement: HOLDER_PUBLIC_KEY for document encryption

The auto-generation function SHALL require `HOLDER_PUBLIC_KEY` environment variable for the `register()` call's `holderKey` parameter.

#### Scenario: HOLDER_PUBLIC_KEY is set

- **WHEN** the `HOLDER_PUBLIC_KEY` environment variable is set to a valid secp256k1 compressed public key hex string
- **THEN** the auto-generation SHALL pass it as `holderKey` to `register()`

#### Scenario: HOLDER_PUBLIC_KEY is not set

- **WHEN** the `HOLDER_PUBLIC_KEY` environment variable is not set
- **THEN** the auto-generation SHALL fail with an error indicating the variable is required

### Requirement: .env path resolution fix

The demo CLI SHALL load environment variables from the monorepo root
`trust402/.env` and then apply `trust402/.envrc` on top.

`.envrc` SHALL be normalized from direnv's `export KEY=value` form, including
single- and double-quoted values. A variable already present in the process
environment SHALL NOT be overwritten.

#### Scenario: Environment variables loaded from the repository root

- **WHEN** the demo CLI starts from any working directory
- **THEN** it resolves the repository root relative to the module and loads
  `.env` there

#### Scenario: .envrc overrides .env defaults

- **WHEN** `.envrc` sets a key that is not already in the process environment
- **THEN** that value is applied after `.env`

#### Scenario: Existing environment wins

- **WHEN** a key is already set in the process environment
- **THEN** neither `.env` nor `.envrc` overwrites it

## Purpose

Defines ENS resolution for the demo agent and issuer identities shown at startup.

## Requirements

### Requirement: ENS name to address resolution

The system SHALL resolve the agent and issuer ENS names to Ethereum addresses
with viem's `getEnsAddress` on Ethereum mainnet. The RPC SHALL come from
`ETHEREUM_RPC_URL`; when it is unset, the system SHALL use the public mainnet
endpoint `https://ethereum.publicnode.com`.

The system SHALL resolve `AGENT_ENS_NAME` (default `agent.trust402.eth`) and
`ISSUER_ENS_NAME` (default `issuer.trust402.eth`) independently.

#### Scenario: Both names resolve

- **WHEN** both ENS names exist and the mainnet RPC is reachable
- **THEN** `resolveEnsNames` returns the config with `resolvedAgentAddress` and
  `resolvedIssuerAddress` set

#### Scenario: One name fails

- **WHEN** one ENS name does not exist or the RPC call fails
- **THEN** that field is `undefined` and the other resolution still succeeds

#### Scenario: No custom RPC

- **WHEN** `ETHEREUM_RPC_URL` is not set
- **THEN** the public mainnet endpoint is used

### Requirement: Separate async ENS resolution step
The system SHALL provide a `resolveEnsNames` async function that takes an `EnvConfig` and returns an updated `EnvConfig` with resolved addresses. This function SHALL be called after `validateEnv` and before any credential or artifact operations.

#### Scenario: Resolution step invocation
- **WHEN** the demo agent starts and `validateEnv` completes successfully
- **THEN** `resolveEnsNames` is called with the validated `EnvConfig` before credential generation or artifact loading

### Requirement: ENS resolution logging

The system SHALL show the resolved agent and issuer addresses in the agent
budget table after artifact loading. A resolved row SHALL display
`<ens-name> (<address>)`; an unresolved row SHALL display only the ENS name.

Resolution failures SHALL NOT stop startup.

#### Scenario: Resolved address is shown

- **WHEN** the agent name resolves to `0xABC...123`
- **THEN** the Agent row shows `agent.trust402.eth (0xABC...123)`

#### Scenario: Failed resolution is shown by omission

- **WHEN** the issuer name fails to resolve
- **THEN** the Issuer row shows only the name and startup continues

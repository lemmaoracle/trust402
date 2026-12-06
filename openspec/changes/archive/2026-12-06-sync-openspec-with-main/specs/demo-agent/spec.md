## MODIFIED Requirements

### Requirement: Fixed user query simulation

The agent SHALL process predefined user queries without requiring user input for
the queries themselves. The queries SHALL be:

1. `Q1 2026 financial report for Example Corp` — the $0.01 `GET /ir/2026q1`
   payment;
2. `Sign master service agreement with Example Corp` — the $500
   `POST /contract` attempt.

Both queries SHALL be displayed with character-by-character typewriter output.
The demo uses a 40 ms delay for the query line and a 5 ms delay for reasoning
copy.

#### Scenario: First query displayed

- **WHEN** the agent reaches Phase 3
- **THEN** it streams `Q1 2026 financial report for Example Corp`

#### Scenario: Second query displayed

- **WHEN** the agent reaches the budget-enforcement phase
- **THEN** it streams `Sign master service agreement with Example Corp`

### Requirement: AI reasoning simulation

The agent SHALL display staged reasoning for each query. The first query SHALL
show query analysis, API discovery (`GET /ir/2026q1` at $0.01), attestation
awareness (the response carries a docHash), and the authorization decision. The
second query SHALL show query analysis, API discovery (`POST /contract` at
$500), and the authorization attempt.

The reasoning stages SHALL stream automatically; pacing pauses SHALL be at the
surrounding phase boundaries, not between every reasoning stage.

#### Scenario: First-query reasoning stages

- **WHEN** the agent processes the first query
- **THEN** it displays the four stages in sequence and proceeds to payment

#### Scenario: Second-query reasoning stages

- **WHEN** the agent processes the second query
- **THEN** it displays the three stages in sequence and proceeds to the payment
  attempt

### Requirement: IdentityArtifact detection and generation dialog

The agent SHALL check for an existing identity artifact at `ARTIFACT_PATH`
(default `./artifact.json`). If the file is missing, it SHALL explain the
four-part artifact (commit, proof, docHash, credential) and offer to generate
one in-process.

When `LEMMA_API_KEY` and `HOLDER_PUBLIC_KEY` are set, a `y`/`yes` answer SHALL
create a credential, load the identity schema, register the encrypted document,
prove `agent-identity-v1`, submit the proof, save the artifact, and show the
"Agent Identity Completed" state block. A non-affirmative answer SHALL exit with
an error that the artifact is required.

When the required keys are missing, the prompt SHALL instead show the manual
`trust402 create` + `trust402 prove` commands.

#### Scenario: Artifact exists

- **WHEN** the artifact file exists
- **THEN** it is loaded and the flow proceeds without prompting

#### Scenario: Artifact absent and auto-generation accepted

- **WHEN** the user answers `y` and the required keys are present
- **THEN** the agent generates, proves, submits, saves, and displays the artifact

#### Scenario: Artifact absent and auto-generation declined

- **WHEN** the user answers anything other than `y`/`yes`
- **THEN** the agent exits with an error explaining that the artifact is required

#### Scenario: Required keys missing

- **WHEN** `LEMMA_API_KEY` or `HOLDER_PUBLIC_KEY` is missing
- **THEN** the prompt shows the manual CLI instructions instead of offering
  in-process generation

### Requirement: Environment variable configuration

The agent SHALL require `RESOURCE_URL`, `LEMMA_API_KEY`, `AGENT_PRIVATE_KEY`,
and `HOLDER_PUBLIC_KEY`.

The agent SHALL read these optional variables with their defaults:

- `ARTIFACT_PATH` (default `./artifact.json`)
- `MAX_SPEND` (default `1000` = $10.00)
- `LEMMA_API_BASE` (default `https://workers.lemma.workers.dev`)
- `AGENT_ID` (falls back to `AGENT_ENS_NAME`, then `agent.trust402.eth`)
- `ISSUER_ID` (falls back to `ISSUER_ENS_NAME`, then `issuer.trust402.eth`)
- `AGENT_ENS_NAME` (default `agent.trust402.eth`)
- `ISSUER_ENS_NAME` (default `issuer.trust402.eth`)
- `BASE_SEPOLIA_RPC_URL` (optional blockchain event queries)
- `ETHEREUM_RPC_URL` (ENS resolution; defaults to a public mainnet RPC)
- `UNICHAIN_SEPOLIA_RPC_URL` (default `https://sepolia.unichain.org`)
- `UNISWAP_API_KEY` (swap demo)
- `SWAP_LEDGER_PATH` and `SWAP_REGISTRY_PATH` (persisted swap state)
- `KEEPERHUB_WEBHOOK_URL` and `KEEPERHUB_API_KEY` (spend-limit alerts)

#### Scenario: Missing required variable

- **WHEN** any required variable is absent or empty
- **THEN** the agent exits with a message naming every missing variable

#### Scenario: Missing optional RPC

- **WHEN** `BASE_SEPOLIA_RPC_URL` is absent
- **THEN** the blockchain event section is skipped with a note

#### Scenario: Defaults applied

- **WHEN** `MAX_SPEND`, `ARTIFACT_PATH`, or the ENS names are absent
- **THEN** the documented defaults are used

### Requirement: Startup displays ENS resolution results

The agent SHALL resolve the agent and issuer ENS names at startup through
`resolveEnsNames` and SHALL display the results in the agent budget table.

Each row SHALL show the ENS name and, when resolution succeeded, the resolved
address in parentheses; when resolution failed, only the ENS name is shown.

#### Scenario: Both names resolve

- **WHEN** the agent starts and both ENS names resolve
- **THEN** the Agent and Issuer rows show the name and resolved address

#### Scenario: Resolution fails

- **WHEN** an ENS name cannot be resolved
- **THEN** the row shows the name without an address and startup continues

### Requirement: 9-phase interactive flow

The agent SHALL run a startup note followed by eight labelled phases:

1. Agent Startup
2. Identity & Budget
3. User Query
4. AI Reasoning
5. Payment ($0.01)
6. Attestation Verification
7. Budget Enforcement ($500)
8. Transaction Summary

The flow SHALL pause for Enter at the phase boundaries shown in `main` and at
the summary's blockchain-event section.

#### Scenario: Phase labels and pauses

- **WHEN** the demo runs from start to finish
- **THEN** the eight phases appear in order with Enter gates at the documented
  boundaries

#### Scenario: Startup note

- **WHEN** the CLI starts
- **THEN** it prints the resource-server URL and pauses before Phase 1

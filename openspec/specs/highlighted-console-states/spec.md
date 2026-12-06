## Purpose

Defines the alternate-screen state blocks shown at key moments in the x402 demo so each state change can be read on camera.

## Requirements

### Requirement: Alternate Screen Interaction Model

Each highlighted state change block SHALL function as a fullscreen alternate
screen created with terminal-kit. The block SHALL take over the screen, render
its title bar and table, and wait for Enter or `q` to dismiss. Ctrl-C SHALL exit
with code 130.

Because the alternate screen owns its own dismissal gate, any `waitForKeypress`
call that would immediately follow the block SHALL be removed to avoid a
redundant double pause. The following calls SHALL remain removed:

- `waitForKeypress("Continue to query")` at the end of `loadOrPromptArtifact`;
- `waitForKeypress("Continue to second payment")` after Phase 6 attestation;
- `waitForKeypress("Continue to transaction summary")` after Phase 7 budget
  enforcement.

Other `waitForKeypress` calls that are not adjacent to a state block SHALL
remain in place.

#### Scenario: Alternate screen dismisses with Enter or q

- **WHEN** a state change block is displayed and the user presses Enter or `q`
- **THEN** the fullscreen screen closes and the CLI continues immediately

#### Scenario: Ctrl-C exits from the alternate screen

- **WHEN** the user presses Ctrl-C on a state block
- **THEN** the fullscreen screen closes and the process exits with code 130

#### Scenario: No duplicate pause

- **WHEN** a state block replaces a phase transition
- **THEN** the following phase starts without an additional `waitForKeypress`

### Requirement: Display Agent Identity Creation State
The demo CLI SHALL display a highlighted alternate screen when the Agent Identity artifact is successfully generated and saved. The block SHALL be rendered inside `generateArtifact` in `artifact.ts`, immediately after `saveArtifact` succeeds and before returning the artifact.

The title SHALL be "Agent Identity Completed" rendered with a prominent background color (e.g., `chalk.bgMagenta.bold`) and horizontal padding. The block SHALL have vertical and horizontal padding (at least 2 spaces on each side, blank lines above/below).

The data SHALL be presented as a formatted table with the following rows:

| Label | Value |
|---|---|
| Credential | The `AgentCredential` returned by `createTestCredential`, serialized as JSON (truncated to 120 chars if longer) |
| Encrypted Cred | The `RegisterOutput` from `registerIdentity`, containing `{ docHash, cid, commitOutput }`, serialized as JSON (truncated to 120 chars if longer) |
| Credential Proof | The `ProveOutput` from `proveIdentity` (containing `{ proof, inputs }`) followed by a newline and the submission result from `submitIdentity`, both serialized as JSON (each truncated to 120 chars if longer) |

The alternate screen SHALL end with a `waitForKeypress` prompt (e.g., "Press Enter to continue"), which serves as the transition back to the normal CLI flow. The `waitForKeypress("Continue to query")` that currently exists at the end of `loadOrPromptArtifact` SHALL be removed.

#### Scenario: Identity artifact generation succeeds
- **WHEN** `generateArtifact` in `artifact.ts` completes `saveArtifact` and is about to return the artifact
- **THEN** the system outputs a padded console block with the colored title "Agent Identity Completed"
- **THEN** the block contains a table with rows for "Credential", "Encrypted Cred", and "Credential Proof" showing the respective data
- **THEN** the alternate screen waits for keypress, then returns to the normal CLI flow without a second `waitForKeypress`

#### Scenario: Identity artifact generation fails partially (proof fails but partial artifact saved)
- **WHEN** `generateArtifact` completes but `proveIdentity` had failed (proofResult.proof is empty)
- **THEN** the system still outputs the block with "Credential" and "Encrypted Cred" rows populated, and "Credential Proof" showing "⚠ Partial — proof generation failed"

### Requirement: Display Successful Payment State
The demo CLI SHALL display a highlighted alternate screen after the first payment succeeds, at the boundary of Phase 6 (Attestation Verification). The title SHALL be "Proof of Solvency Submitted, Payment Completed" rendered with a prominent background color and horizontal/vertical padding.

The data SHALL be presented as a formatted table with the following rows:

| Label | Value |
|---|---|
| Condition | A human-readable string: `role="purchaser", spendLimit=$10.00, price=$0.01 → OK` (formatted from `env.maxSpend` and the payment amount) |
| Witness | The `CircuitWitness` object produced by calling `witness(gate, artifact.commitOutput)` from `@trust402/roles`, displayed as a key-value table |
| Proof | The `ProveOutput` (role proof) obtained via an `onProofResult` callback from `wrapFetchWithProof`, serialized as JSON (truncated to 120 chars if longer) |
| Content | The `summaryJson` (pretty-printed JSON of the first payment's `ApiResponse`) |

The Witness data SHALL be obtained by importing `witness` from `@trust402/roles` and calling it directly with the same `gate` and `artifact.commitOutput` used by the payment pipeline. This is possible because `witness` is a pure, synchronous, exported function.

The Proof data SHALL be obtained by adding an optional `onProofResult` callback parameter to `wrapFetchWithProof` (in `@trust402/protocol`), which is invoked with the `ProveRoleResult` after successful proof generation. The demo CLI SHALL register a callback that stores the result for later display.

The alternate screen SHALL end with a `waitForKeypress` prompt. The `waitForKeypress("Continue to second payment")` that currently exists after Phase 6 attestation SHALL be removed.

#### Scenario: First payment succeeds
- **WHEN** the first payment ($0.01) completes successfully and Phase 6 (Attestation) begins
- **THEN** the system outputs a padded console block with the colored title "Proof of Solvency Submitted, Payment Completed"
- **THEN** the block contains a table with "Condition" showing the passing constraint, "Witness" showing the circuit witness fields, "Proof" showing the role proof output, and "Content" showing the response JSON
- **THEN** the alternate screen waits for keypress, then returns to the normal CLI flow without a second `waitForKeypress`

#### Scenario: First payment fails
- **WHEN** the first payment fails
- **THEN** the system does NOT display this state block (only the existing error message is shown)
- **THEN** the `waitForKeypress("Continue to second payment")` remains in place (no alternate screen to replace it)

### Requirement: Display Failed Payment State
The demo CLI SHALL display a highlighted alternate screen after the second payment fails due to budget enforcement, immediately before the Phase 8 summary. The title SHALL be "Proof Invalid, Payment Rejected" rendered with a prominent background color and horizontal/vertical padding.

The data SHALL be presented as a formatted table with the following rows:

| Label | Value |
|---|---|
| Condition | A human-readable string: `role="purchaser", spendLimit=$10.00, price=$500.00 → NG` (formatted from `env.maxSpend` and the attempted payment amount) |
| Witness | The `CircuitWitness` object produced by calling `witness(gate, artifact.commitOutput)` from `@trust402/roles`, displayed as a key-value table |
| Proof | The string `"Failed"` (since the role proof circuit rejects the over-budget witness) |
| Content | The string `"-"` (no content was obtained) |

The Witness data SHALL be obtained by the same mechanism as the successful payment: calling `witness(gate, artifact.commitOutput)` directly. Even though the proof fails, the witness itself can still be constructed because `witness` is a pure function that does not validate circuit constraints.

The alternate screen SHALL end with a `waitForKeypress` prompt. The `waitForKeypress("Continue to transaction summary")` that currently exists after Phase 7 budget enforcement SHALL be removed.

#### Scenario: Second payment fails budget enforcement
- **WHEN** the second payment ($500) is rejected because the price exceeds the spend limit
- **THEN** the system outputs a padded console block with the colored title "Proof Invalid, Payment Rejected"
- **THEN** the block contains a table with "Condition" showing the failing constraint, "Witness" showing the circuit witness fields, "Proof" showing "Failed", and "Content" showing "-"
- **THEN** the alternate screen waits for keypress, then returns to the normal CLI flow without a second `waitForKeypress`

#### Scenario: Second payment unexpectedly succeeds (MAX_SPEND too high)
- **WHEN** the second payment succeeds because MAX_SPEND is >= $500.00
- **THEN** the system does NOT display this failure state block (the existing warning message is sufficient)
- **THEN** the `waitForKeypress("Continue to transaction summary")` remains in place (no alternate screen to replace it)

### Requirement: State Change Block Formatting

All highlighted state change blocks SHALL use consistent formatting:

- the screen SHALL be fullscreen;
- the title SHALL be rendered in a 60-column magenta title bar, centered, in
  white bold;
- the table SHALL use rounded light borders, bold labels, fit to the terminal
  width, and wrap long content;
- large string values (proofs, JSON objects) SHALL be truncated to 700
  characters with a `…` suffix;
- JSON keys in truncated values SHALL be dimmed;
- the screen SHALL end with `<prompt> — Press Enter or 'q' to continue`, using
  the default prompt `Press Enter to continue` when none is supplied;
- the screen SHALL be dismissed with Enter or `q`.

#### Scenario: Consistent formatting across all state blocks

- **WHEN** any state block is displayed
- **THEN** it uses the 60-column magenta title bar, the rounded table, and the
  Enter/`q` prompt

#### Scenario: Long values are truncated

- **WHEN** a value exceeds 700 characters
- **THEN** it is truncated to 700 characters plus `…`

#### Scenario: Table wraps at the terminal width

- **WHEN** the terminal is narrower than the content
- **THEN** the table wraps content instead of overflowing

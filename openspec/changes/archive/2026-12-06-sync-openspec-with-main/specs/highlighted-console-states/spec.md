## MODIFIED Requirements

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

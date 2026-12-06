## Purpose

Defines the terminal presentation primitives used to pace the interactive demos: pauses, typewriter output, consent prompts, and spinners.

## Requirements

### Requirement: Keypress-gated pause

The system SHALL provide a `waitForKeypress` function that displays
`<prompt> — Press Enter to continue` and resolves when the user presses Enter.
The prompt text SHALL be configurable.

The function SHALL install a SIGINT handler that writes a newline and exits with
code 130. It SHALL be used at demo phase boundaries and before the summary's
blockchain-event section.

#### Scenario: User presses Enter

- **WHEN** `waitForKeypress("Continue to AI reasoning")` is called
- **THEN** it displays `Continue to AI reasoning — Press Enter to continue` and
  resolves after Enter

#### Scenario: Non-Enter input does not advance

- **WHEN** the user types a character other than Enter
- **THEN** the function continues waiting

#### Scenario: Ctrl-C exits cleanly

- **WHEN** the user presses Ctrl-C during a pause
- **THEN** the process writes a newline and exits with code 130

### Requirement: Typewriter text streaming
The system SHALL provide a `typewriter` function that displays text one character at a time with a configurable delay between characters. The default delay SHALL be approximately 100ms (0.1s) per character.

#### Scenario: Text streams character by character
- **WHEN** `typewriter("Hello World")` is called with default 100ms delay
- **THEN** each character of "Hello World" appears on stdout one by one, with approximately 100ms between each character

#### Scenario: Custom delay
- **WHEN** `typewriter("Fast text", { delay: 50 })` is called
- **THEN** each character appears with approximately 50ms delay between characters

### Requirement: Async spinner

The system SHALL provide an `asyncSpinner(label, operation, done?)` function that
displays a Braille spinner at 80 ms per frame while `operation` runs.

When `operation` resolves, the spinner SHALL stop and print a final line using
the optional `done` callback's `{ text, ok }`: `✓` when `ok` is true (or the
callback is absent) and `!` when false. When `operation` rejects, the spinner
SHALL print `✗ <label>` and re-reject.

#### Scenario: Success with a completion line

- **WHEN** the operation resolves and `done` returns `{ text, ok: true }`
- **THEN** the spinner ends with `✓ <text>`

#### Scenario: Warning completion

- **WHEN** the operation resolves and `done` returns `{ text, ok: false }`
- **THEN** the spinner ends with `! <text>`

#### Scenario: Operation error

- **WHEN** the operation rejects
- **THEN** the spinner ends with `✗ <label>` and the rejection is propagated

### Requirement: Consent prompt

The system SHALL provide `askYesNo(prompt)` and `parseYesNo(answer)`.

`askYesNo` SHALL display `<prompt> [y/N]` and resolve to a boolean.
`parseYesNo` SHALL trim and lowercase the answer and SHALL treat only `y` and
`yes` as affirmative; an empty answer or anything else SHALL be negative.

#### Scenario: Explicit yes

- **WHEN** the user answers `Y`, `y`, `yes`, or `YES`
- **THEN** `askYesNo` resolves to true

#### Scenario: Default no

- **WHEN** the user presses Enter without typing, or answers `n`, `no`, or any
  other text
- **THEN** `askYesNo` resolves to false

#### Scenario: Consent is separate from pacing

- **WHEN** a demo asks for consent
- **THEN** it uses `askYesNo` rather than the Enter-only `waitForKeypress`

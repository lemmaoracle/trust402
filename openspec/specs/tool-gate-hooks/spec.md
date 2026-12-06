## Purpose

Defines the pre-tool swap gate, the approval ledger, and the Claude Code and OpenCode adapters that carry an approved intent to the signer gate.

## Requirements

### Requirement: Pre-tool swap gate core

The system SHALL provide `createSwapToolGate(options)` in `@trust402/protocol`,
returning a `SwapToolGate` with `matches(tool)` and
`evaluateSwapToolCall({ tool, args })`.

The evaluator SHALL run this pipeline for a matching tool:

1. parse the tool args into a stated trade;
2. quote the stated trade, fixing the USD value and minimum output;
3. normalize the swap intent with the quote's values;
4. call `onIntentReady(intent, intentHash)` when configured;
5. generate the swap proof;
6. verify the proof against the finalized intent and hash;
7. record the exact intent, proof, nonce, and `tradeId` in the approval ledger.

Chain ID, TTL, slippage, and the per-trade USD ceiling SHALL come from
`options.defaults`, never from the tool args. The default chain ID SHALL be
`1301`, the default TTL 120 seconds, and the default slippage 0.5 (0.5%).

The default tool matcher SHALL require a `swap` token in the tool name so a
read-only quote tool is skipped. The default parser SHALL accept the common
field spellings `sellToken`/`tokenIn`/`inputToken`/`fromToken`/`token_in`,
`buyToken`/`tokenOut`/`outputToken`/`toToken`/`token_out`, and
`amountInMax`/`amountIn`/`amount`/`sellAmount`/`inputAmount`, and SHALL default
the recipient to the agent's own wallet.

The decision SHALL be one of:

- `{ allow: true, skipped: true }` — not a swap tool;
- `{ allow: true, skipped: false, intent, intentHash, nonce }` — approved;
- `{ allow: false, code, reason }` — refused.

The refusal codes SHALL be `INVALID_TOOL_ARGS`, `QUOTE_FAILED`, `PROOF_FAILED`,
`PROOF_REJECTED`, `INTENT_REPLAYED`, `APPROVAL_RECORD_FAILED`, and `GATE_FAILED`.
When the prover returns a different intent hash than the one it was given, the
decision SHALL be `PROOF_FAILED`.

The evaluator SHALL NOT pre-deny based on USD, expiry, recipient, or the
cumulative budget. An over-limit trade SHALL reach the prover and fail on the
circuit constraint, producing `PROOF_FAILED`.

#### Scenario: Non-swap tool is skipped

- **WHEN** a tool named `mcp__uniswap__quote` is evaluated
- **THEN** the decision is `{ allow: true, skipped: true }` and no quote or
  proof is attempted

#### Scenario: Swap tool is approved and recorded

- **WHEN** a swap tool is evaluated, the quote succeeds, the proof verifies, and
  the ledger records the approval
- **THEN** the decision is `allow: true` with the intent, intent hash, and nonce

#### Scenario: Over-limit trade fails at the prover

- **WHEN** the stated trade is above the per-trade ceiling
- **THEN** the hook does not pre-deny on USD; the prover fails the circuit
  constraint and the decision is `PROOF_FAILED`

#### Scenario: Malformed tool args

- **WHEN** a required token or amount field is missing
- **THEN** the decision is `INVALID_TOOL_ARGS` and no quote is attempted

#### Scenario: Quote failure

- **WHEN** the quote call rejects
- **THEN** the decision is `QUOTE_FAILED` and no proof is attempted

#### Scenario: Proof bound to another intent

- **WHEN** the prover returns an intent hash different from the finalized
  intent
- **THEN** the decision is `PROOF_FAILED`

#### Scenario: Verifier rejects the proof

- **WHEN** the verifier returns `ok: false`
- **THEN** the decision is `PROOF_REJECTED` with the verifier's reason

#### Scenario: Duplicate exact intent

- **WHEN** the ledger already holds the same salted intent hash
- **THEN** the decision is `INTENT_REPLAYED`

#### Scenario: Policy fields cannot be raised from args

- **WHEN** the tool args contain a chain ID, TTL, slippage, or USD ceiling
- **THEN** the default parser ignores them and uses `options.defaults`

### Requirement: Pre-tool approval ledger

The system SHALL define `SwapToolApproval` with `intentHash`, `intentId`,
`tradeId`, `intent`, `proof`, `nonce`, `usdAmount`, `tool`, `recordedAt`, and
`uses`.

`SwapToolApprovalLedger` SHALL provide:

- `record(approval)` — `false` when the exact intent hash already exists;
- `lookup(intentHash)` — the approval for that exact salted hash;
- `lookupByIntentId(intentId)` — the newest match by `recordedAt`;
- `lookupByTradeId(tradeId)` — the newest match by `recordedAt`;
- `use(intentHash, maxSignatures)` — increment and allow while `uses` is below
  the cap;
- `consume(intentHash)` — remove the approval.

An in-memory implementation SHALL be provided for tests. A file-backed
implementation SHALL store the same shape under `{ "approvals": { ... } }`,
create its directory with mode `0700`, write files with mode `0600`, and write
through a temporary file plus rename.

The file ledger is demo-grade: read-modify-write is not locked across processes,
so callers SHALL use one gate per agent or replace the store with a database
when concurrent hook processes can race.

#### Scenario: Newest approval wins for a repeated trade

- **WHEN** two approvals share a `tradeId` but have different `recordedAt`
  values
- **THEN** `lookupByTradeId` returns the newer approval

#### Scenario: Duplicate exact intent is not recorded

- **WHEN** an approval with the same salted intent hash already exists
- **THEN** `record` returns `false` and leaves the stored approval unchanged

#### Scenario: Signature cap is enforced

- **WHEN** `use` is called more times than `maxSignatures` for one approval
- **THEN** it returns `false` after the cap is reached

#### Scenario: File ledger permissions

- **WHEN** the file ledger creates its directory and file
- **THEN** the directory mode is `0700` and the file mode is `0600`

#### Scenario: Newest approval survives a process restart

- **WHEN** a file-backed ledger is reopened
- **THEN** the exact intent, proof, nonce, and use count are still available

### Requirement: Claude Code PreToolUse adapter

The system SHALL provide `handlePreToolUse(input, evaluate)` and
`runClaudeCodeHook({ rawInput, evaluate })` in `@trust402/tool-gate`.

`handlePreToolUse` SHALL read `tool_name` and `tool_input` from the event and
SHALL return `undefined` when the decision is `allow`, so the harness keeps its
normal permission flow. When the decision is `deny`, it SHALL return the
documented `hookSpecificOutput` object with `hookEventName: "PreToolUse"`,
`permissionDecision: "deny"`, and
`permissionDecisionReason: "trust402 <CODE>: <reason>"`. A missing `tool_name`
SHALL be denied.

`runClaudeCodeHook` SHALL parse the stdin JSON as an object. Invalid JSON, a
non-object event, or a gate crash SHALL exit with code `2` and write the error
to stderr, blocking the call. The CLI SHALL also exit `2` when the config is
missing. An allowed or skipped call SHALL exit `0` and print nothing.

The CLI SHALL read `TRUST402_TOOL_GATE_CONFIG`, load the gate, evaluate the
event, and exit as soon as stdout and stderr have drained so a gate that leaves a
timer or socket open cannot hold the harness.

#### Scenario: Denied swap prints the deny JSON

- **WHEN** the gate refuses a swap call
- **THEN** the hook prints `permissionDecision: "deny"` with the code and reason
  and exits `0`

#### Scenario: Allowed swap prints nothing

- **WHEN** the gate allows a swap call
- **THEN** the hook prints nothing and exits `0`

#### Scenario: Missing tool name

- **WHEN** the event has no `tool_name`
- **THEN** the hook denies with a missing-tool-name reason

#### Scenario: Invalid stdin JSON

- **WHEN** stdin is not valid JSON
- **THEN** the hook exits `2` and writes the parse error to stderr

#### Scenario: Missing config

- **WHEN** `TRUST402_TOOL_GATE_CONFIG` is unset or empty
- **THEN** the CLI exits `2` with a message that the variable is required

#### Scenario: Gate crash fails closed

- **WHEN** the evaluator rejects or throws
- **THEN** the hook exits `2` with the error on stderr

#### Scenario: Hook exits after its decision

- **WHEN** the gate config leaves an open socket or timer
- **THEN** the CLI still exits after writing its decision

### Requirement: Tool-gate config loading

The system SHALL provide `loadToolGateConfig(specifier, baseUrl)` in
`@trust402/tool-gate`. The module SHALL export the gate as `default`, `gate`, or
`swapToolGate`; a function export MAY return the gate or a promise for it.

A bare package specifier SHALL resolve through Node. A specifier starting with
`.`, `/`, or `file:` SHALL resolve against `baseUrl`. A resolved value that does
not expose `evaluateSwapToolCall` SHALL reject with a configuration error.

#### Scenario: Default export is a gate

- **WHEN** the config module default-exports a gate object
- **THEN** `loadToolGateConfig` resolves to that gate

#### Scenario: Factory export is called

- **WHEN** the config exports a function that returns a gate
- **THEN** `loadToolGateConfig` calls it and resolves to the returned gate

#### Scenario: Invalid config export

- **WHEN** the module exports an object without `evaluateSwapToolCall`
- **THEN** `loadToolGateConfig` rejects with a configuration error

#### Scenario: Relative path resolves against the base URL

- **WHEN** the specifier starts with `.` and a `baseUrl` is supplied
- **THEN** the module is imported relative to that base URL

### Requirement: OpenCode plugin adapter

The system SHALL provide `createOpenCodePlugin(gate)` in
`@trust402/tool-gate`. The returned plugin factory SHALL expose
`tool.execute.before(input, output)`, call
`gate.evaluateSwapToolCall({ tool: input.tool, args: output.args })`, resolve
normally when the decision is `allow`, and reject with
`trust402 <CODE>: <reason>` when the decision is `deny`.

#### Scenario: Allowed OpenCode tool call

- **WHEN** the gate allows the tool call
- **THEN** the hook resolves and the harness runs the tool

#### Scenario: Denied OpenCode tool call

- **WHEN** the gate refuses the tool call
- **THEN** the hook rejects with the code and reason, stopping the tool

#### Scenario: Non-swap OpenCode tool call

- **WHEN** the tool name does not match the swap matcher
- **THEN** the hook resolves and the harness keeps its normal flow

### Requirement: Hook trust boundary and signer seam

The pre-tool hook SHALL BE the proof checkpoint and the signer gate SHALL BE the
enforcement boundary.

The hook SHALL store the exact intent (including its salt), the proof, the nonce,
and a coarse `tradeId`. The signing tool SHALL look up the newest approval by
`tradeId`, use that exact intent, re-verify the stored proof, re-check the USD
value from a fresh quote, and pass the replay/budget guards before signing.

The wallet key SHALL stay inside the gated tool and SHALL NOT be available to
the hook. The gate config and approval ledger SHALL be kept outside the
agent-writable project because they are trusted policy inputs. The file
permissions reduce accidental exposure but do not create a hard boundary against
a same-user agent; a separate user or process is required for that.

#### Scenario: Hook approval is re-verified before signing

- **WHEN** the signer finds an approval by `tradeId`
- **THEN** it uses the approved intent's exact salt and hash, re-verifies the
  stored proof, and refuses when any check fails

#### Scenario: No hook approval

- **WHEN** the signer finds no approval for the trade
- **THEN** it fails closed and produces no signature

#### Scenario: Hook never holds the key

- **WHEN** the pre-tool gate evaluates a call
- **THEN** it receives tool args and gate configuration only, never the wallet
  private key

#### Scenario: Same-user agent can tamper with the ledger

- **WHEN** an agent has unrestricted filesystem access as the same user
- **THEN** the file ledger is not a hard boundary; the signer gate's proof,
  recipient, USD, and replay checks remain the backstop

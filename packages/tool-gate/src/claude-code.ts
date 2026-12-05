/**
 * Claude Code `PreToolUse` adapter.
 *
 * The hook reads the event JSON from stdin, calls the shared
 * `evaluateSwapToolCall`, and — only when the gate refuses — prints the
 * documented `hookSpecificOutput.permissionDecision: "deny"` JSON. Allowed or
 * non-swap calls print nothing, so the harness keeps its normal permission flow.
 *
 * Exit code 2 (used by the CLI for a malformed event, a missing config, or a
 * gate crash) also blocks the call and feeds stderr back to Claude: the hook
 * fails closed.
 */
import type {
  SwapToolCall,
  SwapToolGateDecision,
} from "@trust402/protocol";

export type SwapToolEvaluator = (
  call: SwapToolCall,
) => Promise<SwapToolGateDecision>;

export type ClaudeCodePreToolUseInput = Readonly<{
  tool_name?: string;
  tool_input?: unknown;
  [key: string]: unknown;
}>;

export type ClaudeCodePreToolUseOutput = Readonly<{
  hookSpecificOutput: Readonly<{
    hookEventName: "PreToolUse";
    permissionDecision: "deny";
    permissionDecisionReason: string;
  }>;
}>;

export type ClaudeCodeHookResult = Readonly<{
  exitCode: 0 | 2;
  stdout: string;
  stderr: string;
}>;

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const asArgs = (value: unknown): Readonly<Record<string, unknown>> =>
  isRecord(value) ? value : {};

const denyOutput = (reason: string): ClaudeCodePreToolUseOutput => ({
  hookSpecificOutput: {
    hookEventName: "PreToolUse",
    permissionDecision: "deny",
    permissionDecisionReason: reason,
  },
});

/**
 * Map an event plus an evaluator to the Claude Code hook output. `undefined`
 * means "no decision" — the call is not a gated swap, or the gate approved it.
 */
export const handlePreToolUse = (
  input: ClaudeCodePreToolUseInput,
  evaluate: SwapToolEvaluator,
): Promise<ClaudeCodePreToolUseOutput | undefined> =>
  input.tool_name === undefined
    ? Promise.resolve(
        denyOutput("trust402: hook input is missing tool_name"),
      )
    : evaluate({
        tool: input.tool_name,
        args: asArgs(input.tool_input),
      }).then((decision) =>
        decision.allow
          ? undefined
          : denyOutput(`trust402 ${decision.code}: ${decision.reason}`),
      );

type ParsedInput =
  | Readonly<{ ok: true; value: ClaudeCodePreToolUseInput }>
  | Readonly<{ ok: false; error: string }>;

/*
 * stdin is an external boundary: parse failures become a fail-closed exit 2
 * rather than an unhandled rejection.
 */
/* eslint-disable functional/no-try-statements */
const parseInput = (raw: string): ParsedInput => {
  try {
    const value: unknown = JSON.parse(raw);
    return isRecord(value)
      ? { ok: true, value }
      : { ok: false, error: "trust402: hook input is not a JSON object" };
  } catch (error: unknown) {
    return {
      ok: false,
      error: `trust402: invalid hook JSON: ${messageOf(error)}`,
    };
  }
};
/* eslint-enable functional/no-try-statements */

const pass = (stdout: string): ClaudeCodeHookResult => ({
  exitCode: 0,
  stdout,
  stderr: "",
});

const block = (stderr: string): ClaudeCodeHookResult => ({
  exitCode: 2,
  stdout: "",
  stderr,
});

/**
 * Full stdin→stdout pipeline, kept pure for tests: parse the event, evaluate,
 * and return the exit code plus streams the CLI should write.
 */
export const runClaudeCodeHook = (
  options: Readonly<{
    rawInput: string;
    evaluate: SwapToolEvaluator;
  }>,
): Promise<ClaudeCodeHookResult> => {
  const parsed = parseInput(options.rawInput);
  return parsed.ok
    ? handlePreToolUse(parsed.value, options.evaluate).then(
        (output) =>
          pass(output === undefined ? "" : JSON.stringify(output)),
        (error: unknown) => block(`trust402: ${messageOf(error)}`),
      )
    : Promise.resolve(block(parsed.error));
};

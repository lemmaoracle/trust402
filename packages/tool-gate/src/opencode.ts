/**
 * OpenCode `tool.execute.before` adapter.
 *
 * OpenCode projects can load `.opencode/plugins/*.ts`. A plugin returns hooks;
 * throwing (or rejecting) from `tool.execute.before` stops the tool call. This
 * adapter calls the shared `evaluateSwapToolCall` and rejects with the gate's
 * code and reason when the call is not allowed.
 */
import type {
  SwapToolGate,
  SwapToolGateDecision,
} from "@trust402/protocol";

export type OpenCodeToolExecuteBeforeInput = Readonly<{
  tool: string;
  sessionID?: string;
  callID?: string;
}>;

export type OpenCodeToolExecuteBeforeOutput = Readonly<{
  args?: unknown;
}>;

export type OpenCodePluginHooks = Readonly<{
  "tool.execute.before": (
    input: OpenCodeToolExecuteBeforeInput,
    output: OpenCodeToolExecuteBeforeOutput,
  ) => Promise<void>;
}>;

export type OpenCodePlugin = (context: unknown) => Promise<OpenCodePluginHooks>;

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const asArgs = (value: unknown): Readonly<Record<string, unknown>> =>
  isRecord(value) ? value : {};

/**
 * Build an OpenCode plugin from a pre-tool gate. The plugin is stateless; the
 * gate's approval ledger carries the approval to the signer gate.
 */
export const createOpenCodePlugin = (
  gate: Pick<SwapToolGate, "evaluateSwapToolCall">,
): OpenCodePlugin => (_context) =>
  Promise.resolve({
    "tool.execute.before": (input, output) =>
      gate
        .evaluateSwapToolCall({
          tool: input.tool,
          args: asArgs(output.args),
        })
        .then((decision: SwapToolGateDecision) =>
          decision.allow
            ? undefined
            : Promise.reject(
                new Error(`trust402 ${decision.code}: ${decision.reason}`),
              ),
        ),
  });

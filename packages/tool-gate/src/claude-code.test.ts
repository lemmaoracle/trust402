import { describe, expect, it, vi } from "vitest";
import type { SwapToolGateDecision } from "@trust402/protocol";
import {
  handlePreToolUse,
  runClaudeCodeHook,
} from "./claude-code.js";

const deny: SwapToolGateDecision = {
  allow: false,
  code: "PROOF_FAILED",
  reason: "Assert Failed: attemptedSpend <= maxSpend",
};

const allow: SwapToolGateDecision = {
  allow: true,
  skipped: false,
  intent: {} as never,
  intentHash: `0x${"1".repeat(64)}`,
  nonce: "0xnonce",
};

const skipped: SwapToolGateDecision = { allow: true, skipped: true };

describe("handlePreToolUse", () => {
  it("denies with the documented hookSpecificOutput shape and the gate reason", async () => {
    const evaluate = vi.fn(() => Promise.resolve(deny));
    const output = await handlePreToolUse(
      {
        tool_name: "mcp__uniswap__swap",
        tool_input: { tokenIn: "0x1", tokenOut: "0x2", amount: "1" },
      },
      evaluate,
    );

    expect(evaluate).toHaveBeenCalledWith({
      tool: "mcp__uniswap__swap",
      args: { tokenIn: "0x1", tokenOut: "0x2", amount: "1" },
    });
    expect(output).toEqual({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason:
          "trust402 PROOF_FAILED: Assert Failed: attemptedSpend <= maxSpend",
      },
    });
  });

  it("prints nothing when the gate approves the swap", async () => {
    const output = await handlePreToolUse(
      { tool_name: "uniswap.swap", tool_input: {} },
      () => Promise.resolve(allow),
    );
    expect(output).toBeUndefined();
  });

  it("prints nothing for a tool the gate skips", async () => {
    const output = await handlePreToolUse(
      { tool_name: "Bash", tool_input: { command: "ls" } },
      () => Promise.resolve(skipped),
    );
    expect(output).toBeUndefined();
  });

  it("denies when the event has no tool_name", async () => {
    const output = await handlePreToolUse(
      { tool_input: {} },
      () => Promise.resolve(skipped),
    );
    expect(output?.hookSpecificOutput.permissionDecision).toBe("deny");
    expect(output?.hookSpecificOutput.permissionDecisionReason).toContain(
      "tool_name",
    );
  });

  it("treats a non-object tool_input as empty args", async () => {
    const evaluate = vi.fn(() => Promise.resolve(skipped));
    await handlePreToolUse(
      { tool_name: "uniswap.swap", tool_input: "not-an-object" },
      evaluate,
    );
    expect(evaluate).toHaveBeenCalledWith({ tool: "uniswap.swap", args: {} });
  });
});

describe("runClaudeCodeHook", () => {
  it("returns exit 0 and the deny JSON on a refusal", async () => {
    const result = await runClaudeCodeHook({
      rawInput: JSON.stringify({
        tool_name: "uniswap.swap",
        tool_input: { amount: "1" },
      }),
      evaluate: () => Promise.resolve(deny),
    });

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe("");
    expect(JSON.parse(result.stdout)).toMatchObject({
      hookSpecificOutput: { permissionDecision: "deny" },
    });
  });

  it("returns exit 0 with no stdout when the call is allowed", async () => {
    const result = await runClaudeCodeHook({
      rawInput: JSON.stringify({ tool_name: "uniswap.swap", tool_input: {} }),
      evaluate: () => Promise.resolve(allow),
    });

    expect(result).toEqual({ exitCode: 0, stdout: "", stderr: "" });
  });

  it("returns exit 2 on invalid stdin JSON", async () => {
    const result = await runClaudeCodeHook({
      rawInput: "{not-json",
      evaluate: () => Promise.resolve(allow),
    });

    expect(result.exitCode).toBe(2);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("invalid hook JSON");
  });

  it("returns exit 2 when the evaluator throws", async () => {
    const result = await runClaudeCodeHook({
      rawInput: JSON.stringify({ tool_name: "uniswap.swap", tool_input: {} }),
      evaluate: () => Promise.reject(new Error("gate crashed")),
    });

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("gate crashed");
  });
});

import { describe, expect, it, vi } from "vitest";
import type { SwapToolGateDecision } from "@trust402/protocol";
import { createOpenCodePlugin } from "./opencode.js";

const deny: SwapToolGateDecision = {
  allow: false,
  code: "PROOF_REJECTED",
  reason: "credential not registered",
};

const allow: SwapToolGateDecision = {
  allow: true,
  skipped: false,
  intent: {} as never,
  intentHash: `0x${"1".repeat(64)}`,
  nonce: "0xnonce",
};

const skipped: SwapToolGateDecision = { allow: true, skipped: true };

const hooksFor = async (evaluate: (call: unknown) => Promise<SwapToolGateDecision>) =>
  (await createOpenCodePlugin({ evaluateSwapToolCall: evaluate })({}))[
    "tool.execute.before"
  ];

describe("createOpenCodePlugin", () => {
  it("rejects with the gate code and reason when the call is refused", async () => {
    const evaluate = vi.fn(() => Promise.resolve(deny));
    const before = await hooksFor(evaluate);

    await expect(
      before(
        { tool: "mcp__uniswap__swap", sessionID: "s1", callID: "c1" },
        { args: { amount: "1" } },
      ),
    ).rejects.toThrow("trust402 PROOF_REJECTED: credential not registered");
    expect(evaluate).toHaveBeenCalledWith({
      tool: "mcp__uniswap__swap",
      args: { amount: "1" },
    });
  });

  it("resolves when the gate approves the call", async () => {
    const before = await hooksFor(() => Promise.resolve(allow));
    await expect(
      before({ tool: "uniswap.swap" }, { args: { amount: "1" } }),
    ).resolves.toBeUndefined();
  });

  it("resolves when the gate skips a non-swap tool", async () => {
    const before = await hooksFor(() => Promise.resolve(skipped));
    await expect(
      before({ tool: "Bash" }, { args: { command: "ls" } }),
    ).resolves.toBeUndefined();
  });

  it("treats missing args as an empty object", async () => {
    const evaluate = vi.fn(() => Promise.resolve(skipped));
    const before = await hooksFor(evaluate);
    await before({ tool: "uniswap.swap" }, {});
    expect(evaluate).toHaveBeenCalledWith({
      tool: "uniswap.swap",
      args: {},
    });
  });
});

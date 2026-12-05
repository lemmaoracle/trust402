import { describe, expect, it, vi } from "vitest";
import {
  createInMemoryLedger,
  createSwapToolGate,
  utcDayWindow,
  type SwapToolGateOptions,
} from "./index.js";
import { swapTradeId, type SwapIntent } from "./swap-intent.js";
import { swapIntentId } from "./wrap-signer-with-proof.js";
import { createInMemoryApprovalLedger } from "./tool-approval.js";

const WETH = "0x4200000000000000000000000000000000000006";
const USDC = "0x31d0220469e10c4E71834a79b1f276d740d3768F";
const AGENT = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
const OTHER = "0x0000000000000000000000000000000000000001";
const NOW_SEC = 1_700_000_000;
const NOW_MS = NOW_SEC * 1000;

const defaults = {
  agent: AGENT,
  usdLimit: "5000",
  chainId: 1301,
  ttlSeconds: 60,
  salt: () => "0x07",
  nonce: () => "0xnonce",
};

const swapArgs = {
  tokenIn: WETH,
  tokenOut: USDC,
  amount: "1000",
};

const createGate = (overrides: Partial<SwapToolGateOptions> = {}) => {
  const approvals = overrides.approvals ?? createInMemoryApprovalLedger();
  const quote = vi.fn(() =>
    Promise.resolve({ usdAmount: "800", minAmountOut: "7900000" }),
  );
  const prove = vi.fn(
    (_intent: SwapIntent, intentHash: `0x${string}`) =>
      Promise.resolve({ intentHash }),
  );
  const verify = vi.fn(() => Promise.resolve({ ok: true }));
  const options: SwapToolGateOptions = {
    defaults,
    quote,
    prove,
    verify,
    approvals,
    now: () => NOW_MS,
    ...overrides,
  };
  return {
    gate: createSwapToolGate(options),
    approvals,
    quote,
    prove,
    verify,
    options,
  };
};

describe("createSwapToolGate", () => {
  it("skips tools that are not swaps without touching the pipeline", async () => {
    const { gate, quote, prove, verify } = createGate();
    const decision = await gate.evaluateSwapToolCall({
      tool: "Bash",
      args: {},
    });
    expect(decision).toEqual({ allow: true, skipped: true });
    expect(quote).not.toHaveBeenCalled();
    expect(prove).not.toHaveBeenCalled();
    expect(verify).not.toHaveBeenCalled();
  });

  it("skips a non-swap Uniswap read tool instead of minting a swap approval", async () => {
    const { gate, quote, prove } = createGate();
    const decision = await gate.evaluateSwapToolCall({
      tool: "mcp__uniswap__quote",
      args: swapArgs,
    });
    expect(decision).toEqual({ allow: true, skipped: true });
    expect(quote).not.toHaveBeenCalled();
    expect(prove).not.toHaveBeenCalled();
  });

  it("allows an in-limit swap, records the intent hash and nonce, and returns the hash", async () => {
    const { gate, approvals, prove } = createGate();
    const decision = await gate.evaluateSwapToolCall({
      tool: "mcp__uniswap__swap",
      args: swapArgs,
    });

    expect(decision.allow).toBe(true);
    if (!decision.allow || decision.skipped) {
      throw new Error("expected an approved swap");
    }
    expect(decision.intentHash).toMatch(/^0x[0-9a-f]{64}$/);
    expect(decision.nonce).toBe("0xnonce");
    expect(prove).toHaveBeenCalledWith(
      expect.objectContaining({ usdAmount: "800" }),
      decision.intentHash,
    );

    const stored = await approvals.lookup(decision.intentHash);
    expect(stored).toBeDefined();
    expect(stored?.nonce).toBe("0xnonce");
    expect(stored?.usdAmount).toBe("800");
    expect(stored?.tool).toBe("mcp__uniswap__swap");
    expect(stored?.intentId).toBe(swapIntentId(decision.intent));
    expect(stored?.tradeId).toBe(swapTradeId(decision.intent));
    expect(stored?.uses).toBe(0);
    expect(await approvals.lookupByIntentId(stored!.intentId)).toEqual(stored);
    expect(await approvals.lookupByTradeId(stored!.tradeId)).toEqual(stored);
  });

  it("refuses a trade over the per-trade USD ceiling before proving", async () => {
    const { gate, prove, verify } = createGate({
      quote: () =>
        Promise.resolve({ usdAmount: "6200", minAmountOut: "7900000" }),
    });
    const decision = await gate.evaluateSwapToolCall({
      tool: "uniswap.swap",
      args: swapArgs,
    });

    expect(decision).toMatchObject({
      allow: false,
      code: "USD_LIMIT_EXCEEDED",
    });
    expect(prove).not.toHaveBeenCalled();
    expect(verify).not.toHaveBeenCalled();
  });

  it("refuses a recipient other than the agent's wallet before quoting", async () => {
    const { gate, quote } = createGate();
    const decision = await gate.evaluateSwapToolCall({
      tool: "uniswap_swap",
      args: { ...swapArgs, recipient: OTHER },
    });

    expect(decision).toMatchObject({
      allow: false,
      code: "RECIPIENT_NOT_AGENT",
    });
    expect(quote).not.toHaveBeenCalled();
  });

  it("turns malformed tool args into a refusal", async () => {
    const { gate, quote } = createGate();
    const decision = await gate.evaluateSwapToolCall({
      tool: "mcp__uniswap__swap",
      args: { tokenIn: WETH },
    });

    expect(decision).toMatchObject({
      allow: false,
      code: "INVALID_TOOL_ARGS",
    });
    expect(quote).not.toHaveBeenCalled();
  });

  it("refuses when the quote cannot be obtained", async () => {
    const { gate, prove } = createGate({
      quote: () => Promise.reject(new Error("no route")),
    });
    const decision = await gate.evaluateSwapToolCall({
      tool: "uniswap.swap",
      args: swapArgs,
    });

    expect(decision).toMatchObject({ allow: false, code: "QUOTE_FAILED" });
    expect(prove).not.toHaveBeenCalled();
  });

  it("refuses when the prover fails", async () => {
    const { gate, verify } = createGate({
      prove: () => Promise.reject(new Error("prover unavailable")),
    });
    const decision = await gate.evaluateSwapToolCall({
      tool: "uniswap.swap",
      args: swapArgs,
    });

    expect(decision).toMatchObject({ allow: false, code: "PROOF_FAILED" });
    expect(verify).not.toHaveBeenCalled();
  });

  it("refuses when the prover binds a different intent hash", async () => {
    const { gate } = createGate({
      prove: () => Promise.resolve({ intentHash: `0x${"0".repeat(64)}` }),
    });
    const decision = await gate.evaluateSwapToolCall({
      tool: "uniswap.swap",
      args: swapArgs,
    });

    expect(decision).toMatchObject({ allow: false, code: "PROOF_FAILED" });
  });

  it("refuses when proof verification rejects", async () => {
    const record = vi.fn(createInMemoryApprovalLedger().record);
    const approvals = {
      ...createInMemoryApprovalLedger(),
      record,
    };
    const { gate } = createGate({
      approvals,
      verify: () =>
        Promise.resolve({ ok: false, reason: "credential not registered" }),
    });
    const decision = await gate.evaluateSwapToolCall({
      tool: "uniswap.swap",
      args: swapArgs,
    });

    expect(decision).toMatchObject({
      allow: false,
      code: "PROOF_REJECTED",
      reason: "credential not registered",
    });
    expect(record).not.toHaveBeenCalled();
  });

  it("refuses the same exact intent twice (approval replay)", async () => {
    const { gate } = createGate();
    const first = await gate.evaluateSwapToolCall({
      tool: "uniswap.swap",
      args: swapArgs,
    });
    const second = await gate.evaluateSwapToolCall({
      tool: "uniswap.swap",
      args: swapArgs,
    });

    expect(first.allow).toBe(true);
    expect(second).toMatchObject({
      allow: false,
      code: "INTENT_REPLAYED",
    });
  });

  it("refuses when the read-only cumulative budget would be exceeded", async () => {
    const ledger = createInMemoryLedger();
    await ledger.record(
      { agent: AGENT, window: utcDayWindow(NOW_SEC) },
      4600,
    );
    const { gate, prove } = createGate({
      budget: { ledger, agent: AGENT, dailyLimitCents: 5000 },
    });
    const decision = await gate.evaluateSwapToolCall({
      tool: "uniswap.swap",
      args: swapArgs,
    });

    expect(decision).toMatchObject({
      allow: false,
      code: "CUMULATIVE_LIMIT_EXCEEDED",
    });
    expect(prove).not.toHaveBeenCalled();
  });

  it("allows when the cumulative budget still fits", async () => {
    const ledger = createInMemoryLedger();
    await ledger.record(
      { agent: AGENT, window: utcDayWindow(NOW_SEC) },
      4000,
    );
    const { gate } = createGate({
      budget: { ledger, agent: AGENT, dailyLimitCents: 5000 },
    });
    const decision = await gate.evaluateSwapToolCall({
      tool: "uniswap.swap",
      args: swapArgs,
    });

    expect(decision.allow).toBe(true);
  });

  it("does not let tool args raise the USD ceiling or extend the TTL", async () => {
    const { gate } = createGate({
      quote: () =>
        Promise.resolve({ usdAmount: "6200", minAmountOut: "7900000" }),
    });
    const overLimit = await gate.evaluateSwapToolCall({
      tool: "uniswap.swap",
      args: { ...swapArgs, usdLimit: "999999", ttlSeconds: 99999 },
    });
    expect(overLimit).toMatchObject({
      allow: false,
      code: "USD_LIMIT_EXCEEDED",
    });

    const { gate: inLimitGate } = createGate();
    const allowed = await inLimitGate.evaluateSwapToolCall({
      tool: "uniswap.swap",
      args: { ...swapArgs, ttlSeconds: 99999, chainId: 8453 },
    });
    if (!allowed.allow || allowed.skipped) {
      throw new Error("expected an approved swap");
    }
    expect(allowed.intent.validUntil).toBe(NOW_SEC + 60);
    expect(allowed.intent.deadline).toBe(NOW_SEC + 60);
    expect(allowed.intent.chainId).toBe(1301);
  });

  it("refuses a quote whose own validity has already expired", async () => {
    const { gate, prove } = createGate({
      quote: () =>
        Promise.resolve({
          usdAmount: "800",
          minAmountOut: "7900000",
          validUntil: NOW_SEC - 1,
          deadline: NOW_SEC + 60,
        }),
    });
    const decision = await gate.evaluateSwapToolCall({
      tool: "uniswap.swap",
      args: swapArgs,
    });
    expect(decision).toMatchObject({ allow: false, code: "INTENT_EXPIRED" });
    expect(prove).not.toHaveBeenCalled();
  });

  it("uses the quote's validity when supplied and a proof-friendly default TTL otherwise", async () => {
    const { gate } = createGate({
      quote: () =>
        Promise.resolve({
          usdAmount: "800",
          minAmountOut: "7900000",
          validUntil: NOW_SEC + 15,
          deadline: NOW_SEC + 20,
        }),
    });
    const decision = await gate.evaluateSwapToolCall({
      tool: "uniswap.swap",
      args: swapArgs,
    });
    if (!decision.allow || decision.skipped) {
      throw new Error("expected an approved swap");
    }
    expect(decision.intent.validUntil).toBe(NOW_SEC + 15);
    expect(decision.intent.deadline).toBe(NOW_SEC + 20);

    const { gate: defaultTtlGate } = createGate({
      defaults: { ...defaults, ttlSeconds: undefined },
    });
    const fallback = await defaultTtlGate.evaluateSwapToolCall({
      tool: "uniswap.swap",
      args: swapArgs,
    });
    if (!fallback.allow || fallback.skipped) {
      throw new Error("expected an approved swap");
    }
    expect(fallback.intent.validUntil).toBe(NOW_SEC + 120);
    expect(fallback.intent.deadline).toBe(NOW_SEC + 120);
  });

  it("accepts the field aliases a Uniswap-style MCP tool may use", async () => {
    const { gate } = createGate();
    const decision = await gate.evaluateSwapToolCall({
      tool: "mcp__uniswap__swap",
      args: {
        sellToken: WETH,
        buyToken: USDC,
        amountIn: "1000",
      },
    });

    expect(decision.allow).toBe(true);
  });
});

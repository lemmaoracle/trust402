import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createInMemoryApprovalLedger,
  hashSwapIntent,
  type IdentityArtifact,
} from "@trust402/protocol";
import { createDemoPreToolGate } from "./pre-tool.js";

const mocks = vi.hoisted(() => ({
  quote: vi.fn(),
  proveSwap: vi.fn(),
  verifyProof: vi.fn(),
}));

vi.mock("./trading-api.js", () => ({
  quote: mocks.quote,
  quoteOutput: (q: { quote: { output: { amount: string } } }) =>
    q.quote.output.amount,
}));

vi.mock("./verify.js", () => ({
  proveSwap: mocks.proveSwap,
  verifySwapProofPublic: mocks.verifyProof,
}));

const AGENT = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
const WETH = "0x4200000000000000000000000000000000000006";
const USDC = "0x31d0220469e10c4E71834a79b1f276d740d3768F";

const quoteBody = (amount: string) => ({
  routing: "CLASSIC",
  quote: {
    output: {
      amount,
      token: USDC,
      recipient: AGENT,
      minimumAmount: amount,
    },
  },
});

const artifact = {
  commitOutput: {
    normalized: {
      identity: { agentId: "agent" },
      financial: { spendLimit: "5000" },
      lifecycle: { issuedAt: "0", expiresAt: "0", revoked: "false" },
    },
    root: "1",
    salt: "1",
    sectionHashes: {},
  },
  identityProof: { proof: "x", inputs: [] },
  docHash: "doc",
  credential: {},
} as unknown as IdentityArtifact;

const setup = (quoteAmount: string, onIntentReady?: () => void) => {
  mocks.quote.mockResolvedValue(quoteBody(quoteAmount));
  const approvals = createInMemoryApprovalLedger();
  const submitProof = vi.fn(() =>
    Promise.resolve({ status: "verified", verificationId: "vrf_1" }),
  );
  const gate = createDemoPreToolGate({
    cfg: { apiKey: "x", chainId: 1301 },
    account: AGENT,
    artifact,
    gate: { role: "purchaser", maxSpend: 5000 },
    lemmaClient: {} as never,
    approvals,
    submitProof,
    onIntentReady,
  });
  return { gate, approvals, submitProof };
};

beforeEach(() => {
  mocks.quote.mockReset();
  mocks.proveSwap.mockReset();
  mocks.verifyProof.mockReset();
  mocks.verifyProof.mockReturnValue({ ok: true });
});

describe("demo pre-tool gate", () => {
  it("records the exact intent and proof for the signer", async () => {
    const order: string[] = [];
    mocks.proveSwap.mockImplementation(
      async (
        _options: unknown,
        intent: Readonly<{ usdAmount: string }>,
      ) => {
        order.push("prove");
        return {
          intentHash: hashSwapIntent(intent as never),
          proof: { proof: "proof", inputs: ["1"] },
        };
      },
    );
    const onIntentReady = vi.fn(() => {
      order.push("card");
    });
    const { gate, approvals, submitProof } = setup("8100000", onIntentReady);

    const decision = await gate.evaluateSwapToolCall({
      tool: "mcp__uniswap__swap",
      args: { tokenIn: WETH, tokenOut: USDC, amount: "270000000000000" },
    });

    expect(decision.allow).toBe(true);
    if (!decision.allow || decision.skipped) {
      throw new Error("expected approval");
    }
    const approval = await approvals.lookup(decision.intentHash);
    expect(approval?.proof).toEqual({ proof: "proof", inputs: ["1"] });
    expect(submitProof).toHaveBeenCalledWith({ proof: "proof", inputs: ["1"] });
    await expect(gate.proofSubmission()).resolves.toEqual({
      status: "verified",
      verificationId: "vrf_1",
    });
    expect(order).toEqual(["card", "prove"]);
    expect(mocks.verifyProof).toHaveBeenCalledWith(
      expect.objectContaining({ gate: { role: "purchaser", maxSpend: 5000 } }),
      expect.objectContaining({ usdAmount: "810" }),
      decision.intentHash,
      { proof: "proof", inputs: ["1"] },
    );
  });

  it("turns an over-limit circuit failure into PROOF_FAILED without an approval", async () => {
    mocks.proveSwap.mockRejectedValue(
      new Error("Assert Failed: attemptedSpend <= maxSpend"),
    );
    const { gate, approvals, submitProof } = setup("62000000");

    const decision = await gate.evaluateSwapToolCall({
      tool: "mcp__uniswap__swap",
      args: { tokenIn: WETH, tokenOut: USDC, amount: "2100000000000000" },
    });

    expect(decision).toMatchObject({
      allow: false,
      code: "PROOF_FAILED",
    });
    expect(mocks.verifyProof).not.toHaveBeenCalled();
    expect(submitProof).not.toHaveBeenCalled();
    expect(await approvals.lookupByTradeId("0x00")).toBeUndefined();
  });
});

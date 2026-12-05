import { describe, it, expect } from "vitest";
import { createInMemoryApprovalLedger } from "@trust402/protocol";
import type { IdentityArtifact } from "@trust402/protocol";
import { runGatedSwap } from "./runner.js";

const WETH = "0x4200000000000000000000000000000000000006";
const USDC = "0x31d0220469e10c4E71834a79b1f276d740d3768F";
const NOW = 1_700_000_000;

describe("runGatedSwap pre-tool approval guard", () => {
  it("refuses to quote or sign without an approval from the pre-tool gate", async () => {
    const run = await runGatedSwap(
      {
        cfg: { apiKey: "k", chainId: 1301 },
        privateKey:
          "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
        rpcUrl: "http://127.0.0.1:1",
        artifact: { commitOutput: {} } as IdentityArtifact,
        gate: { role: "purchaser", maxSpend: 5000 },
        ledger: {
          spent: () => Promise.resolve(0),
          record: () => Promise.resolve(),
        },
        approvals: createInMemoryApprovalLedger(),
        verify: () => ({ ok: true }),
        now: () => NOW * 1000,
      },
      { sellToken: WETH, buyToken: USDC, amountIn: "1", slippage: 0.5 },
    );

    expect(run).toMatchObject({
      ok: false,
      stage: "gate",
      reason: "PRE_TOOL_APPROVAL_MISSING",
    });
  });
});

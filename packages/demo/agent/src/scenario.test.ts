import { describe, it, expect } from "vitest";
import {
  refusalMessage,
  renderInference,
  renderProposal,
  renderStop,
  detergentScenario,
  softenerScenario,
} from "./scenario.js";

describe("scenario v2.1", () => {
  it("proposes the detergent restock under the ceiling", () => {
    const s = detergentScenario();
    expect(s.buyUsdCents).toBe(800);
    expect(renderProposal(s.title)).toContain("Shall I order it?");
  });

  it("the softener multipack is over the $50 ceiling", () => {
    expect(softenerScenario().buyUsdCents).toBe(6200);
  });

  it("states the conversion, not a raw swap order", () => {
    expect(renderInference(800, "WETH", "USDC")).toContain("treasury WETH to USDC");
  });

  it("shows a refusal message that asks back", () => {
    expect(refusalMessage("USD_LIMIT_EXCEEDED")).toContain("No valid proof can be formed");
    expect(refusalMessage("UNSATISFIABLE_WITNESS")).toContain("No valid proof can be formed");
    expect(refusalMessage("USD_LIMIT_EXCEEDED")).toContain("Raise the limit, or order just one?");
    expect(refusalMessage("USD_MISMATCH")).toContain("Raise the limit");
    expect(refusalMessage("INTENT_REPLAYED")).toContain("already signed once");
  });

  it("renders signed and refused stops distinctly", () => {
    expect(renderStop({ kind: "signed", txHash: "0xabcdef", intentHash: "0x1", swapUsd: "800" })).toContain("signed");
    expect(renderStop({ kind: "refused", code: "USD_MISMATCH", message: "moved" })).toContain("refused");
  });
});

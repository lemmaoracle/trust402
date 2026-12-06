import { afterEach, describe, expect, it, vi } from "vitest";
import {
  runSwapScenario,
  type ExecutedSwap,
  type ScenarioBalances,
  type ScenarioDeps,
} from "./swap-scenario.js";

const TX_HASH = `0x${"d".repeat(64)}`;
const INPUT = {
  capCents: 5000,
  allowedPayTo: "restock-store.eth (ENS)",
  spendUsd: 810,
  overCents: 6200,
} as const;

const BALANCES: ScenarioBalances = {
  weth: "0.0050",
  usd: "$150.00",
  usdc: "20.00",
};

const tradeFor = (
  usdCents: number,
  _options?: Readonly<{ showCard?: boolean }>,
): Promise<ExecutedSwap> =>
  Promise.resolve(
    usdCents >= INPUT.capCents
      ? {
          ok: false,
          reason: "USD_LIMIT_EXCEEDED",
          intentHash: "0xover",
          usdAmount: String(usdCents),
          quoteOut: "62.00 USDC",
          recipient: "0xagent",
          validUntil: 1_700_000_030,
        }
      : {
          ok: true,
          txHash: TX_HASH,
          vrfId: "vrf_test",
          intentHash: "0xsuccess",
          usdAmount: String(usdCents),
          quoteOut: "8.10 USDC",
          recipient: "0xagent",
          validUntil: 1_700_000_030,
        },
  );

const makeDeps = (answers: ReadonlyArray<boolean>) => {
  const nextAnswer = { value: 0 };
  const hold = vi.fn(() => Promise.resolve());
  const confirm = vi.fn((_prompt: string) => {
    const answer = answers[nextAnswer.value] ?? true;
    nextAnswer.value += 1;
    return Promise.resolve(answer);
  });
  const trade = vi.fn(tradeFor);
  const showSettlement = vi.fn(() => Promise.resolve());
  const deps: ScenarioDeps = {
    balances: () => Promise.resolve(BALANCES),
    trade,
    hold,
    confirm,
    showSettlement,
  };
  return { deps, hold, confirm, trade, showSettlement };
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("runSwapScenario consent flow", () => {
  it("uses the injected hold at every milestone and both consent prompts", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const { deps, hold, confirm, trade, showSettlement } = makeDeps([true, true]);

    const result = await runSwapScenario(deps, "dry", INPUT);

    expect(hold).toHaveBeenCalledTimes(7);
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(confirm.mock.calls.map(([prompt]) => prompt)).toEqual([
      "Order the detergent?",
      "Order the fabric softener multipack?",
    ]);
    expect(trade.mock.calls.map(([cents]) => cents)).toEqual([810, 6200]);
    expect(trade.mock.calls.map(([, options]) => options?.showCard)).toEqual([
      true,
      false,
    ]);
    expect(showSettlement).toHaveBeenCalledTimes(1);
    expect(showSettlement).toHaveBeenCalledWith("vrf_test");
    expect(result).toEqual({
      successUsd: 810,
      refusedCents: 6200,
      declined: false,
      txHash: TX_HASH,
    });
    const output = log.mock.calls.flat().join("\n");
    expect(output.match(/> yes/g)).toHaveLength(2);
    expect(output).toContain("PROOF CANNOT BE FORMED — Nothing Signed");
  }, 15_000);

  it("closes gently when the user declines the first purchase", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const { deps, confirm, trade, showSettlement } = makeDeps([false]);

    const result = await runSwapScenario(deps, "dry", INPUT);

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(trade).not.toHaveBeenCalled();
    expect(showSettlement).not.toHaveBeenCalled();
    expect(result).toEqual({ successUsd: 0, declined: true });
    const output = log.mock.calls.flat().join("\n");
    expect(output).toContain("> no");
    expect(output).toContain("Understood");
    expect(output).not.toContain("PROOF CANNOT BE FORMED — Nothing Signed");
  }, 15_000);

  it("does not run the over-cap trade when the user declines the second basket", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const { deps, confirm, trade, showSettlement } = makeDeps([true, false]);

    const result = await runSwapScenario(deps, "dry", INPUT);

    expect(confirm).toHaveBeenCalledTimes(2);
    expect(trade).toHaveBeenCalledTimes(1);
    expect(trade).toHaveBeenCalledWith(810, { showCard: true });
    expect(showSettlement).toHaveBeenCalledWith("vrf_test");
    expect(result).toEqual({
      successUsd: 810,
      declined: true,
      txHash: TX_HASH,
    });
    const output = log.mock.calls.flat().join("\n");
    expect(output).toContain("> no");
    expect(output).toContain("Understood");
    expect(output).not.toContain("PROOF CANNOT BE FORMED — Nothing Signed");
  }, 15_000);
});

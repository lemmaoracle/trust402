import { describe, it, expect, vi } from "vitest";
import { runGatedSwap } from "./runner.js";
import type { IdentityArtifact } from "@trust402/protocol";

const WETH = "0x4200000000000000000000000000000000000006";
const USDC = "0x31d0220469e10c4E71834a79b1f276d740d3768F";
const AGENT = "0x6C91105A1cAA44dB2Fba5cC3B731231a6ccD17ff";
const NOW = 1_700_000_000;

const quoteBody = (output: string) => ({
  routing: "CLASSIC",
  quote: {
    output: { amount: output, token: USDC, recipient: AGENT, minimumAmount: output },
  },
});

// The ceiling guard runs right after the intent is built, before any prove or
// signature, so an over-mandate trade never reaches the prover.
describe("runGatedSwap ceiling guard", () => {
  it("refuses a quote over the mandate before proving", async () => {
    const proveIntent = vi.fn(() =>
      Promise.resolve({ intentHash: `0x${"00".repeat(32)}` as `0x${string}` }),
    );
    const fakeFetch = (() =>
      Promise.resolve(
        new Response(JSON.stringify(quoteBody("62000000")), { status: 200 }),
      )) as unknown as typeof fetch;

    const run = await runGatedSwap(
      {
        cfg: { apiKey: "k", chainId: 1301, fetch: fakeFetch },
        privateKey:
          "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
        rpcUrl: "http://127.0.0.1:1",
        artifact: { commitOutput: {} } as IdentityArtifact,
        gate: { role: "purchaser", maxSpend: 5000 },
        ledger: {
          spent: () => Promise.resolve(0),
          record: () => Promise.resolve(),
        },
        proveIntent,
        verify: () => ({ ok: true }),
        quoteOutputFor: () => undefined,
        now: () => NOW * 1000,
      },
      { sellToken: WETH, buyToken: USDC, amountIn: "1", slippage: 0.5 },
    );

    expect(run).toMatchObject({
      ok: false,
      stage: "gate",
      reason: "USD_LIMIT_EXCEEDED",
    });
    expect(proveIntent).not.toHaveBeenCalled();
  });

  it("reaches the prover when the demo opts into an over-limit attempt", async () => {
    const proveIntent = vi.fn(() =>
      Promise.reject(new Error("Assert Failed: attemptedSpend <= maxSpend")),
    );
    const fakeFetch = (() =>
      Promise.resolve(
        new Response(JSON.stringify(quoteBody("62000000")), { status: 200 }),
      )) as unknown as typeof fetch;

    const run = await runGatedSwap(
      {
        cfg: { apiKey: "k", chainId: 1301, fetch: fakeFetch },
        privateKey:
          "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
        rpcUrl: "http://127.0.0.1:1",
        artifact: { commitOutput: {} } as IdentityArtifact,
        gate: { role: "purchaser", maxSpend: 5000 },
        ledger: {
          spent: () => Promise.resolve(0),
          record: () => Promise.resolve(),
        },
        proveIntent,
        verify: () => ({ ok: true }),
        quoteOutputFor: () => undefined,
        attemptOverLimitProof: true,
        now: () => NOW * 1000,
      },
      { sellToken: WETH, buyToken: USDC, amountIn: "1", slippage: 0.5 },
    );

    expect(proveIntent).toHaveBeenCalledOnce();
    expect(run).toMatchObject({
      ok: false,
      stage: "gate",
      reason: "proof failed: Assert Failed: attemptedSpend <= maxSpend",
    });
  });
});

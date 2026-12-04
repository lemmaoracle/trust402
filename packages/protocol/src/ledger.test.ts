import { describe, it, expect, vi } from "vitest";
import { normalizeSwapIntent, hashSwapIntent } from "./swap-intent.js";
import {
  createInMemoryLedger,
  cumulativeGuard,
  wrapSignerWithProof,
  type GateableSigner,
  type WrapSignerWithProofOptions,
} from "./wrap-signer-with-proof.js";
import type { Signer } from "./pay-fetch.js";

const WETH = "0x4200000000000000000000000000000000000006";
const USDC = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";
const AGENT = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
const NOW = 1_700_000_000;
const COMMITMENT = `0x${"ab".repeat(32)}` as const;

const makeIntent = (usdAmount = "800") =>
  normalizeSwapIntent({
    chainId: 84532,
    sellToken: WETH,
    buyToken: USDC,
    amountInMax: "2500000000000000",
    minAmountOut: "7900000",
    recipient: AGENT,
    validUntil: NOW + 600,
    deadline: NOW + 600,
    usdAmount,
    usdLimit: "5000",
    salt: "9",
  });

const RPC: Signer["provider"] = {
  request: () => Promise.reject(new Error("not used")),
};

const makeInner = () => {
  const signTypedData = vi.fn(() => Promise.resolve("0xsig"));
  const inner: GateableSigner = {
    address: AGENT,
    provider: RPC,
    signTypedData,
  };
  return { inner, signTypedData };
};

const params = { domain: {}, types: {}, primaryType: "PermitSingle", message: {} };

const makeGate = (
  intent = makeIntent(),
  overrides: Partial<WrapSignerWithProofOptions> = {},
): WrapSignerWithProofOptions => ({
  resolveIntent: () =>
    Promise.resolve({ intent, provenIntentHash: hashSwapIntent(intent) }),
  verify: () => Promise.resolve({ ok: true as const }),
  now: () => NOW * 1000,
  ...overrides,
});

describe("registered commitment pin (C1)", () => {
  it("signs when the proof commitment is registered", async () => {
    const { inner } = makeInner();
    const gated = wrapSignerWithProof(
      inner,
      makeGate(makeIntent(), {
        registeredCommitment: COMMITMENT,
        commitmentOf: () => Promise.resolve(COMMITMENT),
      }),
    );
    await expect(gated.signTypedData?.(params)).resolves.toBe("0xsig");
  });

  it("refuses a self-issued commitment", async () => {
    const { inner, signTypedData } = makeInner();
    const gated = wrapSignerWithProof(
      inner,
      makeGate(makeIntent(), {
        registeredCommitment: COMMITMENT,
        commitmentOf: () => Promise.resolve(`0x${"cd".repeat(32)}` as `0x${string}`),
      }),
    );
    await expect(gated.signTypedData?.(params)).rejects.toMatchObject({
      code: "UNREGISTERED_CREDENTIAL",
    });
    expect(signTypedData).not.toHaveBeenCalled();
  });
});

describe("cumulative budget (B3)", () => {
  it("records spend and refuses when the run-rate would exceed the ceiling", async () => {
    const ledger = createInMemoryLedger();
    const guard = cumulativeGuard(ledger, {
      agent: AGENT,
      dailyLimitCents: 900,
      now: () => NOW,
    });
    const hash = hashSwapIntent(makeIntent());

    const first = await guard({
      intentId: hash,
      intentHash: hash,
      usdAmount: 800,
      nowSec: NOW,
    });
    expect(first).toBe(true);
    expect(await ledger.spent({ agent: AGENT, window: "day:2023-11-14" })).toBe(
      800,
    );

    const second = guard({
      intentId: hash,
      intentHash: hash,
      usdAmount: 200,
      nowSec: NOW,
    });
    await expect(second).rejects.toMatchObject({
      code: "CUMULATIVE_LIMIT_EXCEEDED",
    });
  });

  it("lets the whole gateway sign a trade inside the running budget", async () => {
    const { inner } = makeInner();
    const ledger = createInMemoryLedger();
    const gated = wrapSignerWithProof(
      inner,
      makeGate(makeIntent(), {
        replayGuard: cumulativeGuard(ledger, {
          agent: AGENT,
          dailyLimitCents: 900,
          now: () => NOW,
        }),
      }),
    );
    await expect(gated.signTypedData?.(params)).resolves.toBe("0xsig");
  });
});

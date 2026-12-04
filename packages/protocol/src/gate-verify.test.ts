import { describe, it, expect, vi } from "vitest";
import { normalizeSwapIntent, hashSwapIntent } from "./swap-intent.js";
import {
  swapIntentId,
  wrapSignerWithProof,
  type GateableSigner,
  type WrapSignerWithProofOptions,
} from "./wrap-signer-with-proof.js";
import type { Signer } from "./pay-fetch.js";

const WETH = "0x4200000000000000000000000000000000000006";
const USDC = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";
const AGENT = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
const NOW = 1_700_000_000;

const makeIntent = (
  overrides: Partial<Parameters<typeof normalizeSwapIntent>[0]> = {},
) =>
  normalizeSwapIntent({
    chainId: 84532,
    sellToken: WETH,
    buyToken: USDC,
    amountInMax: "2500000000000000",
    minAmountOut: "7900000",
    recipient: AGENT,
    validUntil: NOW + 600,
    deadline: NOW + 600,
    usdAmount: "800",
    usdLimit: "5000",
    salt: "9",
    ...overrides,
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

const typedParams = {
  domain: { name: "Permit2" },
  types: {},
  primaryType: "PermitSingle",
  message: {},
};

const makeGate = (
  overrides: Partial<WrapSignerWithProofOptions> = {},
  intent = makeIntent(),
) => {
  const verify = vi.fn(() => Promise.resolve({ ok: true as const }));
  const options: WrapSignerWithProofOptions = {
    resolveIntent: () =>
      Promise.resolve({ intent, provenIntentHash: hashSwapIntent(intent) }),
    verify,
    now: () => NOW * 1000,
    ...overrides,
  };
  return { options, verify };
};

describe("swap intent gate — verify pipeline", () => {
  it("signs when verify, confirmUsd and replayGuard all pass", async () => {
    const { inner, signTypedData } = makeInner();
    const confirmUsd = vi.fn(() => Promise.resolve({ ok: true as const }));
    const replayGuard = vi.fn(() => Promise.resolve(true));
    const { options, verify } = makeGate({ confirmUsd, replayGuard });
    const gated = wrapSignerWithProof(inner, options);

    await expect(gated.signTypedData?.(typedParams)).resolves.toBe("0xsig");
    expect(verify).toHaveBeenCalledOnce();
    expect(confirmUsd).toHaveBeenCalledOnce();
    expect(replayGuard).toHaveBeenCalledOnce();
    expect(signTypedData).toHaveBeenCalledOnce();
  });

  it("passes the USD amount to confirmUsd (B4: re-check the quote conversion)", async () => {
    const { inner } = makeInner();
    const confirmUsd = vi.fn(() => Promise.resolve({ ok: true as const }));
    const { options } = makeGate({ confirmUsd });
    const gated = wrapSignerWithProof(inner, options);

    await gated.signTypedData?.(typedParams);
    expect(confirmUsd).toHaveBeenCalledWith(
      expect.objectContaining({ usdAmount: "800" }),
    );
  });

  it("refuses when confirmUsd reports a USD mismatch", async () => {
    const { inner, signTypedData } = makeInner();
    const { options } = makeGate({
      confirmUsd: () => Promise.resolve({ ok: false, reason: "quote moved" }),
    });
    const gated = wrapSignerWithProof(inner, options);

    await expect(gated.signTypedData?.(typedParams)).rejects.toMatchObject({
      code: "USD_MISMATCH",
    });
    expect(signTypedData).not.toHaveBeenCalled();
  });

  it("refuses a replayed intent (B3: one-time use)", async () => {
    const { inner, signTypedData } = makeInner();
    const { options } = makeGate({ replayGuard: () => Promise.resolve(false) });
    const gated = wrapSignerWithProof(inner, options);

    await expect(gated.signTypedData?.(typedParams)).rejects.toMatchObject({
      code: "INTENT_REPLAYED",
    });
    expect(signTypedData).not.toHaveBeenCalled();
  });

  it("does not call confirmUsd/replayGuard when the proof is rejected", async () => {
    const { inner } = makeInner();
    const confirmUsd = vi.fn(() => Promise.resolve({ ok: true as const }));
    const replayGuard = vi.fn(() => Promise.resolve(true));
    const { options } = makeGate({
      confirmUsd,
      replayGuard,
      verify: () => Promise.resolve({ ok: false, reason: "x" }),
    });
    const gated = wrapSignerWithProof(inner, options);

    await expect(gated.signTypedData?.(typedParams)).rejects.toMatchObject({
      code: "PROOF_REJECTED",
    });
    expect(confirmUsd).not.toHaveBeenCalled();
    expect(replayGuard).not.toHaveBeenCalled();
  });
});

describe("swapIntentId", () => {
  it("is stable across a new salt", () => {
    expect(swapIntentId(makeIntent({ salt: "1" }))).toBe(
      swapIntentId(makeIntent({ salt: "2" })),
    );
  });

  it("differs for a different trade", () => {
    expect(swapIntentId(makeIntent())).not.toBe(
      swapIntentId(makeIntent({ usdAmount: "801" })),
    );
  });
});

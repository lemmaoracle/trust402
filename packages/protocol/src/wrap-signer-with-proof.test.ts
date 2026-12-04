import { describe, it, expect, vi } from "vitest";
import { normalizeSwapIntent, hashSwapIntent } from "./swap-intent.js";
import {
  wrapSignerWithProof,
  type GateableSigner,
  type WrapSignerWithProofOptions,
} from "./wrap-signer-with-proof.js";
import type { Signer } from "./pay-fetch.js";

const WETH = "0x4200000000000000000000000000000000000006";
const USDC = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";
const AGENT = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
const NOW = 1_700_000_000;

const makeIntent = (overrides: Partial<Parameters<typeof normalizeSwapIntent>[0]> = {}) =>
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
    ...overrides,
  });

const RPC: Signer["provider"] = {
  request: () => Promise.reject(new Error("not used")),
};

const makeInner = () => {
  const signTypedData = vi.fn(() => Promise.resolve("0xsig"));
  const signTransaction = vi.fn(() => Promise.resolve("0xtxsigned"));
  const inner: GateableSigner = {
    address: AGENT,
    provider: RPC,
    signTypedData,
    signTransaction,
  };
  return { inner, signTypedData, signTransaction };
};

const typedParams = {
  domain: { name: "Permit2" },
  types: {},
  primaryType: "PermitSingle",
  message: {},
};

const makeOptions = (
  intent = makeIntent(),
  overrides: Partial<WrapSignerWithProofOptions> = {},
) => {
  const verify = vi.fn(() =>
    Promise.resolve({ ok: true as const }),
  );
  const options: WrapSignerWithProofOptions = {
    resolveIntent: () =>
      Promise.resolve({ intent, provenIntentHash: hashSwapIntent(intent) }),
    verify,
    now: () => NOW * 1000,
    ...overrides,
  };
  return { options, verify };
};

describe("wrapSignerWithProof — success path", () => {
  it("signs typed data after the gate passes", async () => {
    const { inner, signTypedData } = makeInner();
    const { options, verify } = makeOptions();
    const gated = wrapSignerWithProof(inner, options);

    const sig = await gated.signTypedData?.(typedParams);

    expect(sig).toBe("0xsig");
    expect(verify).toHaveBeenCalledOnce();
    expect(signTypedData).toHaveBeenCalledOnce();
  });

  it("signs a transaction after the gate passes", async () => {
    const { inner, signTransaction } = makeInner();
    const { options } = makeOptions();
    const gated = wrapSignerWithProof(inner, options);

    const signed = await gated.signTransaction({ to: "0x" as const });

    expect(signed).toBe("0xtxsigned");
    expect(signTransaction).toHaveBeenCalledOnce();
  });

  it("reports the onProofResult hook with intent hash", async () => {
    const onProofResult = vi.fn();
    const intent = makeIntent();
    const { inner } = makeInner();
    const { options } = makeOptions(intent, { onProofResult });
    const gated = wrapSignerWithProof(inner, options);

    await gated.signTypedData?.(typedParams);

    expect(onProofResult).toHaveBeenCalledWith(
      expect.objectContaining({ intentHash: hashSwapIntent(intent) }),
    );
  });
});

describe("wrapSignerWithProof — fail-close", () => {
  it("refuses when the proof is rejected", async () => {
    const { inner, signTypedData, signTransaction } = makeInner();
    const { options } = makeOptions(makeIntent(), {
      verify: () => Promise.resolve({ ok: false, reason: "limit" }),
    });
    const gated = wrapSignerWithProof(inner, options);

    await expect(gated.signTypedData?.(typedParams)).rejects.toMatchObject({
      code: "PROOF_REJECTED",
    });
    await expect(gated.signTransaction({})).rejects.toMatchObject({
      name: "SwapGateError",
      code: "PROOF_REJECTED",
    });
    expect(signTypedData).not.toHaveBeenCalled();
    expect(signTransaction).not.toHaveBeenCalled();
  });

  it("refuses when the signing request does not match the proven intent", async () => {
    const proven = makeIntent({ usdAmount: "800" });
    const actual = makeIntent({ usdAmount: "900" });
    const { inner, signTypedData } = makeInner();
    const { options, verify } = makeOptions(proven, {
      resolveIntent: () =>
        Promise.resolve({
          intent: actual,
          provenIntentHash: hashSwapIntent(proven),
        }),
    });
    const gated = wrapSignerWithProof(inner, options);

    await expect(gated.signTypedData?.(typedParams)).rejects.toMatchObject({
      code: "INTENT_MISMATCH",
    });
    expect(verify).not.toHaveBeenCalled();
    expect(signTypedData).not.toHaveBeenCalled();
  });

  it("refuses an expired intent", async () => {
    const intent = makeIntent({ validUntil: NOW - 1, deadline: NOW - 1 });
    const { inner, signTypedData } = makeInner();
    const { options } = makeOptions(intent);
    const gated = wrapSignerWithProof(inner, options);

    await expect(gated.signTypedData?.(typedParams)).rejects.toMatchObject({
      code: "INTENT_EXPIRED",
    });
    expect(signTypedData).not.toHaveBeenCalled();
  });

  it("refuses when the recipient is not the agent", async () => {
    const intent = makeIntent({
      recipient: "0x0000000000000000000000000000000000000002",
    });
    const { inner, signTypedData } = makeInner();
    const { options } = makeOptions(intent);
    const gated = wrapSignerWithProof(inner, options);

    await expect(gated.signTypedData?.(typedParams)).rejects.toMatchObject({
      code: "RECIPIENT_NOT_AGENT",
    });
    expect(signTypedData).not.toHaveBeenCalled();
  });

  it("refuses when usdAmount is over usdLimit", async () => {
    const intent = makeIntent({ usdAmount: "6200", usdLimit: "5000" });
    const { inner, signTypedData } = makeInner();
    const { options } = makeOptions(intent);
    const gated = wrapSignerWithProof(inner, options);

    await expect(gated.signTypedData?.(typedParams)).rejects.toMatchObject({
      code: "USD_LIMIT_EXCEEDED",
    });
    expect(signTypedData).not.toHaveBeenCalled();
  });

  it("refuses a signature with no resolvable swap intent", async () => {
    const { inner, signTypedData } = makeInner();
    const { options } = makeOptions(makeIntent(), {
      resolveIntent: () => Promise.resolve(undefined),
    });
    const gated = wrapSignerWithProof(inner, options);

    await expect(gated.signTypedData?.(typedParams)).rejects.toMatchObject({
      code: "NO_INTENT",
    });
    expect(signTypedData).not.toHaveBeenCalled();
  });
});

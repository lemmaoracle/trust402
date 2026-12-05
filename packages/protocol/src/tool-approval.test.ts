import { describe, expect, it } from "vitest";
import {
  approvedIntentGuard,
  composeReplayGuards,
  createInMemoryApprovalLedger,
  type ApprovedIntentGuardOptions,
  type SwapToolApproval,
} from "./tool-approval.js";
import {
  hashSwapIntent,
  normalizeSwapIntent,
  swapTradeId,
} from "./swap-intent.js";
import {
  swapIntentId,
  wrapSignerWithProof,
} from "./wrap-signer-with-proof.js";

const WETH = "0x4200000000000000000000000000000000000006";
const USDC = "0x31d0220469e10c4E71834a79b1f276d740d3768F";
const AGENT = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
const NOW_SEC = 1_700_000_000;

const intent = normalizeSwapIntent({
  chainId: 1301,
  sellToken: WETH,
  buyToken: USDC,
  amountInMax: "1000",
  minAmountOut: "7900000",
  recipient: AGENT,
  validUntil: NOW_SEC + 600,
  deadline: NOW_SEC + 600,
  usdAmount: "800",
  usdLimit: "5000",
  salt: "0x07",
});

const approval: SwapToolApproval = {
  intentHash: hashSwapIntent(intent),
  intentId: swapIntentId(intent),
  tradeId: swapTradeId(intent),
  intent,
  proof: { proof: "0xproof", inputs: [] },
  nonce: "0xnonce",
  usdAmount: "800",
  tool: "uniswap.swap",
  recordedAt: NOW_SEC,
  uses: 0,
};

const guardInput = {
  intentId: approval.intentId,
  intentHash: approval.intentHash,
  usdAmount: 800,
  nowSec: NOW_SEC,
};

const signerParams = {
  domain: {},
  types: {},
  primaryType: "Test",
  message: {},
};

const signerFor = (
  approvals: ReturnType<typeof createInMemoryApprovalLedger>,
  guardOptions: ApprovedIntentGuardOptions = {},
) =>
  wrapSignerWithProof(
    {
      address: AGENT,
      provider: { request: () => Promise.reject(new Error("rpc not used")) },
      signTypedData: () => Promise.resolve("0xsig"),
      signTransaction: () => Promise.resolve("0xsig"),
    },
    {
      resolveIntent: () =>
        Promise.resolve({
          intent,
          provenIntentHash: hashSwapIntent(intent),
        }),
      verify: () => Promise.resolve({ ok: true }),
      replayGuard: composeReplayGuards([
        approvedIntentGuard(approvals, { now: () => NOW_SEC, ...guardOptions }),
      ]),
      now: () => NOW_SEC * 1000,
    },
  );

describe("createInMemoryApprovalLedger", () => {
  it("records, looks up by hash and intent id, and refuses a duplicate hash", async () => {
    const ledger = createInMemoryApprovalLedger();
    expect(await ledger.record(approval)).toBe(true);
    expect(await ledger.record(approval)).toBe(false);
    expect(await ledger.lookup(approval.intentHash)).toEqual(approval);
    expect(await ledger.lookupByIntentId(approval.intentId)).toEqual(approval);
  });

  it("consume removes the approval and is idempotent on the second call", async () => {
    const ledger = createInMemoryApprovalLedger();
    await ledger.record(approval);
    expect(await ledger.consume(approval.intentHash)).toBe(true);
    expect(await ledger.lookup(approval.intentHash)).toBeUndefined();
    expect(await ledger.lookupByIntentId(approval.intentId)).toBeUndefined();
    expect(await ledger.consume(approval.intentHash)).toBe(false);
  });

  it("finds the newest approval by a quote-independent trade id", async () => {
    const ledger = createInMemoryApprovalLedger();
    const newer: SwapToolApproval = {
      ...approval,
      intentHash: `0x${"3".repeat(64)}`,
      nonce: "0xnewer",
      recordedAt: NOW_SEC + 60,
    };
    await ledger.record(approval);
    await ledger.record(newer);

    const requoted = normalizeSwapIntent({
      ...intent,
      minAmountOut: "8000000",
      validUntil: NOW_SEC + 900,
      deadline: NOW_SEC + 900,
      usdAmount: "850",
      salt: "0x99",
    });
    expect(swapTradeId(requoted)).toBe(approval.tradeId);
    expect(await ledger.lookupByTradeId(swapTradeId(requoted))).toEqual(newer);
    expect(await ledger.lookupByIntentId(approval.intentId)).toEqual(newer);

    await ledger.consume(newer.intentHash);
    expect((await ledger.lookupByTradeId(approval.tradeId))?.intentHash).toBe(
      approval.intentHash,
    );
  });

  it("counts signatures and stops at the requested maximum", async () => {
    const ledger = createInMemoryApprovalLedger();
    await ledger.record(approval);
    expect(await ledger.use(approval.intentHash, 2)).toBe(true);
    expect(await ledger.use(approval.intentHash, 2)).toBe(true);
    expect(await ledger.use(approval.intentHash, 2)).toBe(false);
    expect((await ledger.lookup(approval.intentHash))?.uses).toBe(2);
  });
});

describe("approvedIntentGuard", () => {
  it("accepts an approval with the same intent hash and USD amount", async () => {
    const ledger = createInMemoryApprovalLedger();
    await ledger.record(approval);
    const guard = approvedIntentGuard(ledger, { now: () => NOW_SEC });
    expect(await guard(guardInput)).toBe(true);
  });

  it("refuses when no approval exists", async () => {
    const guard = approvedIntentGuard(createInMemoryApprovalLedger(), {
      now: () => NOW_SEC,
    });
    expect(await guard(guardInput)).toBe(false);
  });

  it("refuses when the approved USD amount differs", async () => {
    const ledger = createInMemoryApprovalLedger();
    await ledger.record({ ...approval, usdAmount: "801" });
    const guard = approvedIntentGuard(ledger, { now: () => NOW_SEC });
    expect(await guard(guardInput)).toBe(false);
  });

  it("refuses an approval past maxAgeSeconds", async () => {
    const ledger = createInMemoryApprovalLedger();
    await ledger.record(approval);
    const guard = approvedIntentGuard(ledger, {
      now: () => NOW_SEC + 301,
      maxAgeSeconds: 300,
    });
    expect(await guard(guardInput)).toBe(false);
  });

  it("consumes the approval when asked", async () => {
    const ledger = createInMemoryApprovalLedger();
    await ledger.record(approval);
    const guard = approvedIntentGuard(ledger, {
      now: () => NOW_SEC,
      consume: true,
    });
    expect(await guard(guardInput)).toBe(true);
    expect(await ledger.lookup(approval.intentHash)).toBeUndefined();
    expect(await guard(guardInput)).toBe(false);
  });

  it("allows only maxSignatures signatures for one approval", async () => {
    const ledger = createInMemoryApprovalLedger();
    await ledger.record(approval);
    const guard = approvedIntentGuard(ledger, {
      now: () => NOW_SEC,
      maxSignatures: 2,
    });
    expect(await guard(guardInput)).toBe(true);
    expect(await guard(guardInput)).toBe(true);
    expect(await guard(guardInput)).toBe(false);
  });
});

describe("composeReplayGuards", () => {
  it("runs guards in order and stops at the first refusal", async () => {
    const calls: string[] = [];
    const first = () => {
      calls.push("first");
      return Promise.resolve(true);
    };
    const second = () => {
      calls.push("second");
      return Promise.resolve(false);
    };
    const third = () => {
      calls.push("third");
      return Promise.resolve(true);
    };
    const composed = composeReplayGuards([first, second, third]);
    expect(await composed(guardInput)).toBe(false);
    expect(calls).toEqual(["first", "second"]);
  });
});

describe("signer-gate seam", () => {
  it("refuses to sign when the pre-tool hook never approved the intent", async () => {
    const signer = signerFor(createInMemoryApprovalLedger());
    await expect(signer.signTypedData!(signerParams)).rejects.toMatchObject({
      code: "INTENT_REPLAYED",
    });
  });

  it("signs with the approved intent hash, then refuses again when consume is on", async () => {
    const approvals = createInMemoryApprovalLedger();
    await approvals.record(approval);
    const signer = signerFor(approvals, { consume: true });

    await expect(signer.signTypedData!(signerParams)).resolves.toBe("0xsig");
    await expect(signer.signTypedData!(signerParams)).rejects.toMatchObject({
      code: "INTENT_REPLAYED",
    });
  });

  it("allows both signatures of a trade when the approval is not consumed", async () => {
    const approvals = createInMemoryApprovalLedger();
    await approvals.record(approval);
    const signer = signerFor(approvals);

    await expect(signer.signTypedData!(signerParams)).resolves.toBe("0xsig");
    await expect(signer.signTypedData!(signerParams)).resolves.toBe("0xsig");
  });

  it("allows Permit2 plus swap but refuses a third signature with maxSignatures 2", async () => {
    const approvals = createInMemoryApprovalLedger();
    await approvals.record(approval);
    const signer = signerFor(approvals, { maxSignatures: 2 });

    await expect(signer.signTypedData!(signerParams)).resolves.toBe("0xsig");
    await expect(signer.signTypedData!(signerParams)).resolves.toBe("0xsig");
    await expect(signer.signTypedData!(signerParams)).rejects.toMatchObject({
      code: "INTENT_REPLAYED",
    });
  });
});

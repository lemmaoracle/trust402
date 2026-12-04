import { describe, it, expect } from "vitest";
import {
  hashSwapIntent,
  hashSwapIntentFields,
  normalizeSwapIntent,
  swapIntentHash,
} from "./swap-intent.js";

const WETH = "0x4200000000000000000000000000000000000006";
const USDC = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";
const AGENT = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";

const base = {
  chainId: 84532,
  sellToken: WETH,
  buyToken: USDC,
  amountInMax: "2500000000000000",
  minAmountOut: "7900000",
  recipient: AGENT,
  validUntil: 1765000000,
  deadline: 1765000000,
  usdAmount: "800",
  usdLimit: "5000",
};

describe("normalizeSwapIntent", () => {
  it("lowercases addresses and normalizes integer strings", () => {
    const intent = normalizeSwapIntent({
      ...base,
      amountInMax: 2500000000000000n,
      usdAmount: 800,
    });
    expect(intent.sellToken).toBe(WETH.toLowerCase());
    expect(intent.recipient).toBe(AGENT.toLowerCase());
    expect(intent.amountInMax).toBe("2500000000000000");
    expect(intent.usdAmount).toBe("800");
  });

  it("rejects a malformed address", () => {
    expect(() => normalizeSwapIntent({ ...base, buyToken: "0x123" })).toThrow(
      /Invalid address/,
    );
  });

  it("rejects negative amounts", () => {
    expect(() => normalizeSwapIntent({ ...base, usdAmount: -1 })).toThrow(
      /negative/,
    );
  });

  it("rejects non-integer expiry", () => {
    expect(() => normalizeSwapIntent({ ...base, deadline: 1.5 })).toThrow(
      /unix seconds/,
    );
  });
});

describe("hashSwapIntent", () => {
  it("is deterministic for the same intent (same salt)", () => {
    const a = normalizeSwapIntent({ ...base, salt: "42" });
    const b = normalizeSwapIntent({ ...base, salt: "42" });
    expect(hashSwapIntent(a)).toBe(hashSwapIntent(b));
    expect(hashSwapIntent(a)).toMatch(/^0x[0-9a-f]{64}$/);
  });

  it("changes with the salt, so low-entropy fields cannot be brute-forced", () => {
    expect(hashSwapIntent(normalizeSwapIntent({ ...base, salt: "1" }))).not.toBe(
      hashSwapIntent(normalizeSwapIntent({ ...base, salt: "2" })),
    );
  });

  it("assigns a random salt when none is given", () => {
    const a = normalizeSwapIntent(base);
    const b = normalizeSwapIntent(base);
    expect(a.salt).toMatch(/^0x[0-9a-f]{64}$/);
    expect(a.salt).not.toBe(b.salt);
    expect(hashSwapIntent(a)).not.toBe(hashSwapIntent(b));
  });

  it("hashSwapIntentFields ignores the salt", () => {
    expect(
      hashSwapIntentFields({ ...base, salt: "1" }),
    ).toBe(hashSwapIntentFields({ ...base, salt: "2" }));
  });

  it("is case-insensitive in addresses via normalization", () => {
    expect(swapIntentHash({ ...base, sellToken: WETH, salt: "7" })).toBe(
      swapIntentHash({ ...base, sellToken: WETH.toLowerCase(), salt: "7" }),
    );
  });

  it("changes when any bound field changes", () => {
    const baseHash = swapIntentHash({ ...base, salt: "1" });
    type Loose = Readonly<Record<string, string | number>>;
    const variants: ReadonlyArray<Loose> = [
      { chainId: 8453 },
      { sellToken: USDC, buyToken: WETH },
      { amountInMax: "1" },
      { minAmountOut: "1" },
      { recipient: "0x0000000000000000000000000000000000000001" },
      { validUntil: 1 },
      { deadline: 1 },
      { usdAmount: "801" },
      { usdLimit: "5001" },
    ];
    const hashes = variants.map((v) => swapIntentHash({ ...base, ...v, salt: "1" }));
    for (const h of hashes) expect(h).not.toBe(baseHash);
    expect(new Set([baseHash, ...hashes]).size).toBe(variants.length + 1);
  });
});

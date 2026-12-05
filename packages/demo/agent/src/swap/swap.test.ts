import { describe, it, expect } from "vitest";
import {
  buildSwapBody,
  quoteValidUntil,
  type ClassicQuote,
} from "./trading-api.js";
import {
  intentFromQuote,
  minAmountOutFromQuote,
  usdCentsForQuote,
  usdCentsFromUsdcOut,
} from "./intent.js";

const WETH = "0x4200000000000000000000000000000000000006";
const USDC = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";
const AGENT = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";

const quote = (output = "8000000"): ClassicQuote => ({
  routing: "CLASSIC",
  quote: {
    output: {
      amount: output,
      token: USDC,
      recipient: AGENT,
      minimumAmount: output,
    },
  },
});

describe("minAmountOutFromQuote", () => {
  it("subtracts the slippage bps from the quoted output", () => {
    // 8 USDC at 0.5% slippage -> 7,960,000
    expect(minAmountOutFromQuote("8000000", 0.005)).toBe(7_960_000n);
  });
});

describe("usdCentsFromUsdcOut", () => {
  it("converts 6-decimal USDC to USD cents", () => {
    expect(usdCentsFromUsdcOut("8000000")).toBe(800);
    expect(usdCentsFromUsdcOut("62000000")).toBe(6200);
  });

  it("rounds the live quote to the same integer cents the intent stores", () => {
    expect(usdCentsForQuote(quote("8104321"))).toBe(810);
    expect(usdCentsForQuote(quote("8105678"))).toBe(811);
  });
});

describe("intentFromQuote", () => {
  it("builds a normalised intent from quote values", () => {
    const intent = intentFromQuote(
      {
        chainId: 1301,
        sellToken: WETH,
        buyToken: USDC,
        recipient: AGENT,
        amountIn: "2500000000000000",
        quoteOutput: "8000000",
        slippage: 0.005,
        usdLimitCents: 5000,
        nowSec: 1_700_000_000,
        ttlSeconds: 30,
        salt: "9",
      },
      quote(),
    );
    expect(intent.sellToken).toBe(WETH.toLowerCase());
    expect(intent.minAmountOut).toBe("7960000");
    expect(intent.usdAmount).toBe("800");
    expect(intent.usdLimit).toBe("5000");
    expect(intent.validUntil).toBe(1_700_000_030);
    expect(intent.salt).toBe("9");
  });

  it("marks a $62 purchase over a $50 ceiling", () => {
    const intent = intentFromQuote(
      {
        chainId: 1301,
        sellToken: WETH,
        buyToken: USDC,
        recipient: AGENT,
        amountIn: "19000000000000000",
        quoteOutput: "62000000",
        slippage: 0.005,
        usdLimitCents: 5000,
        nowSec: 1_700_000_000,
        ttlSeconds: 30,
        salt: "9",
      },
      quote("62000000"),
    );
    expect(BigInt(intent.usdAmount) > BigInt(intent.usdLimit)).toBe(true);
  });
});

describe("buildSwapBody", () => {
  it("spreads the quote body at the top level (quote stays nested once)", () => {
    const body = buildSwapBody(quote());
    expect(body).toMatchObject({ routing: "CLASSIC" });
    expect(body).toHaveProperty("quote");
    expect(body).not.toHaveProperty("signature");
  });

  it("drops a null permitData so /swap does not receive it", () => {
    const body = buildSwapBody({ ...quote(), permitData: null });
    expect(body).not.toHaveProperty("permitData");
  });

  it("includes signature and permitData together", () => {
    const body = buildSwapBody(quote(), {
      signature: "0xsig",
      permitData: { domain: {} },
    });
    expect(body).toMatchObject({ signature: "0xsig", permitData: { domain: {} } });
  });
});

describe("quoteValidUntil", () => {
  it("adds the ttl to now", () => {
    expect(quoteValidUntil(1000, 30)).toBe(1030);
  });
});

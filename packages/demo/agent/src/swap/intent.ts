/**
 * Quote → swap intent.
 *
 * The intent is assembled from the quote's actual values (never from the
 * agent's wish): EXACT_INPUT means the exact WETH amount in and the quoted USDC
 * out as the minimum. The USD figure is the bought side's USD value, computed
 * at the quote price, which is what the per-trade ceiling is judged against.
 */
import type { SwapIntent } from "@trust402/protocol";
import { hashSwapIntent, normalizeSwapIntent } from "@trust402/protocol";
import { quoteOutput, type ClassicQuote } from "./trading-api.js";

/** USDC has 6 decimals; WETH has 18. */
const USDC_DECIMALS = 6;

export const microUsdcToCents = (microUsdc: bigint): bigint =>
  microUsdc / 10_000n;

export const usdCentsFromUsdcOut = (usdcOutBaseUnits: string): number =>
  Number(usdcOutBaseUnits) / 10 ** USDC_DECIMALS * 100;

export type IntentFromQuoteInput = Readonly<{
  chainId: number;
  sellToken: string;
  buyToken: string;
  recipient: string;
  amountIn: string;
  /** Output from the quote, base units (6 decimals for USDC). */
  quoteOutput: string;
  /** Slippage tolerance as a fraction (0.005 = 0.5%). */
  slippage: number;
  /** Per-trade ceiling from the mandate, USD cents. */
  usdLimitCents: number;
  nowSec: number;
  /** Seconds the quote stays signable. */
  ttlSeconds: number;
  salt: string;
}>;

/** minAmountOut = quote output minus slippage. */
export const minAmountOutFromQuote = (
  quoteOutput: string,
  slippage: number,
): bigint => {
  const out = BigInt(quoteOutput);
  const bps = BigInt(Math.round(slippage * 10_000));
  return (out * (10_000n - bps)) / 10_000n;
};

export const intentFromQuote = (
  input: IntentFromQuoteInput,
  quote: ClassicQuote,
): SwapIntent => {
  const output = quoteOutput(quote);
  return normalizeSwapIntent({
    chainId: input.chainId,
    sellToken: input.sellToken,
    buyToken: input.buyToken,
    amountInMax: input.amountIn,
    minAmountOut: minAmountOutFromQuote(output, input.slippage),
    recipient: input.recipient,
    validUntil: input.nowSec + input.ttlSeconds,
    deadline: input.nowSec + input.ttlSeconds,
    usdAmount: String(Math.round(usdCentsFromUsdcOut(output))),
    usdLimit: String(input.usdLimitCents),
    salt: input.salt,
  });
  };

/**
 * Re-compute the USD value from the quote right before signing so the gate can
 * refuse if the quote moved since the intent was built.
 */
export const usdCentsForQuote = (quote: ClassicQuote): number =>
  Math.round(usdCentsFromUsdcOut(quoteOutput(quote)));

export const intentHashOf = (intent: SwapIntent): `0x${string}` =>
  hashSwapIntent(intent);

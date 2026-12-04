#!/usr/bin/env tsx
/**
 * Probe: does the Uniswap Trading API return a CLASSIC WETH→USDC quote on
 * Base Sepolia? Run from packages/demo/agent:
 *
 *   pnpm check-quote           # amount defaults to 0.0025 WETH
 *   pnpm check-quote 0.01      # sell 0.01 WETH
 *
 * Reads UNISWAP_API_KEY from .env / .envrc (via the demo loader).
 */
import "../src/load-env.js";
import {
  quote,
  quoteOutput,
  UNICHAIN_SEPOLIA,
  WETH_UNICHAIN_SEPOLIA,
  USDC_UNICHAIN_SEPOLIA,
} from "../src/swap/trading-api.js";

const parseAmount = (eth: string): string => {
  const [whole, frac = ""] = eth.split(".");
  const fracPadded = (frac + "0".repeat(18)).slice(0, 18);
  return (BigInt(whole) * 10n ** 18n + BigInt(fracPadded || "0")).toString();
};

const main = async (): Promise<void> => {
  const key = process.env.UNISWAP_API_KEY;
  if (!key) {
    console.error("UNISWAP_API_KEY is not set (put it in .envrc or .env).");
    process.exit(2);
  }
  const eth = process.argv[2] ?? "0.0025";
  const amount = parseAmount(eth);
  console.log(`Quote ${eth} WETH -> USDC on Unichain Sepolia (${UNICHAIN_SEPOLIA})`);
  try {
    const q = await quote(
      { apiKey: key, chainId: UNICHAIN_SEPOLIA },
      {
        swapper: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
        tokenIn: WETH_UNICHAIN_SEPOLIA,
        tokenOut: USDC_UNICHAIN_SEPOLIA,
        amount,
        slippageTolerance: 0.5,
      },
    );
    const out = quoteOutput(q);
    const usd = Number(out) / 1e6;
    console.log(`OK  routing=${q.routing ?? "?"}  output=${out} (about $${usd.toFixed(2)})`);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`FAIL  ${msg}`);
    if (/401|Unauthorized/i.test(msg)) {
      console.error("  -> key rejected; check it was issued for this API.");
    } else if (/no.?route|NoRouteFound|404/i.test(msg)) {
      console.error("  -> routing/liquidity; try another pair or a larger amount.");
    }
    process.exit(1);
  }
};

void main();

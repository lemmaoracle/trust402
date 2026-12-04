/**
 * Uniswap Trading API client for the demo agent.
 *
 * Flow (CLASSIC only on testnets): /check_approval → /quote → /swap → send on
 * our own RPC → poll /swaps. The agent never signs here: every signature goes
 * through the proof-gated signer it is given (`wrapSignerWithProofWithLedger`).
 *
 * Headers per the swap-integration skill: x-api-key, universal-router 2.0, and
 * x-agent-info with decision_origin "autonomous" (this agent decides itself).
 */

export const TRADING_API_BASE = "https://trade-api.gateway.uniswap.org/v1";

/** Base Sepolia. Testnets are CLASSIC only; UniswapX is not available. */
export const BASE_SEPOLIA = 84532;

export const WETH_BASE_SEPOLIA = "0x4200000000000000000000000000000000000006";
export const USDC_BASE_SEPOLIA = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";

export type TradingApiConfig = Readonly<{
  apiKey: string;
  apiBase?: string;
  chainId?: number;
  /** Injected for tests. */
  fetch?: typeof fetch;
}>;

export type QuoteRequest = Readonly<{
  swapper: string;
  tokenIn: string;
  tokenOut: string;
  amount: string;
  type?: "EXACT_INPUT" | "EXACT_OUTPUT";
  slippageTolerance?: number;
}>;

export type ClassicQuote = Readonly<{
  routing: "CLASSIC";
  /** Expected output amount (base units) for CLASSIC. */
  output: string;
  /** Hop counts / route summary, for display only. */
  route?: ReadonlyArray<Readonly<{ tokenIn: string; tokenOut: string; poolFee?: string }>>;
  quoteId?: string;
  /** EIP-712 permit message the caller must sign when present. */
  permit?: Readonly<Record<string, unknown>>;
  /** Some quotes carry the swap tx directly and skip /swap. */
  swapTransaction?: Readonly<{ to: string; data: string; value?: string; chainId?: number }>;
}>;

export type ApprovalResponse = Readonly<{
  approval: Readonly<{ to: string; data: string; value?: string; chainId?: number }> | null;
  cancel?: unknown;
}>;

export type SwapResponse = Readonly<{
  swap: Readonly<{ to: string; from?: string; data: string; value?: string; chainId?: number }>;
}>;

export type SwapStatus = Readonly<{
  swapId?: string;
  status: "PENDING" | "SUCCESS" | "FAILED" | string;
  txHash?: string;
}>;

const agentInfo = JSON.stringify({
  integration_name: "swap-integration",
  decision_origin: "autonomous",
  version: "1.6.0",
});

const baseUrl = (cfg: TradingApiConfig): string =>
  (cfg.apiBase ?? TRADING_API_BASE).replace(/\/$/, "");

const headers = (cfg: TradingApiConfig): Readonly<Record<string, string>> => ({
  "Content-Type": "application/json",
  "x-api-key": cfg.apiKey,
  "x-universal-router-version": "2.0",
  "x-agent-info": agentInfo,
});

const post = <T>(
  cfg: TradingApiConfig,
  path: string,
  body: unknown,
): Promise<T> =>
  (cfg.fetch ?? fetch)(`${baseUrl(cfg)}${path}`, {
    method: "POST",
    headers: headers(cfg),
    body: JSON.stringify(body),
  }).then(async (res) => {
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`Trading API ${path} ${res.status}: ${text}`);
    }
    return JSON.parse(text) as T;
  });

/** Permit2 approval check. `approval === null` means already approved. */
export const checkApproval = (
  cfg: TradingApiConfig,
  body: Readonly<{
    walletAddress: string;
    token: string;
    amount: string;
    chainId: number;
  }>,
): Promise<ApprovalResponse> => post<ApprovalResponse>(cfg, "/check_approval", body);

/**
 * CLASSIC quote. Protocols are pinned to V2/V3/V4: testnets are CLASSIC only and
 * UniswapX cannot route there, so asking for it would just return no route.
 */
export const quote = (
  cfg: TradingApiConfig,
  req: QuoteRequest,
): Promise<ClassicQuote> => {
  const chainId = cfg.chainId ?? BASE_SEPOLIA;
  return post<ClassicQuote>(cfg, "/quote", {
    swapper: req.swapper,
    tokenIn: req.tokenIn,
    tokenOut: req.tokenOut,
    tokenInChainId: String(chainId),
    tokenOutChainId: String(chainId),
    amount: req.amount,
    type: req.type ?? "EXACT_INPUT",
    // The API validates types strictly: slippage is a number, and
    // routingPreference only accepts BEST_PRICE / FASTEST. CLASSIC-only is
    // expressed through `protocols` below, not routingPreference.
    slippageTolerance: req.slippageTolerance ?? 0.5,
    routingPreference: "BEST_PRICE",
    protocols: ["V2", "V3", "V4"],
  });
};

/**
 * Build the /swap body: the quote is spread at the top level (not nested under
 * `quote`). Permit2 signature and permitData are both present or both omitted.
 */
export const buildSwapBody = (
  q: ClassicQuote,
  permit?: Readonly<{ signature: string; permitData: Readonly<Record<string, unknown>> }>,
): Readonly<Record<string, unknown>> => ({
  ...q,
  ...(permit === undefined
    ? {}
    : { signature: permit.signature, permitData: permit.permitData }),
});

export const swap = (
  cfg: TradingApiConfig,
  q: ClassicQuote,
  permit?: Readonly<{ signature: string; permitData: Readonly<Record<string, unknown>> }>,
): Promise<SwapResponse> =>
  post<SwapResponse>(cfg, "/swap", buildSwapBody(q, permit));

/** How long until the quote is too old to sign (the API uses short TTLs). */
export const QUOTE_TTL_SECONDS = 30;

/** Unix seconds at which a quote taken now stops being signable. */
export const quoteValidUntil = (
  nowSec: number,
  ttl: number = QUOTE_TTL_SECONDS,
): number => nowSec + ttl;

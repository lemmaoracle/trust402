/**
 * Proof-gated swap for the demo agent.
 *
 * Order: /check_approval → /quote → intent from quote → prove swap-intent-v1 →
 * gate → sign + /swap → send on our RPC → poll. The agent never signs directly:
 * every signature (Permit2 approval, swap tx) goes through the gate-wrapped
 * signer, which refuses anything that does not match the proven intent.
 */
import { createWalletClient, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { defineChain } from "viem";
import type { IdentityArtifact } from "@trust402/protocol";
import {
  cumulativeGuard,
  randomIntentSalt,
  swapIntentId,
  wrapSignerWithProof,
  type LedgerStore,
  type SwapIntent,
  type SwapGateVerifyResult,
} from "@trust402/protocol";
import type { PaymentGate } from "@trust402/roles";
import {
  buildSwapBody,
  checkApproval,
  quote,
  quoteOutput,
  quoteValidUntil,
  swap,
  type ClassicQuote,
  type TradingApiConfig,
} from "./trading-api.js";
import {
  intentFromQuote,
  minAmountOutFromQuote,
  usdCentsFromUsdcOut,
} from "./intent.js";

/** Unichain Sepolia, minimal config for sending a raw tx. */
export const unichainSepolia = defineChain({
  id: 1301,
  name: "Unichain Sepolia",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ["https://sepolia.unichain.org"] } },
  blockExplorers: {
    default: { name: "Unichain Sepolia", url: "https://sepolia-explorer.unichain.org" },
  },
});

export type SwapRunnerDeps = Readonly<{
  cfg: TradingApiConfig;
  privateKey: Hex;
  rpcUrl: string;
  artifact: IdentityArtifact;
  gate: PaymentGate;
  ledger: LedgerStore;
  /** Proof generated for the intent (proveSwap in verify.ts). */
  proveIntent: (
    intent: SwapIntent,
  ) => Promise<Readonly<{ intentHash: `0x${string}` }>>;
  /** Verify the proof's public inputs against this trade. */
  verify: (
    intent: SwapIntent,
    intentHash: `0x${string}`,
  ) => SwapGateVerifyResult | Promise<SwapGateVerifyResult>;
  /** USD re-check hook value: latest quote output under that intent. */
  quoteOutputFor: (intent: SwapIntent) => string | undefined;
  now?: () => number;
}>;

export type SwapRunResult =
  | Readonly<{
      ok: true;
      quote: ClassicQuote;
      intent: SwapIntent;
      intentHash: `0x${string}`;
      txHash: string;
      approvalTxHash?: string;
    }>
  | Readonly<{ ok: false; stage: "quote" | "approval" | "gate" | "send"; reason: string }>;

const nowSec = (d: SwapRunnerDeps): number =>
  Math.floor((d.now ?? Date.now)() / 1000);

/**
 * Run one proof-gated swap. `reason` on failure is user-facing English and the
 * gate error code is appended so Phase 7 can branch on the kind of refusal.
 */
export type SwapRequest = Readonly<{
  /** Token to sell (WETH) and buy (USDC) on the demo chain. */
  sellToken: string;
  buyToken: string;
  amountIn: string;
  slippage?: number;
  ttlSeconds?: number;
}>;

export const runGatedSwap = async (
  deps: SwapRunnerDeps,
  req: SwapRequest,
): Promise<SwapRunResult> => {
  const account = privateKeyToAccount(deps.privateKey);
  const wallet = createWalletClient({
    account,
    chain: unichainSepolia,
    transport: http(deps.rpcUrl),
  });
  const chainId = deps.cfg.chainId ?? 1301;

  const approval = await checkApproval(deps.cfg, {
    walletAddress: account.address,
    token: req.sellToken,
    amount: req.amountIn,
    chainId,
  }).catch((_e: unknown) => null);
  const pendingApproval = approval?.approval;
  const approvalTxHash =
    pendingApproval == null
      ? undefined
      : await (async () => {
          const signedApproval = await wallet.signTransaction({
            to: pendingApproval.to as Hex,
            data: pendingApproval.data as Hex,
            value: BigInt(pendingApproval.value ?? "0"),
          });
          return wallet.sendRawTransaction({ serializedTransaction: signedApproval });
        })();

  const q = await quote(deps.cfg, {
    swapper: account.address,
    tokenIn: req.sellToken,
    tokenOut: req.buyToken,
    amount: req.amountIn,
    slippageTolerance: req.slippage,
  }).catch((e: unknown) => e as Error);
  if (q instanceof Error) {
    return { ok: false, stage: "quote", reason: q.message };
  }

  const ttl = req.ttlSeconds ?? 30;
  const intent = intentFromQuote(
    {
      chainId,
      sellToken: req.sellToken,
      buyToken: req.buyToken,
      recipient: account.address,
      amountIn: req.amountIn,
      quoteOutput: quoteOutput(q),
      slippage: req.slippage ?? 0.5,
      usdLimitCents: deps.gate.maxSpend,
      nowSec: nowSec(deps),
      ttlSeconds: ttl,
      salt: randomIntentSalt(),
    },
    q,
  );

  const proven = await deps.proveIntent(intent).catch((e: unknown) => e as Error);
  if (proven instanceof Error) {
    return { ok: false, stage: "gate", reason: `proof failed: ${proven.message}` };
  }

  const gated = wrapSignerWithProof(
    {
      address: account.address,
      provider: { request: () => Promise.reject(new Error("rpc not used")) },
      signTypedData: (params) =>
        account.signTypedData(params as never),
      signTransaction: (params) => account.signTransaction(params as never),
    },
    {
      // Every signature the agent makes belongs to this one intent.
      resolveIntent: () =>
        Promise.resolve({ intent, provenIntentHash: proven.intentHash }),
      verify: async (_intent, intentHash) => deps.verify(intent, intentHash),
      confirmUsd: (input) => {
        const out = deps.quoteOutputFor(intent);
        return Promise.resolve(
          out !== undefined && usdCentsFromUsdcOut(out) === Number(input.usdAmount)
            ? { ok: true }
            : { ok: false, reason: "quote moved since the intent was built" },
        );
      },
      replayGuard: cumulativeGuard(deps.ledger, {
        agent: account.address,
        dailyLimitCents: deps.gate.maxSpend,
      }),
      now: deps.now,
    },
  );

  try {
    const permit = await signPermit(gated, q);

    const swapRes = await swap(deps.cfg, q, permit);
    const signed = await gated.signTransaction?.({
      to: swapRes.swap.to,
      data: swapRes.swap.data,
      value: BigInt(swapRes.swap.value ?? "0"),
      chainId,
    });
    if (signed === undefined) {
      return { ok: false, stage: "send", reason: "no signed transaction" };
    }
    const txHash = await wallet.sendRawTransaction({ serializedTransaction: signed as Hex });
    return {
      ok: true,
      quote: q,
      intent,
      intentHash: proven.intentHash,
      txHash,
      ...(approvalTxHash === undefined ? {} : { approvalTxHash }),
    };
  } catch (e: unknown) {
    const err = e as Readonly<{ code?: string; message?: string }>;
    return {
      ok: false,
      stage: err.code === undefined ? "send" : "gate",
      reason: `${err.code ?? "ERROR"}: ${err.message ?? String(e)}`,
    };
  }
};

type PermitSigner = Readonly<{
  signTypedData?: (params: never) => Promise<string | undefined>;
}>;

/** Sign the quote's Permit2 message through the gate (both fields or neither). */
const signPermit = async (
  signer: PermitSigner,
  q: ClassicQuote,
): Promise<Readonly<{ signature: string; permitData: Record<string, unknown> }> | undefined> => {
  const p = q.permitData as
    | Readonly<{
        domain: never;
        types: never;
        primaryType: string;
        message: never;
      }>
    | undefined;
  if (p === undefined) return undefined;
  const signature = await signer.signTypedData?.({
    domain: p.domain,
    types: p.types,
    primaryType: p.primaryType,
    message: p.message,
  } as never);
  return signature === undefined
    ? undefined
    : { signature, permitData: q.permitData as Record<string, unknown> };
};

/** Largest the agent is willing to pay for a purchase, in USD cents. */
export const amountInForUsd = (
  usdCents: number,
  wethPerUsd: number,
): string => {
  // wethPerUsd = WETH base units per USD; kept explicit so the demo can pin it.
  return BigInt(Math.round(usdCents * wethPerUsd)).toString();
};

export { minAmountOutFromQuote, quoteValidUntil, swapIntentId, buildSwapBody };

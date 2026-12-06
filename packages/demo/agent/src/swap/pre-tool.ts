/**
 * Production pre-tool path for the demo.
 *
 * The gate builds the intent from the tool call + quote, attempts the real
 * proof, verifies the proof's public inputs, and records the exact intent and
 * proof for the signer. It makes no USD / expiry / recipient / budget policy
 * decision: those belong to the signer boundary or the circuit.
 */
import type { LemmaClient, ProveOutput } from "@lemmaoracle/sdk";
import type { IdentityArtifact, SwapToolApprovalLedger } from "@trust402/protocol";
import {
  createSwapToolGate,
  swapToolRequestFromArgs,
  type SwapIntent,
  type SwapToolGate,
  type SwapToolQuote,
} from "@trust402/protocol";
import type { PaymentGate } from "@trust402/roles";
import {
  quote,
  quoteOutput,
  type ClassicQuote,
  type TradingApiConfig,
} from "./trading-api.js";
import {
  minAmountOutFromQuote,
  usdCentsFromUsdcOut,
} from "./intent.js";
import { asyncSpinner } from "../tui.js";
import { proveSwap, verifySwapProofPublic } from "./verify.js";

export type SwapProofSubmission = Readonly<{
  status: string;
  verificationId: string;
}>;

export type DemoPreToolGate = SwapToolGate &
  Readonly<{
    /**
     * Resolves with the last Lemma submission, or undefined when it failed.
     * Submission starts after local verification and does not block the swap.
     */
    proofSubmission: () => Promise<SwapProofSubmission | undefined>;
  }>;

export type DemoPreToolDeps = Readonly<{
  cfg: TradingApiConfig;
  account: `0x${string}`;
  artifact: IdentityArtifact;
  gate: PaymentGate;
  lemmaClient: LemmaClient;
  approvals: SwapToolApprovalLedger;
  submitProof: (proof: ProveOutput) => Promise<SwapProofSubmission>;
  /** Called after the intent is fixed and before the proof is generated. */
  onIntentReady?: (
    intent: SwapIntent,
    intentHash: `0x${string}`,
  ) => Promise<void> | void;
  now?: () => number;
}>;

const quoteForGate = async (
  cfg: TradingApiConfig,
  req: Readonly<{
    sellToken: string;
    buyToken: string;
    amountInMax: string;
    recipient: string;
    slippage: number;
  }>,
): Promise<SwapToolQuote> => {
  const q: ClassicQuote = await quote(cfg, {
    swapper: req.recipient,
    tokenIn: req.sellToken,
    tokenOut: req.buyToken,
    amount: req.amountInMax,
    slippageTolerance: req.slippage,
  });
  const output = quoteOutput(q);
  return {
    usdAmount: String(Math.round(usdCentsFromUsdcOut(output))),
    minAmountOut: minAmountOutFromQuote(output, req.slippage).toString(),
  };
};

export const createDemoPreToolGate = (
  deps: DemoPreToolDeps,
): DemoPreToolGate => {
  let pendingSubmission: Promise<SwapProofSubmission | undefined> =
    Promise.resolve(undefined);
  const gate = createSwapToolGate({
    defaults: {
      agent: deps.account,
      usdLimit: String(deps.gate.maxSpend),
      chainId: deps.cfg.chainId,
    },
    parseToolCall: swapToolRequestFromArgs,
    quote: (request) => quoteForGate(deps.cfg, request),
    prove: (intent) =>
      asyncSpinner("Attempting swap-intent proof locally", () =>
        proveSwap(
          {
            lemmaClient: deps.lemmaClient,
            artifact: deps.artifact,
            gate: deps.gate,
            intentSalt: intent.salt,
            agentAddress: deps.account,
          },
          intent,
        ),
      ).then((proven) => ({
        intentHash: proven.intentHash,
        proof: proven.proof,
      })),
    verify: (intent, intentHash, proof: ProveOutput) => {
      const verified = verifySwapProofPublic(
        {
          artifact: deps.artifact,
          gate: deps.gate,
          agentAddress: deps.account,
          registry: {
            lookup: () => deps.artifact.commitOutput.root as `0x${string}`,
          },
          nowSec: Math.floor((deps.now ?? Date.now)() / 1000),
        },
        intent,
        intentHash,
        proof,
      );
      if (verified.ok) {
        // Start the Lemma submission but do not block the swap on it. The
        // proof is already verified locally; this only records/attests it.
        pendingSubmission = deps.submitProof(proof).then(
          (submitted) => {
            console.log(
              `  Lemma proof ${submitted.status} · ${submitted.verificationId}`,
            );
            return submitted;
          },
          (error: unknown) => {
            console.log(
              `  Lemma proof submit failed: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`,
            );
            return undefined;
          },
        );
      }
      return verified;
    },
    onIntentReady: deps.onIntentReady,
    approvals: deps.approvals,
    now: deps.now,
  });
  return {
    ...gate,
    proofSubmission: () => pendingSubmission,
  };
};

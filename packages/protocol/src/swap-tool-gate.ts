/**
 * Pre-tool swap gate — evaluate a harness tool call *before* it runs.
 *
 * The same evaluation is reused by every harness adapter:
 *
 *   tool args → stated trade → quote (USD fixed from the quote) → swap intent
 *     → proof → verification → approval ledger (intent hash + nonce)
 *
 * The hook is not the enforcement boundary. It is the meaning-layer checkpoint
 * that catches a bad trade early and hands the signer gate an approval keyed by
 * the exact intent hash. The signer gate (`wrapSignerWithProof`) still re-checks
 * the proof and the quote-time USD right before signing; the wallet key stays
 * inside the gated tool.
 *
 * Anything this function cannot establish is a refusal (`allow: false`), never
 * a silent pass. Tools that do not look like swaps are skipped so the adapter
 * can let the harness run them normally.
 */
/* eslint-disable functional/functional-parameters -- zero-arg thunks are the promise-chain idiom used here */
import type { SwapGateVerifyResult } from "./wrap-signer-with-proof.js";
import { swapIntentId, utcDayWindow } from "./wrap-signer-with-proof.js";
import type { LedgerStore } from "./wrap-signer-with-proof.js";
import {
  hashSwapIntent,
  hashesEqual,
  normalizeSwapIntent,
  randomIntentSalt,
  swapTradeId,
  type SwapIntent,
} from "./swap-intent.js";
import type {
  SwapToolApproval,
  SwapToolApprovalLedger,
} from "./tool-approval.js";

/** A tool call as the harness sees it. */
export type SwapToolCall = Readonly<{
  tool: string;
  args: Readonly<Record<string, unknown>>;
}>;

/**
 * The trade stated by the tool args, before the quote fixes the USD value and
 * the minimum output. Fields stay strings here; `normalizeSwapIntent` validates
 * them when the final intent is built.
 */
export type SwapToolRequest = Readonly<{
  chainId: number;
  sellToken: string;
  buyToken: string;
  amountInMax: string;
  recipient: string;
  validUntil: number;
  deadline: number;
  usdLimit: string;
  salt: string;
  /** Slippage fraction used by the quote-side min-out calculation. */
  slippage: number;
}>;

/** What the quote adds: the USD value and the minimum acceptable output. */
export type SwapToolQuote = Readonly<{
  /** Minimum acceptable buy amount, base units (decimal string). */
  minAmountOut: string;
  /** Quote-time USD value of the trade, cents (decimal string). */
  usdAmount: string;
  /** Quote validity, when supplied by the venue. */
  validUntil?: number;
  deadline?: number;
}>;

export type SwapToolGateDefaults = Readonly<{
  /** The agent's own wallet. The only recipient a swap may name. */
  agent: string;
  /** Per-trade USD ceiling from the mandate, cents. Never taken from args. */
  usdLimit: string;
  chainId?: number;
  ttlSeconds?: number;
  slippage?: number;
  /** Injectable for deterministic tests. */
  salt?: () => string;
  nonce?: () => string;
}>;

export type SwapToolGateBudget = Readonly<{
  /** Read-only view of the same ledger the signer gate records spend into. */
  ledger: LedgerStore;
  agent: string;
  dailyLimitCents: number;
  /** Must match the signer gate's window function when one is customised. */
  window?: (nowSec: number) => string;
}>;

export type SwapToolGateOptions = Readonly<{
  defaults: SwapToolGateDefaults;
  /** Defaults to a swap/uniswap tool-name matcher. */
  matchTool?: (tool: string) => boolean;
  /** Defaults to `swapToolRequestFromArgs`. */
  parseToolCall?: (
    call: SwapToolCall,
    defaults: SwapToolGateDefaults,
    nowSec: number,
  ) => SwapToolRequest;
  /** Quote the stated trade. Required: the gate never trusts an agent's USD claim. */
  quote: (request: SwapToolRequest) => Promise<SwapToolQuote>;
  /** Produce a proof bound to the finalized intent. */
  prove: (
    intent: SwapIntent,
    intentHash: `0x${string}`,
  ) => Promise<Readonly<{ intentHash?: `0x${string}` }> | undefined>;
  /** Verify the proof bound to the finalized intent. */
  verify: (
    intent: SwapIntent,
    intentHash: `0x${string}`,
  ) => Promise<SwapGateVerifyResult> | SwapGateVerifyResult;
  /** Where allowed intents (hash + nonce) are recorded for the signer gate. */
  approvals: SwapToolApprovalLedger;
  /** Optional read-only cumulative budget check (recording stays with the gate). */
  budget?: SwapToolGateBudget;
  /** Unix milliseconds, matching the signer gate's clock convention. */
  now?: () => number;
}>;

export type SwapToolGateCode =
  | "INVALID_TOOL_ARGS"
  | "QUOTE_FAILED"
  | "RECIPIENT_NOT_AGENT"
  | "INTENT_EXPIRED"
  | "USD_LIMIT_EXCEEDED"
  | "CUMULATIVE_LIMIT_EXCEEDED"
  | "BUDGET_CHECK_FAILED"
  | "PROOF_FAILED"
  | "PROOF_REJECTED"
  | "INTENT_REPLAYED"
  | "APPROVAL_RECORD_FAILED"
  | "GATE_FAILED";

export type SwapToolGateDecision =
  | Readonly<{ allow: true; skipped: true }>
  | Readonly<{
      allow: true;
      skipped: false;
      intent: SwapIntent;
      intentHash: `0x${string}`;
      nonce: string;
    }>
  | Readonly<{ allow: false; code: SwapToolGateCode; reason: string }>;

export type SwapToolGate = Readonly<{
  /** True when this evaluator handles the tool name. */
  matches: (tool: string) => boolean;
  /** `evaluateSwapToolCall({ tool, args })` — allow with an intent hash, or deny with a reason. */
  evaluateSwapToolCall: (call: SwapToolCall) => Promise<SwapToolGateDecision>;
}>;

const DEFAULT_TOOL_RE = /(^|[._:/-])swap([._:/-]|$)/i;

export const isSwapToolName = (tool: string): boolean =>
  DEFAULT_TOOL_RE.test(tool);

const asString = (value: unknown): string | undefined =>
  typeof value === "string"
    ? value
    : typeof value === "bigint"
      ? value.toString()
      : typeof value === "number" && Number.isFinite(value)
        ? String(value)
        : undefined;

const pick = (
  args: Readonly<Record<string, unknown>>,
  names: ReadonlyArray<string>,
): unknown =>
  names.reduce<unknown>(
    (found, name) => (found === undefined ? args[name] : found),
    undefined,
  );

/*
 * Arg parsing is an input boundary: malformed tool input throws and the
 * evaluator turns it into a denial, so a bad call can never reach a quote.
 */
/* eslint-disable functional/no-conditional-statements, functional/no-throw-statements */
const required = (
  args: Readonly<Record<string, unknown>>,
  names: ReadonlyArray<string>,
  label: string,
): string => {
  const value = asString(pick(args, names));
  if (value === undefined) {
    throw new Error(`Missing ${label} in tool args`);
  }
  return value;
};

/**
 * Default parser for Uniswap-style swap tool args. It accepts the common field
 * spellings an MCP tool may use; a harness with a different schema supplies
 * `parseToolCall`.
 *
 * The per-trade ceiling always comes from `defaults.usdLimit`, never from the
 * args: an agent cannot raise its own budget by asking.
 */
export const swapToolRequestFromArgs = (
  call: SwapToolCall,
  defaults: SwapToolGateDefaults,
  nowSec: number,
): SwapToolRequest => {
  const chainId = defaults.chainId ?? 1301;
  // Chain, TTL, slippage, and the USD ceiling are policy, not agent input. Only
  // a custom parser can vary them.
  const ttl = defaults.ttlSeconds ?? 120;
  const recipient =
    asString(pick(call.args, ["recipient", "recipientAddress"])) ??
    defaults.agent;
  const validUntil = nowSec + ttl;
  const deadline = nowSec + ttl;
  const slippage = defaults.slippage ?? 0.5;
  return {
    chainId,
    sellToken: required(
      call.args,
      ["sellToken", "tokenIn", "inputToken", "fromToken", "token_in"],
      "sellToken",
    ),
    buyToken: required(
      call.args,
      ["buyToken", "tokenOut", "outputToken", "toToken", "token_out"],
      "buyToken",
    ),
    amountInMax: required(
      call.args,
      ["amountInMax", "amountIn", "amount", "sellAmount", "inputAmount"],
      "amountInMax",
    ),
    recipient,
    validUntil,
    deadline,
    usdLimit: defaults.usdLimit,
    salt: (defaults.salt ?? randomIntentSalt)(),
    slippage,
  };
};
/* eslint-enable functional/no-conditional-statements, functional/no-throw-statements */

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const deny = (
  code: SwapToolGateCode,
  reason: string,
): SwapToolGateDecision => ({ allow: false, code, reason });

type Step<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; decision: SwapToolGateDecision }>;

/** Run a phase, turning a throw/rejection into a typed refusal. */
const step = <T>(
  code: SwapToolGateCode,
  thunk: () => T | Promise<T>,
): Promise<Step<T>> =>
  Promise.resolve()
    .then(thunk)
    .then(
      (value): Step<T> => ({ ok: true, value }),
      (error: unknown): Step<T> => ({
        ok: false,
        decision: deny(code, messageOf(error)),
      }),
    );

const sameRecipient = (recipient: string, agent: string): boolean =>
  recipient.toLowerCase() === agent.toLowerCase();

const checkBudget = (
  budget: SwapToolGateBudget,
  intent: SwapIntent,
  nowSec: number,
): Promise<SwapToolGateDecision | undefined> =>
  step("BUDGET_CHECK_FAILED", () =>
    budget.ledger.spent({
      agent: budget.agent,
      window: (budget.window ?? utcDayWindow)(nowSec),
    }),
  ).then((spent) =>
    !spent.ok
      ? spent.decision
      : spent.value + Number(intent.usdAmount) > budget.dailyLimitCents
        ? deny(
            "CUMULATIVE_LIMIT_EXCEEDED",
            `Daily USD ${String(spent.value + Number(intent.usdAmount))} would exceed ceiling ${String(budget.dailyLimitCents)}`,
          )
        : undefined,
  );

const checkLimits = (
  options: SwapToolGateOptions,
  intent: SwapIntent,
  nowSec: number,
): Promise<SwapToolGateDecision | undefined> =>
  BigInt(intent.usdAmount) > BigInt(intent.usdLimit)
    ? Promise.resolve(
        deny(
          "USD_LIMIT_EXCEEDED",
          `Trade USD ${intent.usdAmount} exceeds limit ${intent.usdLimit}`,
        ),
      )
    : intent.validUntil <= nowSec || intent.deadline <= nowSec
      ? Promise.resolve(deny("INTENT_EXPIRED", "Swap intent has expired"))
      : options.budget === undefined
        ? Promise.resolve(undefined)
        : checkBudget(options.budget, intent, nowSec);

const recordApproval = (
  options: SwapToolGateOptions,
  call: SwapToolCall,
  intent: SwapIntent,
  intentHash: `0x${string}`,
  nonce: string,
  nowSec: number,
): Promise<SwapToolGateDecision> => {
  const approval: SwapToolApproval = {
    intentHash,
    intentId: swapIntentId(intent),
    tradeId: swapTradeId(intent),
    intent,
    nonce,
    usdAmount: intent.usdAmount,
    tool: call.tool,
    recordedAt: nowSec,
    uses: 0,
  };
  return step("APPROVAL_RECORD_FAILED", () => options.approvals.record(approval))
    .then((recorded): SwapToolGateDecision =>
      !recorded.ok
        ? recorded.decision
        : !recorded.value
          ? deny("INTENT_REPLAYED", "Swap intent was already approved")
          : {
              allow: true,
              skipped: false,
              intent,
              intentHash,
              nonce,
            },
    );
};

const finalize = (
  options: SwapToolGateOptions,
  call: SwapToolCall,
  request: SwapToolRequest,
  quote: SwapToolQuote,
  nowSec: number,
): Promise<SwapToolGateDecision> =>
  step("QUOTE_FAILED", () =>
    normalizeSwapIntent({
      chainId: request.chainId,
      sellToken: request.sellToken,
      buyToken: request.buyToken,
      amountInMax: request.amountInMax,
      minAmountOut: quote.minAmountOut,
      recipient: request.recipient,
      validUntil: quote.validUntil ?? request.validUntil,
      deadline: quote.deadline ?? request.deadline,
      usdAmount: quote.usdAmount,
      usdLimit: request.usdLimit,
      salt: request.salt,
    }),
  ).then((normalized) =>
    !normalized.ok
      ? normalized.decision
      : finalizeIntent(options, call, normalized.value, nowSec),
  );

const finalizeIntent = (
  options: SwapToolGateOptions,
  call: SwapToolCall,
  intent: SwapIntent,
  nowSec: number,
): Promise<SwapToolGateDecision> => {
  const intentHash = hashSwapIntent(intent);
  const nonce = (options.defaults.nonce ?? randomIntentSalt)();
  return checkLimits(options, intent, nowSec).then((blocked) =>
    blocked !== undefined
      ? blocked
      : step("PROOF_FAILED", () => options.prove(intent, intentHash)).then(
          (proved) =>
            !proved.ok
              ? proved.decision
              : proved.value !== undefined &&
                  proved.value.intentHash !== undefined &&
                  !hashesEqual(proved.value.intentHash, intentHash)
                ? deny(
                    "PROOF_FAILED",
                    "Prover bound a different intent hash",
                  )
                : step("PROOF_FAILED", () =>
                    options.verify(intent, intentHash),
                  ).then((verified) =>
                    !verified.ok
                      ? verified.decision
                      : !verified.value.ok
                        ? deny(
                            "PROOF_REJECTED",
                            verified.value.reason ??
                              "Swap intent proof rejected",
                          )
                        : recordApproval(
                            options,
                            call,
                            intent,
                            intentHash,
                            nonce,
                            nowSec,
                          ),
                  ),
        ),
  );
};

const evaluateGated = (
  options: SwapToolGateOptions,
  call: SwapToolCall,
): Promise<SwapToolGateDecision> => {
  const nowSec = Math.floor((options.now ?? Date.now)() / 1000);
  const parse = options.parseToolCall ?? swapToolRequestFromArgs;
  return step("INVALID_TOOL_ARGS", () =>
    parse(call, options.defaults, nowSec),
  ).then((parsed) =>
    !parsed.ok
      ? parsed.decision
      : !sameRecipient(parsed.value.recipient, options.defaults.agent)
        ? deny(
            "RECIPIENT_NOT_AGENT",
            "Buy token recipient must be the agent's own wallet",
          )
        : step("QUOTE_FAILED", () => options.quote(parsed.value)).then(
            (quoted) =>
              !quoted.ok
                ? quoted.decision
                : finalize(
                    options,
                    call,
                    parsed.value,
                    quoted.value,
                    nowSec,
                  ),
          ),
  );
};

/**
 * Build a reusable pre-tool gate. Call `evaluateSwapToolCall({ tool, args })`
 * from a harness adapter:
 *
 * - `allow: true, skipped: false` — approved; record/sign with this intent.
 * - `allow: true, skipped: true` — not a swap tool; let the harness proceed.
 * - `allow: false` — stop the call and show `code: reason`.
 */
export const createSwapToolGate = (
  options: SwapToolGateOptions,
): SwapToolGate => {
  const matches = options.matchTool ?? isSwapToolName;
  return {
    matches,
    evaluateSwapToolCall: (call) =>
      matches(call.tool)
        ? evaluateGated(options, call).catch((error: unknown) =>
            deny("GATE_FAILED", messageOf(error)),
          )
        : Promise.resolve({ allow: true, skipped: true }),
  };
};
/* eslint-enable functional/functional-parameters */

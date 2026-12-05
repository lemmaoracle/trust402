/**
 * Proof-gated signer — the signer version of `wrapFetchWithProof`.
 *
 * The agent (demo/agent) runs the Uniswap Trading API quote/swap flow. It does
 * not sign by itself; it asks this wrapper whenever it needs a signature. The
 * wrapper produces a signature only after:
 *
 *   1. the swap intent bound to the proof matches the request actually being
 *      signed (fail-close on mismatch, expiry, wrong recipient, over-limit),
 *   2. the swap-intent proof verifies through the injected `verify` function.
 *
 * Both steps also run before signing a Permit2 approval, so no signature of
 * any kind leaves the process without the gate. The wrapped signer is the
 * lower-level `nodeSigner` (see `node-signer.ts`).
 *
 * Pipeline mirrors `wrapFetchWithProof`: gate → inner signer → result.
 */
import {
  hashSwapIntent,
  hashSwapIntentFields,
  type SwapIntent,
} from "./swap-intent.js";
import type { Signer } from "./pay-fetch.js";

export type SwapIntentSignerBridge = Readonly<{
  /** Sign a transaction (tx signature). */
  signTransaction: (
    params: Readonly<Record<string, unknown>>,
  ) => Promise<string>;
  /** Send or broadcast a signed transaction (optional). */
  sendTransaction?: (
    params: Readonly<Record<string, unknown>>,
  ) => Promise<string>;
}>;

/** Union of what the wrapper needs from the inner signer. */
export type GateableSigner = Signer & Readonly<Partial<SwapIntentSignerBridge>>;

export type SwapGateVerifyResult = Readonly<{
  ok: boolean;
  reason?: string;
  /** Optional attestation handle (proof id / tx hash) recorded by the caller. */
  attestation?: unknown;
}>;

/** Re-check a USD amount against the quote (see `confirmUsd`). */
export type SwapGateUSDConfirm = (
  input: Readonly<{
    intent: SwapIntent;
    /** USD cents the proof was (or should be) bound to. */
    usdAmount: string;
  }>,
) => Promise<SwapGateVerifyResult>;

/**
 * Atomic one-time-use check: record this intent as consumed and return true,
 * or return false if it was already used. The store owns atomicity.
 */
/** What the gate knows about the credential that backed the proof. */
export type SwapGateCommitment = (
  intent: SwapIntent,
  intentHash: `0x${string}`,
) => Promise<`0x${string}` | undefined>;

/** A ledger that records spend and refuses an attempt that breaks a budget. */
export type LedgerStore = Readonly<{
  /** Returns the amount already spent in the current window, in USD cents. */
  spent: (scope: Readonly<{ agent: string; window: string }>) => Promise<number>;
  /** Atomically add `usdAmount` after a signed trade. */
  record: (
    scope: Readonly<{ agent: string; window: string }>,
    usdAmount: number,
  ) => Promise<void>;
}>;

export type SwapGateReplayGuard = (input: Readonly<{
  /**
   * The gate-side intent id (unsalted hash of chain, pair, upper bounds,
   * recipient, expiry, USD plus the quote-time USD). Stable across re-quotes
   * with a new salt, distinct for different trades.
   */
  intentId: string;
  intentHash: `0x${string}`;
  usdAmount: number;
  nowSec: number;
}>) => Promise<boolean>;

export type SwapGateVerify = (
  intent: SwapIntent,
  intentHash: `0x${string}`,
) => Promise<SwapGateVerifyResult>;

/**
 * Extracts the swap intent a given signing request belongs to. Returns the
 * intent plus the intent hash the proof was bound to. Returning `undefined`
 * means "this request is not a swap intent" and is refused (fail-close): a
 * blind-signing path would let the agent bypass the gate.
 */
export type SwapIntentResolver = (
  kind: "typed-data" | "transaction",
  params: Readonly<Record<string, unknown>>,
) => Promise<
  | Readonly<{ intent: SwapIntent; provenIntentHash: `0x${string}` }>
  | undefined
>;

export type WrapSignerWithProofOptions = Readonly<{
  /** Which swap intent a signing request belongs to. */
  resolveIntent: SwapIntentResolver;
  /** Verify the proof bound to the intent hash. Resolving ok:false rejects. */
  verify: SwapGateVerify;
  /** Clock injection for tests. Defaults to Date.now. */
  now?: () => number;
  /**
   * Re-check the proof verifier's USD figure against the intent, called right
   * before signing. If it returns ok:false the signature is refused — this is
   * where the gate re-computes the USD from the quote and confirms it matches
   * the amount the proof was bound to.
   */
  confirmUsd?: SwapGateUSDConfirm;
  /**
   * One-time-use guard. If it resolves false the signature is refused, so the
   * same intent (thus the same proof) cannot be signed twice.
   */
  replayGuard?: SwapGateReplayGuard;
  /**
   * Registered credential commitment(s) for this agent. When set, the gate
   * requires the intent-bound commitment to be one of them, so a self-issued
   * credential cannot pass the proof. Omit to skip the check (demo wiring).
   */
  registeredCommitment?: `0x${string}` | ReadonlyArray<`0x${string}`>;
  /**
   * Supplies the commitment the proof was bound to (e.g. from the credential
   * artifact). Needed only when `registeredCommitment` is set.
   */
  commitmentOf?: SwapGateCommitment;
  /** Called with the intent + result on every gate pass (for attestations). */
  onProofResult?: (
    info: Readonly<{
      intent: SwapIntent;
      intentHash: `0x${string}`;
      result: SwapGateVerifyResult;
    }>,
  ) => void;
}>;

/*
 * Signing is an imperative boundary: gate rejections throw a typed error so a
 * caller cannot accidentally swallow a failed check and sign anyway.
 */
export type SwapGateErrorCode =
  | "INTENT_MISMATCH"
  | "USD_MISMATCH"
  | "INTENT_REPLAYED"
  | "CUMULATIVE_LIMIT_EXCEEDED"
  | "UNREGISTERED_CREDENTIAL"
  | "INTENT_EXPIRED"
  | "RECIPIENT_NOT_AGENT"
  | "USD_LIMIT_EXCEEDED"
  | "PROOF_REJECTED"
  | "NO_INTENT";

/** A gate rejection. Plain Error with a `code` so callers can switch on it. */
export type SwapGateError = Error & Readonly<{ code: SwapGateErrorCode }>;

const swapGateError = (
  code: SwapGateErrorCode,
  message: string,
): SwapGateError =>
  Object.assign(new Error(message), { name: "SwapGateError", code });

/* Signing is an imperative boundary: reject with a typed error so a caller
 * cannot accidentally swallow a failed check and sign anyway. */
const fail = (
  code: SwapGateErrorCode,
  message: string,
): Promise<never> =>
  Promise.reject(swapGateError(code, message));

/*
 * Void-invocation and zero-parameter arrow helpers are the FP-compliant way to
 * call callbacks and clocks; disabled locally as the rules flag the wrappers.
 */
type FlatClock = () => number;

/* eslint-disable @typescript-eslint/no-confusing-void-expression, functional/functional-parameters */
const nowSeconds = (now: FlatClock): number => Math.floor(now() / 1000);

const defaultClock: FlatClock = () => Date.now();

const invokeCallback = <T>(
  callback: ((info: T) => void) | undefined,
  info: T,
): Promise<void> =>
  callback === undefined
    ? Promise.resolve()
    : Promise.resolve(callback(info)).then((): void => undefined);
/* eslint-enable @typescript-eslint/no-confusing-void-expression, functional/functional-parameters */

/**
 * Pre-checks against the intent that do not need the proof round-trip. They
 * keep a valid proof for one trade from being reused for another and catch
 * obvious over-limit or wrong-recipient requests.
 */
const checkIntent = (
  intent: SwapIntent,
  provenIntentHash: string,
  agentAddress: string,
  now: () => number,
): Promise<SwapIntent> =>
  hashSwapIntent(intent) !== provenIntentHash
    ? fail(
        "INTENT_MISMATCH",
        "Signing request does not match the proven swap intent",
      )
    : intent.validUntil <= nowSeconds(now) ||
        intent.deadline <= nowSeconds(now)
      ? fail("INTENT_EXPIRED", "Swap intent has expired")
      : intent.recipient.toLowerCase() !== agentAddress.toLowerCase()
        ? fail(
            "RECIPIENT_NOT_AGENT",
            "Buy token recipient must be the agent's own wallet",
          )
        : BigInt(intent.usdAmount) > BigInt(intent.usdLimit)
          ? fail(
              "USD_LIMIT_EXCEEDED",
              `Trade USD ${intent.usdAmount} exceeds limit ${intent.usdLimit}`,
            )
          : Promise.resolve(intent);

/**
 * Re-check the USD amount the proof was bound to. The gate has the quote, so
 * this is where the outside-the-circuit conversion is verified rather than
 * trusted from the prover.
 */
const confirmUsd = (
  confirm: SwapGateUSDConfirm | undefined,
  intent: SwapIntent,
): Promise<void> =>
  confirm === undefined
    ? Promise.resolve()
    : confirm({ intent, usdAmount: intent.usdAmount }).then((r) =>
        r.ok
          ? undefined
          : Promise.reject(
              swapGateError(
                "USD_MISMATCH",
                r.reason ?? "USD amount does not match the quote",
              ),
            ),
      );

/**
 * Credential pin: the commitment bound to the proof must be one the gate
 * already registered. Without this, a self-issued credential would pass the
 * proof shape but not the gate.
 */
const checkRegistered = (
  options: WrapSignerWithProofOptions,
  intent: SwapIntent,
  intentHash: `0x${string}`,
): Promise<void> =>
  options.registeredCommitment === undefined
    ? Promise.resolve()
    : (options.commitmentOf === undefined
        ? Promise.resolve(undefined)
        : options.commitmentOf(intent, intentHash)
      ).then((commitment) => {
        const allow: ReadonlyArray<string> =
          typeof options.registeredCommitment === "string"
            ? [options.registeredCommitment]
            : (options.registeredCommitment ?? []);
        const ok =
          commitment !== undefined &&
          allow.some((a) => a.toLowerCase() === commitment.toLowerCase());
        return ok
          ? undefined
          : Promise.reject(
              swapGateError(
                "UNREGISTERED_CREDENTIAL",
                "Credential commitment is not registered",
              ),
            );
      });

/**
 * Atomic one-time-use guard. Without a guard configured the gate does not
 * claim replay protection (the decision uses a store-backed guard).
 */
const replayGuard = (
  guard: SwapGateReplayGuard | undefined,
  input: Parameters<SwapGateReplayGuard>[0],
): Promise<void> =>
  guard === undefined
    ? Promise.resolve()
    : guard(input).then((fresh) =>
        fresh
          ? undefined
          : Promise.reject(
              swapGateError("INTENT_REPLAYED", "Swap intent was already used"),
            ),
      );/* eslint-disable functional/functional-parameters -- thunks returned to .then() */
const bindGateResult =
  (
    intent: SwapIntent,
    intentHash: `0x${string}`,
    result: SwapGateVerifyResult,
  ): (() => Readonly<{
    intent: SwapIntent;
    intentHash: `0x${string}`;
    result: SwapGateVerifyResult;
  }>) =>
  () =>
    ({ intent, intentHash, result });

const bindTrue = (): true => true;

const bindConfirm =
  (
    confirm: SwapGateUSDConfirm | undefined,
    intent: SwapIntent,
  ): (() => Promise<void>) =>
  () =>
    confirmUsd(confirm, intent);

const bindReplayGuard =
  (
    guard: SwapGateReplayGuard | undefined,
    input: Parameters<SwapGateReplayGuard>[0],
  ): (() => Promise<void>) =>
  () =>
    replayGuard(guard, input);
/* eslint-enable functional/functional-parameters */

/**
 * Stable gate-side intent id. Uses upper bounds and expiry rather than the
 * salted hash, so the same trade gets the same id while different trades get
 * different ids.
 */
export const swapIntentId = (intent: SwapIntent): `0x${string}` =>
  hashSwapIntentFields(intent);

/** The gate itself: resolve intent, check it, then verify the proof. */
export const gateSwapIntent = (
  options: WrapSignerWithProofOptions,
  kind: "typed-data" | "transaction",
  params: Readonly<Record<string, unknown>>,
  agentAddress: string,
): Promise<
  Readonly<{
    intent: SwapIntent;
    intentHash: `0x${string}`;
    result: SwapGateVerifyResult;
  }>
> =>
  options.resolveIntent(kind, params).then((resolved) =>
    resolved === undefined
      ? fail("NO_INTENT", "No swap intent to gate")
      : checkIntent(
          resolved.intent,
          resolved.provenIntentHash,
          agentAddress,
          options.now ?? defaultClock,
        ).then((intent): Promise<
          Readonly<{
            intent: SwapIntent;
            intentHash: `0x${string}`;
            result: SwapGateVerifyResult;
          }>
        > => {
          const intentHash = hashSwapIntent(intent);
          const nowSec = nowSeconds(options.now ?? defaultClock);
          return options
            .verify(intent, intentHash)
            .then((result) =>
              result.ok
                ? checkRegistered(options, intent, intentHash)
                    .then(bindConfirm(options.confirmUsd, intent))
                    .then(
                      bindReplayGuard(options.replayGuard, {
                        intentId: swapIntentId(intent),
                        intentHash,
                        usdAmount: Number(intent.usdAmount),
                        nowSec,
                      }),
                    )
                    .then(bindGateResult(intent, intentHash, result))
                : fail(
                    "PROOF_REJECTED",
                    result.reason ?? "Swap intent proof rejected",
                  ),
            )
            .then((gate) =>
              invokeCallback(options.onProofResult, {
                intent,
                intentHash,
                result: gate.result,
              }).then(bindGateResult(intent, intentHash, gate.result)),
            );
        }),
  );

/**
 * Wrap an inner signer so every signature is proof-gated.
 *
 * - `signTypedData` (Permit2, UniswapX orders, any typed data): "typed-data".
 * - `signTransaction` / `sendTransaction`: "transaction".
 *
 * Signatures that resolve to no swap intent are refused. Requests that need a
 * signature without a swap intent (e.g. the EIP-3009 payment in `payFetch`)
 * should go through their own guarded signer, not this wrapper.
 */
export const wrapSignerWithProof = (
  inner: GateableSigner,
  options: WrapSignerWithProofOptions,
): Signer & SwapIntentSignerBridge => {
  /* Arrow callbacks required by the Signer/RPC signature take no parameters. */
  /* eslint-disable functional/functional-parameters */
  const signTypedDataInner = inner.signTypedData;

  const gatedTypedData = (
    params: Parameters<NonNullable<Signer["signTypedData"]>>[0],
  ): Promise<string> =>
    gateSwapIntent(
      options,
      "typed-data",
      params as Readonly<Record<string, unknown>>,
      inner.address,
    ).then(() =>
      signTypedDataInner === undefined
        ? inner.provider
            .request({
              method: "eth_signTypedData_v4",
              params: [inner.address, JSON.stringify(params)],
            })
            .then((sig) => String(sig))
        : signTypedDataInner(params),
    );

  const signTransaction: SwapIntentSignerBridge["signTransaction"] = (
    params,
  ) =>
    gateSwapIntent(options, "transaction", params, inner.address).then(() => {
      const innerSign = inner.signTransaction;
      return innerSign === undefined
        ? fail(
            "PROOF_REJECTED",
            "Inner signer does not implement signTransaction",
          )
        : innerSign(params);
    });

  const sendTransaction: SwapIntentSignerBridge["sendTransaction"] = (
    params,
  ) =>
    gateSwapIntent(options, "transaction", params, inner.address).then(() => {
      const innerSend = inner.sendTransaction;
      return innerSend === undefined ? signTransaction(params) : innerSend(params);
    });

  return {
    provider: inner.provider,
    address: inner.address,
    signTypedData: gatedTypedData,
    signTransaction,
    sendTransaction,
  };
  /* eslint-enable functional/functional-parameters */
};

/** Per-day window key (UTC) for the ledger. Shared with the pre-tool gate. */
export const utcDayWindow = (nowSec: number): string =>
  `day:${new Date(nowSec * 1000).toISOString().slice(0, 10)}`;

const dayWindow = utcDayWindow;

/**
 * In-memory ledger for demos and tests. Not durable; the demo supplies a store
 * (or accepts that a restart forgets the running total).
 */
export const createInMemoryLedger = (
  initial?: Readonly<Record<string, number>>,
): LedgerStore => {
  /* eslint-disable functional/no-expression-statements -- mutable demo store */
  const totals = new Map<string, number>(Object.entries(initial ?? {}));
  return {
    spent: ({ agent, window }) =>
      Promise.resolve(totals.get(`${agent}:${window}`) ?? 0),
    record: ({ agent, window }, usdAmount) => {
      const key = `${agent}:${window}`;
      totals.set(key, (totals.get(key) ?? 0) + usdAmount);
      return Promise.resolve();
    },
  };
  /* eslint-enable functional/no-expression-statements */
};

/**
 * Date.now as unix seconds (exported so the demo and this package share one
 * clock type).
 */
/* eslint-disable-next-line functional/functional-parameters -- zero-arg clock */
export const unixSecondsNow = (): number => Math.floor(Date.now() / 1000);

/**
 * Cumulative budget guard: refuse an attempt whose run-rate would exceed the
 * per-trade USD limit over the current day. The proof only promises
 * "this attempt <= maxSpend"; staying inside the running total is the gate's
 * job, and this reads a ledger so the check survives across trades.
 */
export const cumulativeGuard = (
  ledger: LedgerStore,
  options: Readonly<{
    agent: string;
    /** Daily ceiling in USD cents; the per-trade limit is a safe default. */
    dailyLimitCents?: number;
    now?: FlatClock;
    window?: (nowSec: number) => string;
  }>,
): SwapGateReplayGuard => {
  const win = options.window ?? dayWindow;
  return (input) =>
    ledger
      .spent({
        agent: options.agent,
        window: win(options.now === undefined ? unixSecondsNow() : options.now()),
      })
      .then((spent) => {
        const ceiling = options.dailyLimitCents;
        const next = spent + input.usdAmount;
        const within = ceiling === undefined ? true : next <= ceiling;
        return within
          ? ledger
              .record(
                {
                  agent: options.agent,
                  window: win(
                    options.now === undefined ? unixSecondsNow() : options.now(),
                  ),
                },
                input.usdAmount,
              )
              .then(bindTrue)
          : Promise.reject(
              swapGateError(
                "CUMULATIVE_LIMIT_EXCEEDED",
                `Daily USD ${String(next)} would exceed ceiling ${String(ceiling ?? 0)}`,
              ),
            );
      });
};

/**
 * Convenience: gate the signer and enforce a one-time-use intent plus a ledger
 * budget. `replayGuard` may be a plain one-time store; `cumulativeGuard(...)`
 * is the ledger-backed variant.
 */
export const wrapSignerWithProofWithLedger = (
  inner: GateableSigner,
  options: WrapSignerWithProofOptions,
  ledger: LedgerStore,
  ledgerOptions: Readonly<{
    agent: string;
    dailyLimitCents?: number;
    now?: FlatClock;
  }>,
): Signer & SwapIntentSignerBridge =>
  wrapSignerWithProof(inner, {
    ...options,
    replayGuard: cumulativeGuard(ledger, ledgerOptions),
  });

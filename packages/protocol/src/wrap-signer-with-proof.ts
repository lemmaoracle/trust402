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
import { hashSwapIntent, hashesEqual, type SwapIntent } from "./swap-intent.js";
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
  !hashesEqual(hashSwapIntent(intent), provenIntentHash)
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

/* eslint-disable functional/functional-parameters -- thunk returned to .then() */
const bindResult = (
  intent: SwapIntent,
  intentHash: `0x${string}`,
  result: SwapGateVerifyResult,
): (() => Readonly<{
  intent: SwapIntent;
  intentHash: `0x${string}`;
  result: SwapGateVerifyResult;
}>) =>
  () => ({ intent, intentHash, result });
/* eslint-enable functional/functional-parameters */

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
          return options.verify(intent, intentHash).then((result) =>
            result.ok
              ? invokeCallback(options.onProofResult, {
                  intent,
                  intentHash,
                  result,
                }).then(bindResult(intent, intentHash, result))
              : fail(
                  "PROOF_REJECTED",
                  result.reason ?? "Swap intent proof rejected",
                ),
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

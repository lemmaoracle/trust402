import type { LemmaClient } from "@lemmaoracle/sdk";
import type { PaymentGate } from "@trust402/roles";
import type { IdentityArtifact, ProveRoleResult } from "./types.js";
import { proveRoleFromArtifact } from "./prove-role-from-artifact.js";
import type { FetchLike, PayFetchOptions } from "./pay-fetch.js";
import { payFetch } from "./pay-fetch.js";

export type WrapFetchWithProofOptions = Readonly<{
  chainId?: number;
  onProofResult?: (result: ProveRoleResult) => void;
  webhookUrl?: string;
  webhookApiKey?: string;
  agentId?: string;
  attemptedSpend?: number;
}>;

/**
 * Optional payment gate below the proof gate.
 *
 * When `payment` is set and `getSigner` is provided, a 402 challenge is only
 * paid after it passes the payFetch guardrails (origin, path, amount, asset,
 * network, and payTo when `allowedPayTo` is given). Without a signer the
 * challenge still passes through unpaid — nothing is ever signed implicitly.
 */
export type WrapFetchWithProofPayOptions = Readonly<{
  apiBase: string;
  getSigner?: PayFetchOptions["getSigner"];
  allowedPathPrefix?: string;
  allowedPayTo?: PayFetchOptions["allowedPayTo"];
  maxAmountMicroUsdc?: number;
  onPayment?: PayFetchOptions["onPayment"];
}>;

export type WrapFetchWithProofConfig = Readonly<{
  proof?: WrapFetchWithProofOptions;
  payment?: WrapFetchWithProofPayOptions;
}>;

const proceedToFetch = (
  baseFetch: FetchLike,
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  _result: ProveRoleResult,
): Promise<Response> => baseFetch(input, init);

const invokeCallback = (
  onProofResult: ((result: ProveRoleResult) => void) | undefined,
  result: ProveRoleResult,
): ProveRoleResult => {
  // imperative: invoking the caller's side-effecting observer — boundary
  // eslint-disable-next-line functional/no-expression-statements
  onProofResult?.(result);
  return result;
};

const buildPaymentFetch = (
  baseFetch: FetchLike,
  payment: WrapFetchWithProofPayOptions | undefined,
): FetchLike => {
  const getSigner: PayFetchOptions["getSigner"] | undefined = payment?.getSigner;
  return payment === undefined || getSigner === undefined
    ? baseFetch
    : payFetch(
        {
          getSigner,
          apiBase: payment.apiBase,
          ...(payment.allowedPathPrefix !== undefined
            ? { allowedPathPrefix: payment.allowedPathPrefix }
            : {}),
          ...(payment.allowedPayTo !== undefined
            ? { allowedPayTo: payment.allowedPayTo }
            : {}),
          ...(payment.maxAmountMicroUsdc !== undefined
            ? { maxAmountMicroUsdc: payment.maxAmountMicroUsdc }
            : {}),
          ...(payment.onPayment !== undefined
            ? { onPayment: payment.onPayment }
            : {}),
        },
        baseFetch,
      );
};

/**
 * Wrap fetch so every request is proof-gated, and — when a payment signer is
 * configured — paid only through the guarded x402 path.
 *
 * Pipeline: proof → payFetch (guardrails) → baseFetch.
 */
export const wrapFetchWithProof = (
  baseFetch: FetchLike,
  artifact: IdentityArtifact,
  gate: PaymentGate,
  lemmaClient: LemmaClient,
  options?: WrapFetchWithProofOptions | WrapFetchWithProofConfig,
): FetchLike => {
  const proofOnly: Readonly<{ proof?: WrapFetchWithProofOptions }> | undefined =
    options !== undefined && "proof" in options ? options : undefined;
  const paymentOnly:
    | Readonly<{ payment?: WrapFetchWithProofPayOptions }>
    | undefined =
    options !== undefined && "payment" in options ? options : undefined;
  const proofOptions: WrapFetchWithProofOptions | undefined =
    proofOnly !== undefined
      ? proofOnly.proof
      : (options as WrapFetchWithProofOptions | undefined);
  const paymentOptions: WrapFetchWithProofPayOptions | undefined =
    paymentOnly !== undefined ? paymentOnly.payment : undefined;
  const paymentFetch = buildPaymentFetch(baseFetch, paymentOptions);

  return (input: RequestInfo | URL, init?: RequestInit) =>
    proveRoleFromArtifact(lemmaClient, artifact, gate, proofOptions)
      .then((result) => invokeCallback(proofOptions?.onProofResult, result))
      .then((result) => proceedToFetch(paymentFetch, input, init, result));
};

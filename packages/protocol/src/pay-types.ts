/**
 * x402 payment types — client-side shapes needed to sign payments.
 *
 * Ported from lemma/packages/trust402 (pay-types.ts). Server-side x402 gate
 * logic (facilitator, settle/verify) lives elsewhere; the buyer pipeline only
 * needs these types for signing.
 */

export type X402Network = "base-sepolia" | "base";

export type Eip712Domain = Readonly<{
  name: string;
  version: string;
}>;

export type ExactEvmAuthorization = Readonly<{
  from: string;
  to: string;
  value: string;
  validAfter: string;
  validBefore: string;
  nonce: string;
}>;

export type PaymentPayload = Readonly<{
  x402Version: number;
  scheme: string;
  network: string;
  payload: Readonly<Record<string, unknown>>;
}>;

/** x402 v1 requirements (used by x402.org facilitator). */
export type PaymentRequirements = Readonly<{
  scheme: string;
  network: X402Network;
  maxAmountRequired: string;
  payTo: string;
  asset: string;
  resource: string;
  description: string;
  mimeType: string;
  maxTimeoutSeconds: number;
  extra?: Eip712Domain;
}>;

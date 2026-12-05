/**
 * Swap intent — the trade-specific object a proof is bound to.
 *
 * A proof that only says "who" is not bound to "this trade", so it can be
 * replayed or swapped for a different trade. Instead of binding the proof to
 * the outer signature digest (Permit2 and UniswapX have different typed-data
 * shapes), Trust402 binds it to a normalized swap intent hash and re-checks
 * that hash against the quote's actual values right before signing.
 *
 * The limit is judged in USD (`usdLimit`) because token units differ per pair
 * (WETH 18 decimals, USDC 6), so a token amount cannot be compared across
 * pairs with one budget. The USD amount comes from the quote-time price and is
 * fixed as a public input, so it is verifiable after the fact ("which quote
 * value let this trade through").
 */
import { keccak256, toHex, type Address } from "viem";

/** Demo chains. The gate is rail-agnostic; the intent carries whichever chain. */
export const BASE_SEPOLIA_CHAIN_ID = 84532;
export const UNICHAIN_SEPOLIA_CHAIN_ID = 1301;

/**
 * Normalized swap intent. Addresses are lowercased and integer amounts are
 * decimal strings so the hash is stable across producers.
 */
export type SwapIntent = Readonly<{
  chainId: number;
  sellToken: Address;
  buyToken: Address;
  /** Upper bound on sellToken spent (base units, decimal string). */
  amountInMax: string;
  /** Minimum acceptable buyToken out (base units, decimal string). */
  minAmountOut: string;
  /** Recipient of buyToken; must be the agent's own wallet. */
  recipient: Address;
  /** Unix seconds after which the quote/order is no longer valid. */
  validUntil: number;
  /** Unix seconds after which the transaction deadline has passed. */
  deadline: number;
  /** Quote-time USD value of the trade, in USD cents (decimal string). */
  usdAmount: string;
  /** Per-trade USD ceiling from the mandate, in USD cents (decimal string). */
  usdLimit: string;
  /**
   * Salt mixed into the hash so the low-entropy fields (pair, amount,
   * recipient) cannot be recovered by brute force from a published intent
   * hash. Shared only between the prover and the gate.
   */
  salt: string;
}>;

export type SwapIntentInput = Readonly<{
  chainId: number;
  sellToken: string;
  buyToken: string;
  amountInMax: string | bigint;
  minAmountOut: string | bigint;
  recipient: string;
  validUntil: number;
  deadline: number;
  usdAmount: string | number | bigint;
  usdLimit: string | number | bigint;
  /** Optional; defaults to a fresh random 32-byte value (see `randomIntentSalt`). */
  salt?: string | bigint;
}>;

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

/** A fresh 32-byte salt, kept in the intent (the gate needs it to re-hash). */
/* eslint-disable-next-line functional/functional-parameters -- zero-arg generator */
export const randomIntentSalt = (): string =>
  `0x${Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("")}`;

/*
 * Input validators are an imperative boundary (throw on bad input) so a
 * malformed intent can never reach hashing or signing.
 */
/* eslint-disable functional/no-conditional-statements, functional/no-throw-statements */
const assertAddress = (address: string): Address => {
  if (!ADDRESS_RE.test(address)) {
    throw new Error(`Invalid address: ${address}`);
  }
  return address.toLowerCase() as Address;
};

const assertUint = (name: string, value: string | number | bigint): string => {
  const parsed = BigInt(value);
  if (parsed < 0n) throw new Error(`${name} must not be negative`);
  return parsed.toString();
};

const assertSalt = (value: string | bigint): string => {
  const raw = typeof value === "bigint" ? value.toString() : value;
  if (!/^(0x[0-9a-fA-F]+|[0-9]+)$/.test(raw)) {
    throw new Error(`Invalid intent salt: ${raw}`);
  }
  return raw;
};

const assertUnixSeconds = (name: string, value: number): number => {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} must be a non-negative integer (unix seconds)`);
  }
  return value;
};
/* eslint-enable functional/no-conditional-statements, functional/no-throw-statements */

/** Validate and normalize a loose input object into a SwapIntent. */
export const normalizeSwapIntent = (input: SwapIntentInput): SwapIntent => ({
  chainId: input.chainId,
  sellToken: assertAddress(input.sellToken),
  buyToken: assertAddress(input.buyToken),
  amountInMax: assertUint("amountInMax", input.amountInMax),
  minAmountOut: assertUint("minAmountOut", input.minAmountOut),
  recipient: assertAddress(input.recipient),
  validUntil: assertUnixSeconds("validUntil", input.validUntil),
  deadline: assertUnixSeconds("deadline", input.deadline),
  usdAmount: assertUint("usdAmount", input.usdAmount),
  usdLimit: assertUint("usdLimit", input.usdLimit),
  salt: assertSalt(input.salt === undefined ? randomIntentSalt() : input.salt),
});

/**
 * Canonical encoding of the intent: keccak256 over JSON with explicit keys and
 * normalized values, so the hash is stable and readable in an attestation.
 */
export const encodeSwapIntent = (intent: SwapIntent): `0x${string}` =>
  toHex(
    JSON.stringify({
      chainId: intent.chainId,
      sellToken: intent.sellToken,
      buyToken: intent.buyToken,
      amountInMax: intent.amountInMax,
      minAmountOut: intent.minAmountOut,
      recipient: intent.recipient,
      validUntil: intent.validUntil,
      deadline: intent.deadline,
      usdAmount: intent.usdAmount,
      usdLimit: intent.usdLimit,
      salt: intent.salt,
    }),
  );

/** The hash that a proof is bound to and that is re-checked before signing. */
export const hashSwapIntent = (intent: SwapIntent): `0x${string}` =>
  keccak256(encodeSwapIntent(intent));

/**
 * Unsalted hash over the same fields. Used only to derive the gate-side
 * intent id (one-time-use key), which must be stable across re-quotes with a
 * new salt. The input object ignores any `salt` it carries.
 */
export const hashSwapIntentFields = (
  input: SwapIntentInput,
): `0x${string}` =>
  keccak256(
    encodeSwapIntent({ ...normalizeSwapIntent(input), salt: "0" }),
  );

export const swapTradeId = (
  input: Readonly<
    Pick<
      SwapIntentInput,
      "chainId" | "sellToken" | "buyToken" | "amountInMax" | "recipient"
    >
  >,
): `0x${string}` =>
  keccak256(
    toHex(
      JSON.stringify({
        chainId: input.chainId,
        sellToken: assertAddress(input.sellToken),
        buyToken: assertAddress(input.buyToken),
        amountInMax: assertUint("amountInMax", input.amountInMax),
        recipient: assertAddress(input.recipient),
      }),
    ),
  );

/** Normalize, then hash, in one step (for callers holding loose input). */
export const swapIntentHash = (input: SwapIntentInput): `0x${string}` =>
  hashSwapIntent(normalizeSwapIntent(input));

export const hashesEqual = (a: string, b: string): boolean =>
  a.toLowerCase() === b.toLowerCase();

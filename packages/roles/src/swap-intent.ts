/**
 * swap-intent-v2 — Proof-Before-Swap witness for Trust402.
 *
 * Role-spend-limit-v1 proves "role + spend limit" but says nothing about which
 * trade. This circuit fixes that: `intentHash` is a public input passed through
 * unchanged, and a private `attemptedSpend` is bound to it via
 * Poseidon4(intentHash, attemptedSpend, intentSalt, nowSec) === intentBinding.
 *
 * A verifier therefore proves "this proof belongs to this exact intent hash",
 * so a caller cannot present the proof with a different intent hash. The USD
 * amount for the intent is computed outside the circuit from the quote-time
 * price and is fixed as `attemptedSpend`; the circuit enforces it is within the
 * gate ceiling, so the quote value that let the trade through is attestable.
 */
import { createHash } from "node:crypto";
import { poseidon4 } from "poseidon-lite";
import type { PaymentGate } from "./index.js";

export const SWAP_INTENT_CIRCUIT_ID = "swap-intent-v2";

const BN254_PRIME = BigInt(
  "21888242871839275222246405745257275088548364400416034343698204186575808495617",
);

/** Same SHA-256 top-nibble masked field hash as role-spend-limit-v1. */
const fieldHashOf = (name: string): string => {
  const hash = createHash("sha256").update(name, "utf8").digest("hex");
  const maskedFirstByte = (parseInt(hash.slice(0, 2), 16) & 0x0f)
    .toString(16)
    .padStart(2, "0");
  return (
    BigInt(`0x${maskedFirstByte}${hash.slice(2)}`) % BN254_PRIME
  ).toString();
};

/** Reduce a hex hash (e.g. keccak256) into the BN254 scalar field. */
export const intentField = (intentHash: string): string =>
  (BigInt(intentHash) % BN254_PRIME).toString();

/**
 * Public intent binding: Poseidon4(intentHash, attemptedSpend, intentSalt,
 * nowSec). Must equal the circuit's `intentBinding` public input.
 */
export const swapIntentBinding = (
  input: Readonly<{
    intentHash: string;
    attemptedSpendUsd: number;
    intentSalt: string;
    nowSec: number;
  }>,
): string =>
  poseidon4([
    BigInt(intentField(input.intentHash)),
    BigInt(input.attemptedSpendUsd),
    BigInt(input.intentSalt),
    BigInt(input.nowSec),
  ]).toString();

export type SwapIntentConnection = Readonly<{
  root: string;
  salt: string;
  spendLimit: string;
}>;

export type SwapIntentWitness = Readonly<{
  // private
  credentialCommitment: string;
  roleHash: string;
  spendLimit: string;
  salt: string;
  intentSalt: string;
  attemptedSpend: string;
  // public
  requiredRoleHash: string;
  maxSpend: string;
  nowSec: string;
  roleGateCommitment: string;
  credentialCommitmentPublic: string;
  intentHash: string;
  intentBinding: string;
  agentAddress: string;
  recipient: string;
  validUntil: string;
  deadline: string;
}>;

/**
 * Build a witness for swap-intent-v2. `roleHash` / `roleGateCommitment` use
 * the same fieldHash + Poseidon4 scheme as role-spend-limit-v1, so the same
 * credential can be used for both circuits.
 */
export const swapIntentWitness = (
  gate: PaymentGate,
  connection: SwapIntentConnection,
  intent: Readonly<{
    intentHash: string;
    attemptedSpendUsd: number;
    intentSalt: string;
    recipient: string;
    validUntil: number;
    deadline: number;
  }>,
  agentAddress: string,
  nowSec: number,
): SwapIntentWitness => {
  const roleHash = fieldHashOf(gate.role);
  const salt = BigInt(connection.salt).toString();
  const roleGateCommitment = poseidon4([
    BigInt(connection.root),
    BigInt(roleHash),
    BigInt(connection.spendLimit),
    BigInt(salt),
  ]).toString();

  return {
    credentialCommitment: connection.root,
    roleHash,
    spendLimit: connection.spendLimit,
    salt,
    intentSalt: BigInt(intent.intentSalt).toString(),
    attemptedSpend: BigInt(intent.attemptedSpendUsd).toString(),
    requiredRoleHash: roleHash,
    maxSpend: BigInt(gate.maxSpend).toString(),
    nowSec: BigInt(nowSec).toString(),
    roleGateCommitment,
    credentialCommitmentPublic: connection.root,
    intentHash: intentField(intent.intentHash),
    intentBinding: swapIntentBinding({
      intentHash: intent.intentHash,
      attemptedSpendUsd: intent.attemptedSpendUsd,
      intentSalt: intent.intentSalt,
      nowSec,
    }),
    agentAddress: BigInt(agentAddress).toString(),
    recipient: BigInt(intent.recipient).toString(),
    validUntil: BigInt(intent.validUntil).toString(),
    deadline: BigInt(intent.deadline).toString(),
  };
};


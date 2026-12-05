import { describe, it, expect } from "vitest";
import { poseidon4 } from "poseidon-lite";
import {
  SWAP_INTENT_CIRCUIT_ID,
  intentField,
  swapIntentBinding,
  swapIntentWitness,
} from "./swap-intent.js";

const BN254_PRIME = BigInt(
  "21888242871839275222246405745257275088548364400416034343698204186575808495617",
);

const CONNECTION = {
  root: "1234567890123456789012345678901234567890123456789012345678901234",
  salt: "0xabcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789",
  spendLimit: "5000",
};

const GATE = { role: "purchaser", maxSpend: 5000 };
const INTENT_HASH = `0x${"11".repeat(32)}` as const;
const INTENT_SALT = "42";
const NOW = 1_700_000_000;
const AGENT = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";

describe("intentField", () => {
  it("reduces a hash into the BN254 field", () => {
    const f = BigInt(intentField(INTENT_HASH));
    expect(f < BN254_PRIME).toBe(true);
    expect(f).toBe(BigInt(INTENT_HASH) % BN254_PRIME);
  });
});

describe("swapIntentBinding", () => {
  it("matches Poseidon4(intentHash, attemptedSpend, intentSalt, nowSec)", () => {
    const expected = poseidon4([
      BigInt(INTENT_HASH) % BN254_PRIME,
      800n,
      BigInt(INTENT_SALT),
      BigInt(NOW),
    ]).toString();
    expect(
      swapIntentBinding({
        intentHash: INTENT_HASH,
        attemptedSpendUsd: 800,
        intentSalt: INTENT_SALT,
        nowSec: NOW,
      }),
    ).toBe(expected);
  });

  it("changes when the intent hash or the attempted spend changes", () => {
    const a = swapIntentBinding({
      intentHash: INTENT_HASH,
      attemptedSpendUsd: 800,
      intentSalt: INTENT_SALT,
      nowSec: NOW,
    });
    const otherHash = swapIntentBinding({
      intentHash: `0x${"22".repeat(32)}`,
      attemptedSpendUsd: 800,
      intentSalt: INTENT_SALT,
      nowSec: NOW,
    });
    const otherSpend = swapIntentBinding({
      intentHash: INTENT_HASH,
      attemptedSpendUsd: 900,
      intentSalt: INTENT_SALT,
      nowSec: NOW,
    });
    expect(otherHash).not.toBe(a);
    expect(otherSpend).not.toBe(a);
  });
});

describe("swapIntentWitness", () => {
  it("puts intentHash and intentBinding in the public inputs", () => {
    const w = swapIntentWitness(
      GATE,
      CONNECTION,
      {
        intentHash: INTENT_HASH,
        attemptedSpendUsd: 800,
        intentSalt: INTENT_SALT,
        recipient: AGENT,
        validUntil: NOW + 60,
        deadline: NOW + 60,
      },
      AGENT,
      NOW,
    );
    expect(w.intentHash).toBe(intentField(INTENT_HASH));
    expect(w.attemptedSpend).toBe("800");
    expect(BigInt(w.intentBinding)).toBe(
      BigInt(
        poseidon4([
          BigInt(w.intentHash),
          800n,
          BigInt(INTENT_SALT),
          BigInt(NOW),
        ]),
      ),
    );
    expect(w.requiredRoleHash).toBe(w.roleHash);
    expect(w.agentAddress).toBe(BigInt(AGENT).toString());
    expect(w.recipient).toBe(w.agentAddress);
    expect(w.validUntil).toBe(String(NOW + 60));
    expect(w.deadline).toBe(String(NOW + 60));
  });

  it("exposes the circuit id", () => {
    expect(SWAP_INTENT_CIRCUIT_ID).toBe("swap-intent-v2");
  });
});

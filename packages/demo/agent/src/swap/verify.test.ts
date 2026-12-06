import { describe, it, expect } from "vitest";
import type { IdentityArtifact } from "@trust402/protocol";
import {
  checkCredentialLifecycle,
  confirmUsdFromQuote,
  publicInputsOf,
  verifySwapProofPublic,
  type CommitmentRegistry,
} from "./verify.js";
import { intentFromQuote } from "./intent.js";
import { hashSwapIntent, normalizeSwapIntent } from "@trust402/protocol";
import { swapIntentBinding } from "@trust402/roles";
import type { ProveOutput } from "@lemmaoracle/sdk";

const WETH = "0x4200000000000000000000000000000000000006";
const USDC = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";
const AGENT = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
const ROOT = "1234567890123456789012345678901234567890123456789012345678901234";
const NOW = 1_700_000_000;

const artifact = (overrides: Partial<IdentityArtifact["commitOutput"]["normalized"]["lifecycle"]> = {}): IdentityArtifact =>
  ({
    commitOutput: {
      normalized: {
        identity: { agentId: "agent-0xabc" },
        financial: { spendLimit: "5000" },
        lifecycle: {
          issuedAt: "1700000000",
          expiresAt: "1900000000",
          revoked: "false",
          ...overrides,
        },
      },
      root: ROOT,
      salt: "1",
      sectionHashes: {},
    },
    identityProof: {} as ProveOutput,
    docHash: "doc",
    credential: {} as never,
  }) as unknown as IdentityArtifact;

const registryOf = (root: string): CommitmentRegistry => ({
  lookup: () => root as `0x${string}`,
});

const intentFor = (output: string, recipient = AGENT) =>
  intentFromQuote(
    {
      chainId: 1301,
      sellToken: WETH,
      buyToken: USDC,
      recipient,
      amountIn: "2500000000000000",
      quoteOutput: output,
      slippage: 0.005,
      usdLimitCents: 5000,
      nowSec: NOW,
      ttlSeconds: 30,
      salt: "9",
    },
    {
      routing: "CLASSIC",
      quote: {
        output: { amount: output, token: USDC, recipient, minimumAmount: output },
      },
    },
  );

const realIntentHash = (intent: ReturnType<typeof intentFor>): `0x${string}` =>
  hashSwapIntent(intent);

const proofFor = (
  intent = intentFor("8000000"),
  bindingSalt = intent.salt,
): ProveOutput => {
  const binding = swapIntentBinding({
    intentHash: realIntentHash(intent),
    attemptedSpendUsd: Number(intent.usdAmount),
    intentSalt: bindingSalt,
    nowSec: NOW,
  });
  return {
    proof: "p",
    inputs: [
      "role",
      "5000",
      String(NOW),
      "commit",
      ROOT,
      (BigInt(realIntentHash(intent)) % 21888242871839275222246405745257275088548364400416034343698204186575808495617n).toString(),
      binding,
      BigInt(AGENT).toString(),
      String(intent.validUntil),
      String(intent.deadline),
    ],
  };
};

const intentHash = (intent: ReturnType<typeof intentFor>): `0x${string}` =>
  realIntentHash(intent);

describe("checkCredentialLifecycle (B2)", () => {
  it("accepts a live credential", () => {
    expect(checkCredentialLifecycle(artifact(), NOW).ok).toBe(true);
  });
  it("rejects a revoked credential", () => {
    expect(checkCredentialLifecycle(artifact({ revoked: "true" }), NOW)).toMatchObject({
      ok: false,
      reason: "credential revoked",
    });
  });
  it("rejects an expired credential", () => {
    expect(
      checkCredentialLifecycle(artifact({ expiresAt: "1600000000" }), NOW),
    ).toMatchObject({ ok: false, reason: "credential expired" });
  });
});

describe("publicInputsOf", () => {
  it("names the ten public inputs", () => {
    const inputs = publicInputsOf(proofFor());
    expect(inputs.maxSpend).toBe("5000");
    expect(inputs.credentialCommitmentPublic).toBe(ROOT);
    expect(inputs.intentBinding).toBeDefined();
    expect(inputs.agentAddress).toBe(BigInt(AGENT).toString());
  });
});

describe("verifySwapProofPublic", () => {
  const base = {
    artifact: artifact(),
    gate: { role: "purchaser", maxSpend: 5000 },
    agentAddress: AGENT,
    registry: registryOf(ROOT),
    nowSec: NOW,
  };

  it("accepts a proof bound to this intent and a registered commitment", () => {
    const intent = intentFor("8000000");
    const result = verifySwapProofPublic(base, intent, intentHash(intent), proofFor(intent));
    expect(result.ok).toBe(true);
  });

  it("rejects a proof bound to a different intent hash", () => {
    const intent = intentFor("8000000");
    const forged = proofFor(intent);
    const result = verifySwapProofPublic(
      base,
      intent,
      `0x${"22".repeat(32)}` as `0x${string}`,
      forged,
    );
    expect(result).toMatchObject({ ok: false });
  });

  it("rejects an unregistered credential commitment", () => {
    const intent = intentFor("8000000");
    const result = verifySwapProofPublic(
      { ...base, registry: registryOf("999") },
      intent,
      intentHash(intent),
      proofFor(intent),
    );
    expect(result).toMatchObject({ ok: false, reason: "credential not registered" });
  });

  it("rejects when the credential has expired", () => {
    const intent = intentFor("8000000");
    const result = verifySwapProofPublic(
      { ...base, artifact: artifact({ expiresAt: "1600000000" }) },
      intent,
      intentHash(intent),
      proofFor(intent),
    );
    expect(result).toMatchObject({ ok: false, reason: "credential expired" });
  });

  it("rejects a proof whose agentAddress is not the expected agent", () => {
    const intent = intentFor("8000000");
    const proof = proofFor(intent);
    const inputs = [...proof.inputs];
    inputs[7] = BigInt("0x0000000000000000000000000000000000000001").toString();
    const result = verifySwapProofPublic(
      base,
      intent,
      intentHash(intent),
      { ...proof, inputs },
    );
    expect(result).toMatchObject({
      ok: false,
      reason: "proof is for a different agent",
    });
  });

  it("rejects an intent whose recipient is not the agent wallet", () => {
    const intent = intentFor(
      "8000000",
      "0x0000000000000000000000000000000000000001",
    );
    const result = verifySwapProofPublic(
      base,
      intent,
      intentHash(intent),
      proofFor(intent),
    );
    expect(result).toMatchObject({
      ok: false,
      reason: "recipient is not the agent wallet",
    });
  });

  it("rejects a stale proof timestamp", () => {
    const intent = intentFor("8000000");
    const proof = proofFor(intent);
    const inputs = [...proof.inputs];
    inputs[2] = String(NOW - 1_000);
    const result = verifySwapProofPublic(
      base,
      intent,
      intentHash(intent),
      { ...proof, inputs },
    );
    expect(result).toMatchObject({
      ok: false,
      reason: "proof timestamp is stale",
    });
  });
});

describe("confirmUsdFromQuote (B4)", () => {
  it("passes when the quote's USD equals the proven amount", async () => {
    const intent = intentFor("62000000");
    const fn = confirmUsdFromQuote(() => "62000000");
    await expect(fn({ intent, usdAmount: intent.usdAmount })).resolves.toEqual({ ok: true });
  });
  it("fails when the quote moved", async () => {
    const intent = intentFor("8000000");
    const fn = confirmUsdFromQuote(() => "8100000");
    await expect(fn({ intent, usdAmount: intent.usdAmount })).resolves.toMatchObject({ ok: false });
  });
  it("fails when the quote is gone", async () => {
    const intent = normalizeSwapIntent({
      chainId: 1301, sellToken: WETH, buyToken: USDC, amountInMax: "1",
      minAmountOut: "1", recipient: AGENT, validUntil: NOW, deadline: NOW,
      usdAmount: "800", usdLimit: "5000",
    });
    const fn = confirmUsdFromQuote(() => undefined);
    await expect(fn({ intent, usdAmount: intent.usdAmount })).resolves.toMatchObject({ ok: false });
  });
});

import { describe, it, expect } from "vitest";
import { verifySwapGate, type SwapVerifyContext } from "./verify.js";
import { intentFromQuote } from "./intent.js";
import { hashSwapIntent, type IdentityArtifact } from "@trust402/protocol";
import { swapIntentBinding } from "@trust402/roles";
import type { ProveOutput } from "@lemmaoracle/sdk";

const WETH = "0x4200000000000000000000000000000000000006";
const USDC = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";
const AGENT = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
const ROOT = "1234567890123456789012345678901234567890123456789012345678901234";
const NOW = 1_700_000_000;
const BN254 = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;

const artifact = (): IdentityArtifact =>
  ({
    commitOutput: {
      normalized: {
        identity: { agentId: "agent-0xabc" },
        financial: { spendLimit: "5000" },
        lifecycle: { issuedAt: "1700000000", expiresAt: "1900000000", revoked: "false" },
      },
      root: ROOT,
      salt: "1",
      sectionHashes: {},
    },
    identityProof: {} as ProveOutput,
    docHash: "doc",
    credential: {} as never,
  }) as unknown as IdentityArtifact;

const intent = (output: string) =>
  intentFromQuote(
    {
      chainId: 1301, sellToken: WETH, buyToken: USDC, recipient: AGENT,
      amountIn: "1", quoteOutput: output, slippage: 0.005,
      usdLimitCents: 5000, nowSec: NOW, ttlSeconds: 30, salt: "9",
    },
    {
      routing: "CLASSIC",
      quote: {
        output: { amount: output, token: USDC, recipient: AGENT, minimumAmount: output },
      },
    },
  );

const proofFor = (i: ReturnType<typeof intent>): ProveOutput => ({
  proof: "p",
  inputs: [
    "role", "5000", String(NOW), "commit", ROOT,
    (BigInt(hashSwapIntent(i)) % BN254).toString(),
    swapIntentBinding({ intentHash: hashSwapIntent(i), attemptedSpendUsd: Number(i.usdAmount), intentSalt: i.salt, nowSec: NOW }),
  ],
});

const withProof = (ctx: SwapVerifyContext, p: ProveOutput): SwapVerifyContext => ({ ...ctx, latestProof: () => p });

const base = (): SwapVerifyContext => ({
  artifact: artifact(),
  gate: { role: "purchaser", maxSpend: 5000 },
  latestProof: () => undefined,
  registry: { lookup: () => ROOT as `0x${string}` },
  nowSec: NOW,
});

describe("verifySwapGate", () => {
  it("passes for a matching intent, registered commitment, live credential", async () => {
    const i = intent("8000000");
    await expect(verifySwapGate(withProof(base(), proofFor(i)), i, hashSwapIntent(i))).resolves.toMatchObject({ ok: true });
  });

  it("refuses when the intent was already used", async () => {
    const i = intent("8000000");
    await expect(
      verifySwapGate(withProof({ ...base(), isUsed: () => true }, proofFor(i)), i, hashSwapIntent(i)),
    ).resolves.toMatchObject({ ok: false, reason: "INTENT_REPLAYED" });
  });

  it("refuses when no proof was generated", async () => {
    const i = intent("8000000");
    await expect(verifySwapGate(base(), i, hashSwapIntent(i))).resolves.toMatchObject({ ok: false, reason: "PROOF_REJECTED" });
  });

  it("refuses the $62 purchase over the $50 ceiling", async () => {
    const i = intent("62000000");
    await expect(verifySwapGate(withProof(base(), proofFor(i)), i, hashSwapIntent(i))).resolves.toMatchObject({ ok: false, reason: "USD_LIMIT_EXCEEDED" });
  });
});

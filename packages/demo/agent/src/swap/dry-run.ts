/**
 * Offline dry run of the full gate pipeline. No network, no wallet: it uses a
 * toy quote and a stub signer that refuses nothing, so the demo can show the
 * whole intent → proof → gate → sign path before an API key is available, and
 * the over-ceiling case can be exercised deterministically.
 *
 * This is also the check to run when the Base Sepolia quote is unavailable:
 * if the gate path is sound here, the only unknown left is liquidity.
 */
import { privateKeyToAccount } from "viem/accounts";
import {
  createInMemoryLedger,
  hashSwapIntent,
  wrapSignerWithProofWithLedger,
  type ProveOutput,
  type SwapIntent,
} from "@trust402/protocol";
import { intentFromQuote } from "./intent.js";
import { verifySwapGate, type SwapVerifyContext } from "./verify.js";
import type { IdentityArtifact } from "@trust402/protocol";
import { swapIntentBinding } from "@trust402/roles";
import type { PaymentGate } from "@trust402/roles";

const BN254 = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;

export const DEMO_PRIVATE_KEY =
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" as const;

const WETH = "0x4200000000000000000000000000000000000006";
const USDC = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";
const ROOT = "1234567890123456789012345678901234567890123456789012345678901234";

// Minimal artifact shape; the dry run never leaves the process.
const toyArtifact = (): IdentityArtifact =>
  ({
    commitOutput: {
      normalized: {
        identity: { agentId: "dry-run-agent" },
        financial: { spendLimit: "5000" },
        lifecycle: { issuedAt: "0", expiresAt: "0", revoked: "false" },
      },
      root: ROOT,
      salt: "1",
      sectionHashes: {},
    },
    identityProof: { proof: "x", inputs: [] },
    docHash: "dry-run",
    credential: {},
  }) as unknown as IdentityArtifact;

export type DryRunOutcome = Readonly<{
  stage: "signed" | "refused";
  reason?: string;
  intent: SwapIntent;
}>;

/**
 * Run one intake through the gate with a toy quote. `quoteOutputUsdc` is the
 * amount the toy quote says the trade returns (6-decimal USDC base units).
 */
export const dryRunIntake = async (input: Readonly<{
  note: string;
  quoteOutputUsdc: string;
  ceilingCents?: number;
  ledger?: ReturnType<typeof createInMemoryLedger>;
}>): Promise<DryRunOutcome> => {
  const account = privateKeyToAccount(DEMO_PRIVATE_KEY);
  const nowSec = Math.floor(Date.now() / 1000);
  const intent: SwapIntent = intentFromQuote(
    {
      chainId: 1301,
      sellToken: WETH,
      buyToken: USDC,
      recipient: account.address,
      amountIn: "1",
      quoteOutput: input.quoteOutputUsdc,
      slippage: 0.005,
      usdLimitCents: input.ceilingCents ?? 5000,
      nowSec,
      ttlSeconds: 3600,
      salt: "7",
    },
    {
      routing: "CLASSIC",
      quote: {
        output: {
          amount: input.quoteOutputUsdc,
          token: "0x31d0220469e10c4E71834a79b1f276d740d3768F",
          recipient: account.address,
          minimumAmount: input.quoteOutputUsdc,
        },
      },
    },
  );

  const ledger = input.ledger ?? createInMemoryLedger();
  const ctx: SwapVerifyContext = {
    artifact: toyArtifact(),
    gate: { role: "purchaser", maxSpend: input.ceilingCents ?? 5000 },
    agentAddress: account.address,
    registry: { lookup: () => ROOT as `0x${string}` },
    nowSec,
  };
  // A stand-in proof bound to this intent, so the dry run exercises the whole
  // public-input path. Real runs supply the proveSwap output.
  const proof: ProveOutput = {
    proof: "dry",
    inputs: [
      "role",
      String(input.ceilingCents ?? 5000),
      String(nowSec),
      "commit",
      ROOT,
      (BigInt(intentHash(intent)) % BN254).toString(),
      swapIntentBinding({
        intentHash: intentHash(intent),
        attemptedSpendUsd: Number(intent.usdAmount),
        intentSalt: intent.salt,
        nowSec,
      }),
      BigInt(account.address).toString(),
      BigInt(intent.recipient).toString(),
      String(intent.validUntil),
      String(intent.deadline),
    ],
  };

  const gated = wrapSignerWithProofWithLedger(
    {
      address: account.address,
      provider: { request: () => Promise.reject(new Error("offline")) },
      signTypedData: () => Promise.resolve("0xdry"),
      signTransaction: () => Promise.resolve("0xdry"),
    },
    {
      resolveIntent: () => Promise.resolve({ intent, provenIntentHash: intentHash(intent) }),
      verify: () => verifySwapGate(ctx, intent, intentHash(intent), proof),
      confirmUsd: () => Promise.resolve({ ok: true }),
    },
    ledger,
    { agent: account.address, dailyLimitCents: input.ceilingCents ?? 5000 },
  );

  const sign = gated.signTypedData;
  if (sign === undefined) {
    return Promise.resolve({ stage: "refused" as const, reason: "no signer", intent });
  }
  return sign({
      domain: {}, types: {}, primaryType: "DryRun", message: {},
    })
    .then(() => ({ stage: "signed" as const, intent }))
    .catch((e: unknown) => ({
      stage: "refused" as const,
      reason: (e as Readonly<{ code?: string; message?: string }>).code ??
        (e as Error).message,
      intent,
    }));
};

const intentHash = (i: SwapIntent): `0x${string}` => hashSwapIntent(i);

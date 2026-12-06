#!/usr/bin/env tsx
/**
 * Run one real, proof-gated swap on Unichain Sepolia.
 *
 *   pnpm run-swap            # sells enough WETH to buy ~$8 of USDC
 *   pnpm run-swap 0.004      # sells 0.004 WETH
 *
 * Keys come from .env / .envrc (or dcli-injected env). The agent never signs
 * directly: the pre-tool gate records the intent + proof, every signature goes
 * through wrapSignerWithProof, and approvedIntentGuard consumes that approval.
 */
import "../src/load-env.js";
import { readFileSync, existsSync } from "node:fs";
import * as path from "node:path";
import { create } from "@lemmaoracle/sdk";
import { privateKeyToAccount } from "viem/accounts";
import type { IdentityArtifact } from "@trust402/protocol";
import { fileApprovalLedger } from "@trust402/tool-gate";
import { submitSwapProof, verifySwapGate } from "../src/swap/verify.js";
import { createDemoPreToolGate } from "../src/swap/pre-tool.js";
import { runGatedSwap } from "../src/swap/runner.js";
import {
  UNICHAIN_SEPOLIA,
  WETH_UNICHAIN_SEPOLIA,
  USDC_UNICHAIN_SEPOLIA,
} from "../src/swap/trading-api.js";

const repo = path.resolve(import.meta.dirname, "..", "..", "..", "..");

const main = async (): Promise<void> => {
  const apiKey = process.env.UNISWAP_API_KEY;
  const pk = (process.env.AGENT_PRIVATE_KEY ?? "").trim();
  const lemmaKey = process.env.LEMMA_API_KEY;
  if (!apiKey || !pk || !lemmaKey) {
    console.error("Need UNISWAP_API_KEY, AGENT_PRIVATE_KEY and LEMMA_API_KEY.");
    process.exit(2);
  }
  const account = privateKeyToAccount((pk.startsWith("0x") ? pk : "0x" + pk) as `0x${string}`);
  const artifactPath = path.join(repo, "artifact.json");
  if (!existsSync(artifactPath)) {
    console.error("artifact.json not found (run the identity artifact flow first).");
    process.exit(2);
  }
  const parsed = JSON.parse(readFileSync(artifactPath, "utf8"));
  const artifact = {
    commitOutput: parsed.commit,
    identityProof: parsed.proof,
    docHash: parsed.docHash,
    credential: parsed.credential,
  } as IdentityArtifact;

  const eth = process.argv[2] ?? "0.0027";
  const [whole, frac = ""] = eth.split(".");
  const amountIn = (BigInt(whole) * 10n ** 18n + BigInt((frac + "0".repeat(18)).slice(0, 18))).toString();

  const gate = { role: "purchaser" as const, maxSpend: 5000 };
  const cfg = { apiKey, chainId: UNICHAIN_SEPOLIA };
  const lemma = create({ apiBase: process.env.LEMMA_API_BASE ?? "https://workers.lemma.workers.dev", apiKey: lemmaKey });
  const approvals = fileApprovalLedger(
    path.join(repo, ".swap", "approvals.json"),
  );
  const preTool = createDemoPreToolGate({
    cfg,
    account: account.address,
    artifact,
    gate,
    lemmaClient: lemma,
    approvals,
    submitProof: (proof) =>
      submitSwapProof(lemma, artifact.docHash, proof, cfg.chainId),
  });
  const decision = await preTool.evaluateSwapToolCall({
    tool: "mcp__uniswap__swap",
    args: {
      tokenIn: WETH_UNICHAIN_SEPOLIA,
      tokenOut: USDC_UNICHAIN_SEPOLIA,
      amount: amountIn,
    },
  });
  if (!decision.allow || decision.skipped) {
    console.error(JSON.stringify(decision, null, 2));
    process.exit(1);
  }

  const run = await runGatedSwap(
    {
      cfg,
      privateKey: (pk.startsWith("0x") ? pk : "0x" + pk) as `0x${string}`,
      rpcUrl: process.env.UNICHAIN_SEPOLIA_RPC_URL ?? "https://sepolia.unichain.org",
      artifact,
      gate,
      ledger: (await import("../src/swap/verify.js")).ledgerFrom(path.join(repo, ".swap", "ledger.json")),
      approvals,
      verify: (intent, intentHash, proof) =>
        verifySwapGate(
          {
            artifact,
            gate,
            agentAddress: account.address,
            registry: { lookup: () => artifact.commitOutput.root },
          },
          intent,
          intentHash,
          proof,
        ),
    },
    {
      sellToken: WETH_UNICHAIN_SEPOLIA,
      buyToken: USDC_UNICHAIN_SEPOLIA,
      amountIn,
      slippage: 0.5,
    },
  );

  console.log(JSON.stringify({ ...run, account: account.address }, null, 2));
  // The Lemma submission starts in the pre-tool gate and does not block the
  // swap; keep the process alive until it resolves so the record is not lost.
  await preTool.proofSubmission();
};

void main();

#!/usr/bin/env tsx
/**
 * Run one real, proof-gated swap on Unichain Sepolia.
 *
 *   pnpm run-swap            # sells enough WETH to buy ~$8 of USDC
 *   pnpm run-swap 0.004      # sells 0.004 WETH
 *
 * Keys come from .env / .envrc (or dcli-injected env). The agent never signs
 * directly: every signature goes through wrapSignerWithProofWithLedger, and the
 * swap-intent-v1 proof is produced via Lemma and checked before signing.
 */
import "../src/load-env.js";
import { readFileSync, existsSync } from "node:fs";
import * as path from "node:path";
import { create } from "@lemmaoracle/sdk";
import { privateKeyToAccount } from "viem/accounts";
import type { IdentityArtifact } from "@trust402/protocol";
import { proveSwap, verifySwapGate } from "../src/swap/verify.js";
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
  const lemma = create({ apiBase: process.env.LEMMA_API_BASE ?? "https://workers.lemma.workers.dev", apiKey: lemmaKey });

  let latestProof: Awaited<ReturnType<typeof proveSwap>>["proof"] | undefined;
  // The quote output (USDC base units) the intent was built from, so confirmUsd
  // can re-check it in the same unit the gate uses.
  let latestQuoteOutput: string | undefined;

  const run = await runGatedSwap(
    {
      cfg: { apiKey, chainId: UNICHAIN_SEPOLIA },
      privateKey: (pk.startsWith("0x") ? pk : "0x" + pk) as `0x${string}`,
      rpcUrl: process.env.UNICHAIN_SEPOLIA_RPC_URL ?? "https://sepolia.unichain.org",
      artifact,
      gate,
      ledger: (await import("../src/swap/verify.js")).ledgerFrom(path.join(repo, ".swap", "ledger.json")),
      proveIntent: async (intent) => {
        const proven = await proveSwap(
          { lemmaClient: lemma, artifact, gate, intentSalt: intent.salt },
          intent,
        );
        latestProof = proven.proof;
        latestQuoteOutput = (BigInt(intent.usdAmount) * 10_000n).toString();
        return { intentHash: proven.intentHash };
      },
      verify: (intent, intentHash) =>
        verifySwapGate(
          {
            artifact,
            gate,
            latestProof: () => latestProof,
            registry: { lookup: () => artifact.commitOutput.root },
          },
          intent,
          intentHash,
        ),
      quoteOutputFor: () => latestQuoteOutput,
    },
    {
      sellToken: WETH_UNICHAIN_SEPOLIA,
      buyToken: USDC_UNICHAIN_SEPOLIA,
      amountIn,
      slippage: 0.5,
    },
  );

  console.log(JSON.stringify({ ...run, account: account.address }, null, 2));
};

void main();

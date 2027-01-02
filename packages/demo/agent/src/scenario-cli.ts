#!/usr/bin/env tsx
/**
 * Swap scenario — the show the video records.
 *
 *   pnpm scenario --dry     # same sequence at rehearsal speed, no network
 *   pnpm scenario           # real proof-gated swap on Unichain Sepolia
 *
 * Both paths use the same phases, copy and pacing so a rehearsal looks like the
 * take. Keys are never printed; addresses are shortened. A failed trade is
 * shown as a correct stop, not an error screen.
 */
import "./load-env.js";
import { readFileSync, existsSync } from "node:fs";
import * as path from "node:path";
import chalk from "chalk";
import figlet from "figlet";
import { create } from "@lemmaoracle/sdk";
import { privateKeyToAccount } from "viem/accounts";
import { createPublicClient, http, formatEther, formatUnits } from "viem";
import type { IdentityArtifact } from "@trust402/protocol";
import { fileApprovalLedger } from "@trust402/tool-gate";
import { submitSwapProof, verifySwapGate, ledgerFrom } from "./swap/verify.js";
import { waitForSettlementTx } from "./swap/settlement.js";
import { runGatedSwap, unichainSepolia } from "./swap/runner.js";
import { createDemoPreToolGate } from "./swap/pre-tool.js";
import {
  UNICHAIN_SEPOLIA,
  WETH_UNICHAIN_SEPOLIA,
  USDC_UNICHAIN_SEPOLIA,
} from "./swap/trading-api.js";
import {
  fmtDeadline,
  runSwapScenario,
  type ExecutedSwap,
  type ScenarioBalances,
} from "./swap-scenario.js";
import { compactUrl, quoteCard, shortAddr, usd } from "./swap-visuals.js";
import { askYesNo, asyncSpinner, displayPhaseBanner, waitForKeypress } from "./tui.js";
import { displaySwapSummary } from "./summary-swap.js";

const fail = (message: string): never => {
  throw new Error(message);
};

const REPO = path.resolve(import.meta.dirname, "..", "..", "..", "..");
const CAP_CENTS = 5000;
const DRY = process.argv.includes("--dry");
const MODE = DRY ? "dry" : "film";

const holdForCamera = (prompt: string): Promise<void> =>
  waitForKeypress(prompt);

const confirmForCamera = (prompt: string): Promise<boolean> =>
  DRY ? Promise.resolve(true) : askYesNo(prompt);

// Show amounts: ~$8 success, ~$62 refused. The demo pins WETH/USDC at test
// uniswap quotes (1 WETH ≈ 30,000 USDC on testnet), so these are token units
// chosen to land on those USD values without needing a live price API.
const WETH_SUCCESS = "270000000000000" as const; // ≈ 8.1 USDC
const WETH_OVER = "2100000000000000" as const; // ≈ 63 USDC (over the cap)

const ERC20 = [
  { type: "function", name: "balanceOf", inputs: [{ name: "a", type: "address" }], outputs: [{ type: "uint256" }], stateMutability: "view" },
] as const;

const readBalances = async (address: `0x${string}`): Promise<ScenarioBalances> => {
  const c = createPublicClient({ chain: unichainSepolia, transport: http(process.env.UNICHAIN_SEPOLIA_RPC_URL ?? "https://sepolia.unichain.org") });
  const [weth, usdc] = await Promise.all([
    c.readContract({ address: WETH_UNICHAIN_SEPOLIA, abi: ERC20, functionName: "balanceOf", args: [address] }),
    c.readContract({ address: USDC_UNICHAIN_SEPOLIA, abi: ERC20, functionName: "balanceOf", args: [address] }),
  ]);
  const wethEth = Number(formatEther(weth));
  return {
    weth: wethEth.toFixed(4),
    usd: usd(Math.round(wethEth * 30000 * 100)),
    usdc: formatUnits(usdc, 6),
  };
};

const main = async (): Promise<void> => {
  const banner = figlet.textSync("Trust402", { font: "ANSI Shadow" });
  console.log(chalk.bold.cyan(banner));
  console.log(chalk.dim("  An agent buys what it was told it may buy — and is stopped when it could not.\n"));

  if (DRY) {
    console.log(chalk.bgYellow.black.bold("  DRY RUN — same beats at rehearsal speed, no chain  "));
    console.log(chalk.dim("  (Remove --dry to film the real take.)\n"));
  }

  // In a dry run with no key, show a well-known dummy address; nothing is sent.
  const DRY_KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
  // A dry run never signs, so use the dummy key regardless of what env holds
  // (the real key may be a vault reference that is empty until injected).
  const pk = (process.env.AGENT_PRIVATE_KEY ?? "").trim();
  const rawKey = DRY ? DRY_KEY : pk;
  const account = privateKeyToAccount(
    (rawKey.startsWith("0x") ? rawKey : "0x" + rawKey) as `0x${string}`,
  );

  const artifactPath = path.join(REPO, "artifact.json");
  const parsed = existsSync(artifactPath)
    ? (JSON.parse(readFileSync(artifactPath, "utf8")) as { commit: unknown; proof: unknown; docHash: string; credential: unknown })
    : undefined;
  const artifact = parsed === undefined
    ? undefined
    : ({ commitOutput: parsed.commit, identityProof: parsed.proof, docHash: parsed.docHash, credential: parsed.credential } as IdentityArtifact);

  // A film take must be real. Falling back to the simulated trade would look
  // like a proof-gated swap on camera while nothing was proven or sent.
  const requireArtifact = (a: IdentityArtifact | undefined): IdentityArtifact =>
    a === undefined ? fail(`identity artifact not found at ${artifactPath}`) : a;
  const liveArtifact = DRY ? artifact : requireArtifact(artifact);

  const gate = { role: "purchaser" as const, maxSpend: CAP_CENTS };
  const cfg = {
    apiKey: process.env.UNISWAP_API_KEY ?? "",
    chainId: UNICHAIN_SEPOLIA,
  };
  const lemma = DRY
    ? undefined
    : create({
        apiBase:
          process.env.LEMMA_API_BASE ?? "https://workers.lemma.workers.dev",
        apiKey: process.env.LEMMA_API_KEY ?? "",
      });
  const approvals = fileApprovalLedger(
    path.join(REPO, ".swap", "approvals.json"),
  );

  // Phase 5 shows the card as soon as the gate has fixed the intent; the
  // pre-tool hook calls this before it generates the proof. Phase 7 passes
  // showCard: false so the refusal keeps its own visual.
  let showIntentCard = false;
  const showCardFor = async (
    input: Readonly<{
      quoteOut: string;
      usdAmount: string;
      recipient: string;
      validUntil: number;
      intentHash: string;
    }>,
  ): Promise<void> => {
    quoteCard({
      pair: "WETH → USDC",
      sell: "treasury WETH",
      quoteOut: input.quoteOut,
      usdAmount: usd(Number(input.usdAmount)),
      usdCap: usd(CAP_CENTS),
      recipient: input.recipient,
      deadline: fmtDeadline(input.validUntil),
      intentHash: input.intentHash,
    });
    await holdForCamera("Continue to the proof gate");
    displayPhaseBanner("Phase 6: <PROOF> Gate → Sign → Swap", "greenBright");
  };

  const preTool =
    DRY || liveArtifact === undefined || lemma === undefined
      ? undefined
      : createDemoPreToolGate({
          cfg,
          account: account.address,
          artifact: liveArtifact,
          gate,
          lemmaClient: lemma,
          approvals,
          onIntentReady: async (intent, intentHash) => {
            if (!showIntentCard) return;
            await showCardFor({
              quoteOut: `${(Number(intent.minAmountOut) / 1e6).toFixed(2)} USDC`,
              usdAmount: intent.usdAmount,
              recipient: intent.recipient,
              validUntil: intent.validUntil,
              intentHash,
            });
          },
          submitProof: (proof) =>
            submitSwapProof(
              lemma,
              liveArtifact.docHash,
              proof,
              cfg.chainId,
            ),
        });

  // One trade, real or simulated.
  const trade = async (
    usdCents: number,
    options: Readonly<{ showCard?: boolean }> = {},
  ): Promise<ExecutedSwap> => {
    showIntentCard = options.showCard === true;
    const amountIn = usdCents >= CAP_CENTS ? WETH_OVER : WETH_SUCCESS;
    if (DRY || liveArtifact === undefined) {
      const now = Math.floor(Date.now() / 1000);
      const over = usdCents > CAP_CENTS;
      const intentHash = `0x${(usdCents.toString(16)).padStart(8, "0")}${"ab".repeat(28)}`;
      if (options.showCard === true) {
        await showCardFor({
          quoteOut: `${(usdCents / 100).toFixed(2)} USDC`,
          usdAmount: String(usdCents),
          recipient: account.address,
          validUntil: now + 30,
          intentHash,
        });
      }
      return {
        ok: !over,
        intentHash,
        usdAmount: String(usdCents),
        quoteOut: `${(usdCents / 100).toFixed(2)} USDC`,
        recipient: account.address,
        validUntil: now + 30,
        ...(over ? { reason: "UNSATISFIABLE_WITNESS" } : { txHash: `0x${"d".repeat(64)}` }),
      };
    }
    const activePreTool = preTool ?? fail("pre-tool gate unavailable");
    const decision = await activePreTool.evaluateSwapToolCall({
      tool: "mcp__uniswap__swap",
      args: {
        tokenIn: WETH_UNICHAIN_SEPOLIA,
        tokenOut: USDC_UNICHAIN_SEPOLIA,
        amount: amountIn,
      },
    });
    if (!decision.allow || decision.skipped) {
      return {
        ok: false,
        stage: "gate",
        reason:
          usdCents > CAP_CENTS && !decision.allow &&
          decision.code === "PROOF_FAILED"
            ? "UNSATISFIABLE_WITNESS"
            : decision.allow
              ? "PRE_TOOL_SKIPPED"
              : `${decision.code}: ${decision.reason}`,
        intentHash: "",
        usdAmount: String(usdCents),
        quoteOut: `${(usdCents / 100).toFixed(2)} USDC`,
        recipient: account.address,
        validUntil: Math.floor(Date.now() / 1000) + 30,
      };
    }

    const approval = await approvals.lookup(decision.intentHash);
    if (approval === undefined) {
      return {
        ok: false,
        stage: "gate",
        reason: "PRE_TOOL_APPROVAL_MISSING",
        intentHash: decision.intentHash,
        usdAmount: String(usdCents),
        quoteOut: `${(usdCents / 100).toFixed(2)} USDC`,
        recipient: account.address,
        validUntil: Math.floor(Date.now() / 1000) + 30,
      };
    }

    const run = await runGatedSwap(
      {
        cfg,
        privateKey: (("0x" + (process.env.AGENT_PRIVATE_KEY ?? "").replace(/^0x/, "")) as `0x${string}`),
        rpcUrl: process.env.UNICHAIN_SEPOLIA_RPC_URL ?? "https://sepolia.unichain.org",
        artifact: liveArtifact,
        gate,
        ledger: ledgerFrom(path.join(REPO, ".swap", "ledger.json")),
        approvals,
        verify: (intent, intentHash, proof) =>
          verifySwapGate(
            {
              artifact: liveArtifact,
              gate,
              agentAddress: account.address,
              registry: {
                lookup: () =>
                  liveArtifact.commitOutput.root as `0x${string}`,
              },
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
    if (!run.ok) {
      return {
        ok: false,
        stage: run.stage,
        reason: run.reason,
        intentHash: decision.intentHash,
        usdAmount: String(usdCents),
        quoteOut: `${(usdCents / 100).toFixed(2)} USDC`,
        recipient: account.address,
        validUntil: Math.floor(Date.now() / 1000) + 30,
      };
    }

    // The swap is already sent. Hand the vrf to the scenario: it is shown in
    // Phase 6's second half, after the signature/swap visuals.
    const submitted = await preTool?.proofSubmission();
    return {
      ok: true,
      txHash: run.txHash,
      vrfId: submitted?.verificationId,
      intentHash: run.intentHash,
      usdAmount: run.intent.usdAmount,
      quoteOut: `${(Number(run.intent.minAmountOut) / 1e6).toFixed(2)} USDC`,
      recipient: run.intent.recipient,
      validUntil: run.intent.validUntil,
    };
  };

  const showSettlement = async (vrfId: string | undefined): Promise<void> => {
    if (DRY) return;
    if (vrfId === undefined) {
      console.log(chalk.yellow("  ! Lemma proof submission unavailable"));
      return;
    }
    console.log("");
    console.log(chalk.dim(`  ── Lemma verification ${"─".repeat(38)}`));
    console.log(`  ${chalk.dim("•")} Verification ID   ${vrfId}`);
    const columns = process.stdout.columns;
    const width = Number.isFinite(columns) ? columns : 80;
    const urlWidth = Math.max(
      20,
      width - "  ✓ Verification tx   ".length,
    );
    await asyncSpinner(
      "Verification tx",
      () =>
        waitForSettlementTx(
          createPublicClient({
            chain: unichainSepolia,
            transport: http(
              process.env.UNICHAIN_SEPOLIA_RPC_URL ??
                "https://sepolia.unichain.org",
            ),
          }),
          {
            chainId: cfg.chainId,
            verificationId: vrfId,
          },
        ),
      (settlementTx) =>
        settlementTx === undefined
          ? { text: "Verification tx   not found within 60s", ok: false }
          : {
              text: `Verification tx   ${compactUrl(
                `${unichainSepolia.blockExplorers.default.url}/tx/${settlementTx}`,
                urlWidth,
              )}`,
              ok: true,
            },
    );
  };

  await holdForCamera("Continue to Phase 1");

  displayPhaseBanner("Phase 1: <AGENT> Loaded", "cyan");
  console.log(chalk.dim("  Skill: swap-integration · x402 payments · proof-gated signing"));
  console.log(chalk.dim(`  Agent wallet ${shortAddr(account.address)}${DRY ? " (dry)" : ""}`));
  await holdForCamera("Continue to the delegation");

  const initial = DRY ? { weth: "0.0050", usd: usd(15000), usdc: "20.00" } : await readBalances(account.address);

  const result = await runSwapScenario(
    {
      balances: () => Promise.resolve(initial),
      trade,
      hold: holdForCamera,
      confirm: confirmForCamera,
      showSettlement,
    },
    MODE,
    {
      capCents: CAP_CENTS,
      allowedPayTo: "restock-store.eth (ENS)",
      spendUsd: 810,
      overCents: 6200,
    },
  );

  const final = DRY ? initial : await readBalances(account.address).catch(() => initial);
  await displaySwapSummary({
    capCents: CAP_CENTS,
    spentCents: result.successUsd,
    refusedCents: result.refusedCents,
    declined: result.declined,
    txHash: result.txHash,
    balances: final,
    dry: DRY,
  });
};

main().catch((error: unknown) => {
  // A failed trade is shown by the scenario, not here; anything else is a real
  // stop. Still avoid dumping keys.
  const message = error instanceof Error ? error.message : String(error);
  console.error(chalk.red(`\n  ✗ Stop: ${message.split("\n")[0]}\n`));
  process.exit(1);
});

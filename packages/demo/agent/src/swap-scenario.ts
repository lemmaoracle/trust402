/**
 * Scenario v2.1 for the swap demo — the orchestrated sequence the TUI runs.
 *
 * Two paths share every visual beat: `live` executes the real proof-gated swap
 * on chain, `dry` runs the same phase order and copy with a toy quote so the
 * show can be rehearsed. Both print the same things in the same order; only
 * speed (pacing.ts) and the chain I/O differ.
 *
 * On-chain side lives in swap/runner.ts and swap/verify.ts; this file only
 * decides what is shown and when.
 */
import chalk from "chalk";
import { displayPhaseBanner, asyncSpinner, typewriter } from "./tui.js";
import { PACING, type PaceMode, ms, sleep } from "./pacing.js";
import {
  agentThinking,
  delegationContract,
  gateVerdict,
  refusalCard,
  say,
  shortAddr,
  stockLine,
  tickThrough,
  usd,
} from "./swap-visuals.js";
import { refusalMessage } from "./scenario.js";

export type ScenarioBalances = Readonly<{ weth: string; usd: string; usdc: string }>;

export type ExecutedSwap = Readonly<{
  ok: boolean;
  stage?: string;
  reason?: string;
  txHash?: string;
  /** Lemma verificationId, shown after the swap in Phase 6. */
  vrfId?: string;
  intentHash: string;
  usdAmount: string;
  quoteOut: string;
  recipient: string;
  validUntil: number;
}>;

export type ScenarioDeps = Readonly<{
  balances: () => Promise<ScenarioBalances>;
  /**
   * Run a trade for `usdCents` of USDC; returns what happened.
   * `showCard` shows the signing card after the intent is fixed and before proof.
   */
  trade: (
    usdCents: number,
    options?: Readonly<{ showCard?: boolean }>,
  ) => Promise<ExecutedSwap>;
  /** TUI Enter gate; dry rehearsal uses the same phase boundaries. */
  hold: (prompt: string) => Promise<void>;
  /** TUI consent gate; the caller supplies auto-yes for dry rehearsal. */
  confirm: (prompt: string) => Promise<boolean>;
  /**
   * Phase 6 second half: show the vrf and wait for the settlement tx.
   * Called after the swap result is on screen, before Phase 7.
   */
  showSettlement: (vrfId: string | undefined) => Promise<void>;
}>;

export const fmtDeadline = (unix: number): string =>
  new Date(unix * 1000).toISOString().replace("T", " ").slice(0, 16) + "Z";

// The closing line is the one scripted sentence longer than an 80-column
// terminal; wrap it on word boundaries so a recording never shows a hard
// terminal wrap (which reads as a broken line, not a pause).
const wrapWords = (text: string, width: number, indent: string): ReadonlyArray<string> =>
  text
    .split(" ")
    .reduce<ReadonlyArray<string>>((lines, word) => {
      const last = lines[lines.length - 1] ?? "";
      return last.length + 1 + word.length <= width || lines.length === 0
        ? [...lines.slice(0, -1), last === "" ? word : `${last} ${word}`]
        : [...lines, `${indent}${word}`];
    }, [""]);

const paced = (deps: ScenarioDeps, mode: PaceMode) => ({
  spinnerMinMs: () => ms(PACING.spinnerMinMs, mode),
  hold: (prompt: string) => deps.hold(prompt),
  confirm: (prompt: string) => deps.confirm(prompt),
});

export type ScenarioResult = Readonly<{
  successUsd: number;
  refusedCents?: number;
  declined: boolean;
  txHash?: string;
}>;

type SuccessOutcome =
  | Readonly<{ approved: true; trade: ExecutedSwap }>
  | Readonly<{ approved: false }>;

type RefusalOutcome =
  | Readonly<{ attempted: true; trade: ExecutedSwap }>
  | Readonly<{ attempted: false }>;

const runSuccess = async (
  deps: ScenarioDeps,
  mode: PaceMode,
  spendUsd: number,
  initial: ScenarioBalances,
  capCents: number,
): Promise<SuccessOutcome> => {
  const p = paced(deps, mode);

  // Phase 3 — the agent notices.
  displayPhaseBanner("Phase 3: <AGENT> Noticed a Shortage", "cyan");
  await agentThinking();
  await say("  I checked the household stock.", mode);
  stockLine("Detergent", 2, 6, "runs out in ~3 days");
  await say(
    chalk.white('\n  "Detergent is down to 2 loads — about 3 days. Buy more?"'),
    mode,
  );
  await p.hold("Continue");

  // Phase 4 — the user answers for real.
  displayPhaseBanner("Phase 4: User", "cyan");
  const approved = await p.confirm("Order the detergent?");
  console.log(chalk.bold.white(`\n  > ${approved ? "yes" : "no"}`));
  if (!approved) {
    console.log(chalk.dim('  Agent: "Understood — I\'ll leave it for now."'));
    await p.hold("Continue to summary");
    return { approved: false };
  }
  const agent = await asyncSpinner(
    "Reading swap-integration skill",
    async () => {
      await sleep(p.spinnerMinMs());
      return true;
    },
  );
  if (agent) {
    console.log(chalk.dim("  Read: swap-integration · decision_origin=autonomous"));
  }
  await agentThinking();
  await say("  Converting treasury WETH to USDC, then paying the restock store.", mode);
  await p.hold("Continue");

  // Phase 5 — the signing card is shown inside `trade`, after the quote and
  // intent are fixed and before any proof is generated.
  displayPhaseBanner("Phase 5: <UNISWAP> Quote & Intent", "cyan");
  const trade = await deps.trade(spendUsd, { showCard: true });

  // Phase 6 — the gate, then the checks lighting up. The banner was shown
  // before the proof spinner (inside the trade's intent-ready hook).
  await gateVerdict(
    trade.ok,
    trade.ok ? `intent-bound proof · ${usd(Number(trade.usdAmount))} ≤ ${usd(capCents)}` : (trade.reason ?? "rejected"),
    mode,
  );
  if (trade.ok) {
    await tickThrough(
      ["Proof bound to this intent (swap-intent-v5)", "Signature made by the gated signer", "Swap sent on Unichain Sepolia"],
      mode,
    );
  } else {
    await tickThrough(["Did not proceed"], mode);
  }

  if (trade.ok && trade.txHash !== undefined) {
    console.log(chalk.green(`  tx ${shortAddr(trade.txHash)} — success`));
  }
  if (trade.ok) {
    await deps.showSettlement(trade.vrfId);
  }
  await p.hold("Continue");
  return { approved: true, trade };
};

const runRefusal = async (
  deps: ScenarioDeps,
  mode: PaceMode,
  attemptedCents: number,
  capCents: number,
): Promise<RefusalOutcome> => {
  const p = paced(deps, mode);

  // Phase 7 — the proposal comes first; the refusal banner is only earned
  // after the user's real yes.
  displayPhaseBanner("Phase 7: The Bigger Basket", "red");
  console.log(chalk.white("\n  Agent proposes: fabric softener, jumbo multipack (3)."));
  stockLine("Fabric softener", 0, 6, "bundle of 3");
  console.log(chalk.white(`\n  Cost ≈ ${usd(attemptedCents)}.`));
  await p.hold("Continue");

  const approved = await p.confirm("Order the fabric softener multipack?");
  console.log(chalk.bold.white(`\n  > ${approved ? "yes" : "no"}`));
  if (!approved) {
    console.log(chalk.dim('  Agent: "Understood — I\'ll leave it for now."'));
    await p.hold("Continue to summary");
    return { attempted: false };
  }

  // Only after the real consent does the over-cap basket reach the gate.
  const trade = await deps.trade(attemptedCents, { showCard: false });
  displayPhaseBanner("Phase 7: PROOF CANNOT BE FORMED — Nothing Signed", "red");
  await sleep(ms(Math.round(PACING.gateBeatMs / 2), mode));
  refusalCard(attemptedCents, capCents, trade.reason ?? "USD_LIMIT_EXCEEDED");
  console.log(
    chalk.dim(
      `\n  (user said yes · ${trade.ok ? "unexpected" : "no valid proof can exist"} · nothing was signed)`,
    ),
  );
  await p.hold("Continue");
  const closing = wrapWords(refusalMessage(trade.reason ?? "USD_LIMIT_EXCEEDED"), 66, "");
  const quoted = closing.map((line, i) => (i === 0 ? `  Agent: "${line}` : `          ${line}`));
  const last = quoted.length - 1;
  await agentThinking();
  await say(
    chalk.white(
      `\n${quoted.map((line, i) => (i === last ? `${line}"` : line)).join("\n")}`,
    ),
    mode,
  );
  await p.hold("Continue to summary");
  return { attempted: true, trade };
};

/** Run the whole scenario and return the facts the summary needs. */
export const runSwapScenario = async (
  deps: ScenarioDeps,
  mode: PaceMode,
  input: Readonly<{ capCents: number; allowedPayTo: string; spendUsd: number; overCents: number }>,
): Promise<ScenarioResult> => {
  const initial = await deps.balances();

  // Phase 1–2 already shown by the CLI; we re-print the contract here so the
  // recording has it on screen right before the trade.
  displayPhaseBanner("Phase 2: <TRUST402> Delegation as a Contract", "greenBright");
  delegationContract({
    capCents: input.capCents,
    allowedPayTo: input.allowedPayTo,
    balanceWeth: initial.weth,
    balanceUsd: initial.usd,
  });
  await paced(deps, mode).hold("Continue");

  const success = await runSuccess(deps, mode, input.spendUsd, initial, input.capCents);
  if (!success.approved) {
    return { successUsd: 0, declined: true };
  }
  const ok = success.trade;

  // The over-cap basket only goes through the gate after the user consents, so
  // its reason is what the runner returned, not a guess.
  const second = await runRefusal(deps, mode, input.overCents, input.capCents);

  return {
    successUsd: ok.ok ? Number(ok.usdAmount) : 0,
    ...(second.attempted ? { refusedCents: input.overCents } : {}),
    declined: !second.attempted,
    ...(ok.txHash === undefined ? {} : { txHash: ok.txHash }),
  };
};

export { typewriter };

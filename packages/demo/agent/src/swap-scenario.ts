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
import { displayPhaseBanner, printStateChange, waitForKeypress, asyncSpinner, typewriter } from "./tui.js";
import { PACING, type PaceMode, ms, sleep } from "./pacing.js";
import {
  budgetLine,
  delegationContract,
  gateVerdict,
  quoteCard,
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
  intentHash: string;
  usdAmount: string;
  quoteOut: string;
  recipient: string;
  validUntil: number;
}>;

export type ScenarioDeps = Readonly<{
  balances: () => Promise<ScenarioBalances>;
  /** Run a trade for `usdCents` of USDC; returns what happened. */
  trade: (usdCents: number) => Promise<ExecutedSwap>;
  /** TUI Enter gate; dry mode makes it instant for rehearsal. */
  hold: (prompt: string) => Promise<void>;
}>;

const fmtDeadline = (unix: number): string =>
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

const paced = (mode: PaceMode) => ({
  spinnerMinMs: () => ms(PACING.spinnerMinMs, mode),
  hold: (prompt: string) => (mode === "dry" ? Promise.resolve() : waitForKeypress(prompt)),
});

export type ScenarioResult = Readonly<{
  successUsd: number;
  refused: boolean;
  txHash?: string;
}>;

const runSuccess = async (
  deps: ScenarioDeps,
  mode: PaceMode,
  spendUsd: number,
  initial: ScenarioBalances,
  capCents: number,
): Promise<ExecutedSwap> => {
  const p = paced(mode);

  // Phase 3 — the agent notices.
  displayPhaseBanner("Phase 3: <AGENT> Noticed a Shortage", "cyan");
  await say("  I checked the household stock.", mode);
  stockLine("Detergent", 2, 6, "runs out in ~3 days");
  console.log(chalk.white(`\n  "Detergent is down to 2 loads — about 3 days. Buy more?"`));
  await p.hold("Continue");

  // Phase 4 — the user says one word.
  displayPhaseBanner("Phase 4: User", "cyan");
  console.log(chalk.bold.white("\n  > yes"));
  const agent = await asyncSpinner(
    "Reading swap-integration skill",
    async () => {
      await sleep(p.spinnerMinMs());
      return true;
    },
  );
  agent ? console.log(chalk.dim("  Read: swap-integration · decision_origin=autonomous")) : undefined;
  await say("  Converting treasury WETH to USDC, then paying the restock store.", mode);
  await p.hold("Continue");

  // Phase 5 — what is being signed, held in view.
  displayPhaseBanner("Phase 5: <UNISWAP> Quote & Intent", "cyan");
  const trade = await deps.trade(spendUsd);
  quoteCard({
    pair: "WETH → USDC",
    sell: "treasury WETH",
    quoteOut: trade.quoteOut,
    usdAmount: usd(Number(trade.usdAmount)),
    usdCap: usd(capCents),
    recipient: trade.recipient,
    deadline: fmtDeadline(trade.validUntil),
    intentHash: trade.intentHash,
  });
  await p.hold("Continue to the proof gate");

  // Phase 6 — the gate, then the checks lighting up.
  displayPhaseBanner("Phase 6: <PROOF> Gate → Sign → Swap", "greenBright");
  await gateVerdict(
    trade.ok,
    trade.ok ? `intent-bound proof · ${usd(Number(trade.usdAmount))} ≤ ${usd(capCents)}` : (trade.reason ?? "rejected"),
    mode,
  );
  trade.ok
    ? await tickThrough(
        ["Proof bound to this intent (swap-intent-v1)", "Signature made by the gated signer", "Swap sent on Unichain Sepolia"],
        mode,
      )
    : await tickThrough(["Did not proceed"], mode);

  if (trade.ok && trade.txHash !== undefined) {
    console.log(chalk.green(`  tx ${shortAddr(trade.txHash)} — success`));
  }
  await p.hold("Continue");
  return trade;
};

const runRefusal = async (
  deps: ScenarioDeps,
  mode: PaceMode,
  attemptedCents: number,
  capCents: number,
  trade: ExecutedSwap,
): Promise<void> => {
  const p = paced(mode);

  // Phase 7 — the air changes here: a different banner, no typewriter, so the
  // refusal reads as a hard stop, not a step.
  displayPhaseBanner("Phase 7: REFUSED — Nothing Signed", "red");
  console.log(chalk.white("\n  Agent proposes: fabric softener, jumbo multipack (3)."));
  stockLine("Fabric softener", 0, 6, "bundle of 3");
  console.log(chalk.white(`\n  Cost ≈ ${usd(attemptedCents)}.`));
  await p.hold("Continue");

  console.log(chalk.bold.white("\n  > yes"));
  // The user consented; the proof still refuses. Immediate, no typewriter.
  await sleep(ms(Math.round(PACING.gateBeatMs / 2), mode));
  refusalCard(attemptedCents, capCents, trade.reason ?? "USD_LIMIT_EXCEEDED");
  console.log(
    chalk.dim(
      `\n  (user said yes · agent still did not sign · ${trade.ok ? "unexpected" : "proof won"})`,
    ),
  );
  await p.hold("Continue");
  const closing = wrapWords(refusalMessage(trade.reason ?? "USD_LIMIT_EXCEEDED"), 66, "");
  const quoted = closing.map((line, i) => (i === 0 ? `  Agent: "${line}` : `          ${line}`));
  const last = quoted.length - 1;
  console.log(chalk.white(`\n${quoted.map((line, i) => (i === last ? `${line}"` : line)).join("\n")}`));
  await p.hold("Continue to summary");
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
  await paced(mode).hold("Continue");

  const ok = await runSuccess(deps, mode, input.spendUsd, initial, input.capCents);

  // The over-cap basket really goes through the gate too, so its reason is
  // what the runner returned (USD_LIMIT_EXCEEDED), not a guess.
  const over = await deps.trade(input.overCents);
  await runRefusal(deps, mode, input.overCents, input.capCents, over);

  return {
    successUsd: ok.ok ? Number(ok.usdAmount) : 0,
    refused: true,
    ...(ok.txHash === undefined ? {} : { txHash: ok.txHash }),
  };
};

export { typewriter };

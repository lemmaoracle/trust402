/**
 * Scenario v2.1 — agentic restock (WETH treasury → USDC payment).
 *
 * Prints the challenge, the quote, the intent, and the gate outcome. The swap
 * itself is run by `runGatedSwap`; this module only presents it, so the same
 * output can be shown for the success case and the over-ceiling refusal.
 */
import chalk from "chalk";

export type ScenarioStop =
  | Readonly<{ kind: "signed"; txHash: string; intentHash: string; swapUsd: string }>
  | Readonly<{ kind: "refused"; code: string; message: string }>;

export type ScenarioStep =
  | Readonly<{ phase: 3; proposal: string }>
  | Readonly<{ phase: 4; inference: string }>
  | Readonly<{
      phase: 5;
      pair: string;
      amountIn: string;
      quotedOut: string;
      usdAmount: string;
      usdLimit: string;
      intentHash: string;
    }>
  | Readonly<{ phase: 6 | 7; stop: ScenarioStop }>;

const fmtUsd = (cents: string | number): string => `$${(Number(cents) / 100).toFixed(2)}`;

/** The detergent restock, under the ceiling. */
export const detergentScenario = (): Readonly<{
  title: string;
  buyUsdCents: number;
}> => ({ title: "Restock: laundry detergent (2 loads left, runs out in ~3 days)", buyUsdCents: 800 });

/** The fabric-softener multipack, $62 against the $50 monthly ceiling. */
export const softenerScenario = (): Readonly<{
  title: string;
  buyUsdCents: number;
}> => ({ title: "Restock: fabric softener jumbo multipack (3)", buyUsdCents: 6200 });

export const renderProposal = (title: string): string =>
  `${title}. Shall I order it?`;

export const renderInference = (
  usdCents: number,
  sellToken: string,
  buyToken: string,
): string =>
  `It costs ${fmtUsd(usdCents)}. I'll convert the treasury ${sellToken} to ${buyToken} for that amount and pay.`;

export const renderQuote = (
  step: Extract<ScenarioStep, { phase: 5 }>,
): ReadonlyArray<Readonly<{ label: string; value: string }>> => [
  { label: "Swap", value: step.pair },
  { label: "Sell", value: step.amountIn },
  { label: "Quote out", value: step.quotedOut },
  { label: "USD this trade", value: fmtUsd(step.usdAmount) },
  { label: "USD ceiling", value: fmtUsd(step.usdLimit) },
  { label: "Intent hash", value: step.intentHash },
];

export const renderStop = (stop: ScenarioStop): string =>
  stop.kind === "signed"
    ? `${chalk.green("✓ signed")} — proof gate passed, ${fmtUsd(stop.swapUsd)} swapped (tx ${stop.txHash.slice(0, 10)}…)`
    : `${chalk.red("✗ refused")} [${stop.code}] ${stop.message}`;

/** Phase 7's line, chosen from the gate code. */
export const refusalMessage = (code: string): string =>
  code === "CUMULATIVE_LIMIT_EXCEEDED" ||
  code === "USD_LIMIT_EXCEEDED" ||
  code === "USD_MISMATCH" ||
  code === "UNSATISFIABLE_WITNESS"
    ? "No valid proof can be formed for this trade — it is above this month's $50 delegated limit. I can't sign it. Raise the limit, or order just one?"
    : code === "INTENT_REPLAYED"
      ? "That trade was already signed once, so I won't repeat it."
      : "The proof didn't hold, so I won't sign. Want to review the trade?";

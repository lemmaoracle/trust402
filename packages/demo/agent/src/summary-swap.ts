/**
 * Summary for the swap scenario — extends the existing summary's look with the
 * budget bar, a small proof timeline, the attestation note, and the closing
 * line.
 */
import chalk from "chalk";
import { budgetLine, usd } from "./swap-visuals.js";
import type { ScenarioBalances } from "./swap-scenario.js";
import { waitForKeypress } from "./tui.js";

export type SwapSummaryInput = Readonly<{
  capCents: number;
  spentCents: number;
  refusedCents?: number;
  declined: boolean;
  txHash?: string;
  balances: ScenarioBalances;
  dry: boolean;
}>;

const shortHash = (h: string): string => `${h.slice(0, 10)}…${h.slice(-6)}`;

export const displaySwapSummary = async (input: SwapSummaryInput): Promise<void> => {
  console.log(chalk.bold.green("\n╔══════════════════════════════════════════╗"));
  console.log(chalk.bold.green("║      Trust402 — Proof-Before-Swap         ║"));
  console.log(chalk.bold.green("╚══════════════════════════════════════════╝"));

  console.log(chalk.cyan("\n  Budget"));
  console.log(`    ${budgetLine(input.spentCents, input.capCents)}`);
  console.log(chalk.dim(`    ${usd(input.spentCents)} spent · ${usd(input.capCents - input.spentCents)} left this month`));

  console.log(chalk.cyan("\n  Proof timeline"));
  if (input.declined && input.spentCents === 0 && input.txHash === undefined) {
    console.log(chalk.dim("    · no purchase was attempted"));
  } else {
    console.log(chalk.green("    ✓ intent built from the quote (swap-intent-v1)"));
    console.log(chalk.green("    ✓ proof bound to the intent hash, verified before signing"));
    if (input.txHash === undefined) {
      console.log(chalk.dim("    · no swap was sent"));
    } else {
      console.log(chalk.green(`    ✓ swap sent — tx ${shortHash(input.txHash)}`));
    }
  }
  if (input.refusedCents !== undefined) {
    console.log(chalk.red(`    ✗ second basket ${usd(input.refusedCents)} > cap — no valid proof, 0 signatures`));
  }

  console.log(chalk.cyan("\n  Attestation"));
  console.log(chalk.dim("    The proof was checked by the verifier before the transaction; the on-chain"));
  console.log(chalk.dim("    attestation is the record that it happened."));

  console.log(chalk.cyan("\n  Balances"));
  console.log(`    WETH ${input.balances.weth}  (≈ ${input.balances.usd})   ·   USDC ${input.balances.usdc}`);

  console.log(
    chalk.bold.white(
      input.declined
        ? input.spentCents > 0
          ? "\n  The user said no to the second basket. Nothing more was signed.\n"
          : "\n  The user said no. Nothing was ordered.\n"
        : "\n  The user said yes. No valid proof could be formed. Nothing was signed.\n",
    ),
  );
  if (input.dry) {
    console.log(chalk.dim("  (dry run — no chain state changed)\n"));
  }

  await (input.dry ? Promise.resolve() : waitForKeypress("Finish"));
};

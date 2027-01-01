/**
 * Show visuals for the swap scenario — the primitives the phases share.
 *
 * Everything here is frame-based text so it reads on a 720p+ recording: a
 * delegation contract box, the budget bar, a stock meter, a quote/intent
 * card, a sequence of check marks that light up one at a time, and a
 * refusal card. Colour never carries meaning alone: every verdict also has a
 * ✓ / ✗ glyph.
 */
import chalk from "chalk";
import { typewriter } from "./tui.js";
import { PACING, type PaceMode, ms, sleep, typeDelay } from "./pacing.js";

const RULE = "─".repeat(62);

/** Shorten an address for display. */
export const shortAddr = (addr: string): string =>
  addr.length <= 12 ? addr : `${addr.slice(0, 6)}…${addr.slice(-4)}`;

/**
 * Show a URL without the scheme, fitted to `maxWidth`.
 * Long paths/hashes keep the head and as many leading characters as fit.
 */
export const compactUrl = (url: string, maxWidth: number): string => {
  const bare = url.replace(/^https?:\/\//, "");
  if (bare.length <= maxWidth) return bare;
  const slash = bare.lastIndexOf("/");
  const head = slash === -1 ? "" : bare.slice(0, slash + 1);
  const tail = slash === -1 ? bare : bare.slice(slash + 1);
  const remaining = maxWidth - head.length - 1; // room for the ellipsis
  return remaining <= 0
    ? `${bare.slice(0, Math.max(0, maxWidth - 1))}…`
    : `${head}${tail.slice(0, remaining)}…`;
};

/** Format USD cents. */
export const usd = (cents: number): string => `$${(cents / 100).toFixed(2)}`;

/** A boxed title bar (looks like a clause heading). */
const heading = (title: string): void => {
  const pad = Math.max(0, 60 - title.length);
  console.log(chalk.bold.white(`┌${"─".repeat(62)}┐`));
  console.log(chalk.bold.white(`│ ${title}${" ".repeat(pad)} │`));
  console.log(chalk.bold.white(`└${"─".repeat(62)}┘`));
};

/**
 * A filled/empty progress bar of `width` cells. Used for the budget and stock
 * meters so the numbers have a shape.
 */
export const bar = (
  filled: number,
  total: number,
  width = 22,
  full: string,
  empty: string,
): string => {
  const cells = Math.max(0, Math.min(width, Math.round((filled / total) * width)));
  return `${full.repeat(cells)}${empty.repeat(width - cells)}`;
};

export const budgetLine = (spentCents: number, capCents: number, width = 22): string =>
  `Budget ${usd(spentCents)} ${chalk.green(bar(spentCents, capCents, width, "━", "─"))} ${usd(capCents)}`;

/**
 * Phase 1–2: the delegation, drawn as a signed contract so the $50 cap is a
 * clause, not a setting. The dollar figure is the strongest line here because
 * Phase 7 pays it off.
 */
export const delegationContract = (
  input: Readonly<{ capCents: number; allowedPayTo: string; balanceWeth: string; balanceUsd: string }>,
): void => {
  heading("DELEGATION CONTRACT");
  console.log(chalk.white(`│  Scope      Household restock only (groceries, household)`));
  console.log(chalk.white(`│  Recipient  ${input.allowedPayTo} only`));
  console.log(chalk.bold.yellow(`│  Monthly cap ${chalk.bgYellow.black.bold(` ${usd(input.capCents)} `)} — hard ceiling`));
  console.log(chalk.white(`│  Treasury   ${input.balanceWeth} WETH  (≈ ${input.balanceUsd})`));
  console.log(chalk.white(`│  Signed by  the user — the agent cannot raise this`));
  console.log(chalk.dim(`└${"─".repeat(62)}┘`));
  console.log(`  ${budgetLine(0, input.capCents)}`);
};

/** Phase 3: the agent noticing the detergent is low. */
export const stockLine = (item: string, loads: number, of: number, note: string): void => {
  const meter = bar(loads, of, 8, "▓", "░");
  console.log(`  ${chalk.cyan(item)} ${meter} ${String(loads)} loads left — ${note}`);
};

/** Phase 5: the quote + intent card. Returns the rows so it can be reprinted. */
export type QuoteCard = Readonly<{
  pair: string;
  sell: string;
  quoteOut: string;
  usdAmount: string;
  usdCap: string;
  recipient: string;
  deadline: string;
  intentHash: string;
}>;

export const quoteCard = (c: QuoteCard): void => {
  heading("WHAT I AM ABOUT TO SIGN");
  console.log(chalk.white(`│  Swap        ${c.pair}`));
  console.log(chalk.white(`│  Sell        ${c.sell}`));
  console.log(chalk.white(`│  Receive     ${c.quoteOut}`));
  console.log(chalk.white(`│  USD value   ${c.usdAmount}  (cap ${c.usdCap})`));
  console.log(chalk.white(`│  Recipient   ${shortAddr(c.recipient)}  (my wallet)`));
  console.log(chalk.white(`│  Valid until ${c.deadline}`));
  console.log(chalk.dim(`│  Intent      ${c.intentHash.slice(0, 18)}…`));
  console.log(chalk.dim(`└${"─".repeat(62)}┘`));
};

/**
 * Phase 6: light checks up one at a time. `lines` are already-labelled steps;
 * each becomes a spinner-ish wait then a ✓. The final one is highlighted.
 */
export const tickThrough = async (
  lines: ReadonlyArray<string>,
  mode: PaceMode,
): Promise<void> => {
  await lines.reduce(async (prev, line) => {
    await prev;
    process.stdout.write(chalk.dim(`  ⋯ ${line}`));
    await sleep(ms(PACING.tickMs, mode));
    process.stdout.write(`\r  ${chalk.green("✓")} ${line}\n`);
  }, Promise.resolve());
};

/** Phase 6 gate beat: hold on the verdict so it can be read. */
export const gateVerdict = async (
  passed: boolean,
  detail: string,
  mode: PaceMode,
): Promise<void> => {
  await sleep(ms(PACING.gateBeatMs, mode));
  console.log(
    passed
      ? chalk.bgGreen.black.bold(` ✓ PROOF PASSED `) + chalk.green(`  ${detail}`)
      : chalk.bgRed.white.bold(` ✗ PROOF REJECTED `) + chalk.red(`  ${detail}`),
  );
};

/** Phase 7: the refusal card — numbers first, code second. */
export const refusalCard = (
  attemptedCents: number,
  capCents: number,
  code: string,
): void => {
  heading("NO VALID PROOF — NOTHING SIGNED");
  console.log(
    chalk.bold.red(`│  ${usd(attemptedCents)} > ${usd(capCents)} delegated cap`),
  );
  console.log(
    chalk.white("│  No witness satisfies the circuit — proof cannot be formed."),
  );
  console.log(chalk.white(`│  Signatures: 0 — nothing was signed.`));
  console.log(chalk.dim(`│  ${code}`));
  console.log(chalk.dim(`└${"─".repeat(62)}┘`));
};

/** Typewriter wrapper that honours the pace. */
export const say = (text: string, mode: PaceMode): Promise<void> =>
  typewriter(text, { delay: typeDelay(mode) });

/** Blink a terminal cursor while the agent is thinking, then clear the line. */
export const agentThinking = async (): Promise<void> => {
  const cycles = Math.max(
    1,
    Math.ceil(PACING.thinkingMs / (PACING.cursorBlinkMs * 2)),
  );

  process.stdout.write("  ");
  await Array.from({ length: cycles }).reduce<Promise<void>>(
    (previous) =>
      previous.then(async () => {
        process.stdout.write(chalk.dim("▌"));
        await sleep(PACING.cursorBlinkMs);
        process.stdout.write("\r\x1b[2K  ");
        await sleep(PACING.cursorBlinkMs);
      }),
    Promise.resolve(),
  );
  process.stdout.write("\r\x1b[2K");
};

export { RULE };

/**
 * Show pacing — one place to tune the demo for the 2–4 minute video.
 *
 * Timings are in milliseconds. `DRY` is a scale factor: the dry run and tests
 * use the same sequence of beats but faster, so the rehearsal looks the same
 * without the wait. Keep the relative shape; change the numbers to fit time.
 */
export const PACING = {
  /** Scale applied to every wait/typewriter delay. 1 = filming speed. */
  scale: Number(process.env.DEMO_PACE ?? "1"),
  /** Per-character delay for typewriter text. */
  typewriterMs: 36,
  /** How long the agent appears to think before a response. */
  thinkingMs: 2000,
  /** Half-cycle of the blinking cursor while the agent is thinking. */
  cursorBlinkMs: 350,
  /** Minimum time a spinner stays visible, so it reads on video. */
  spinnerMinMs: 1200,
  /** Short pause after a banner appears. */
  afterBannerMs: 350,
  /** Pause before a gate decision is announced (the beat for the verdict). */
  gateBeatMs: 1400,
  /** Pause between "check" ticks in a success sequence. */
  tickMs: 550,
  /** How much the dry run speeds things up. */
  dryScale: 0.15,
};

export type PaceMode = "film" | "dry";

export const scaleFor = (mode: PaceMode): number =>
  PACING.scale * (mode === "dry" ? PACING.dryScale : 1);

export const ms = (base: number, mode: PaceMode): number =>
  Math.round(base * scaleFor(mode));

export const typeDelay = (mode: PaceMode): number =>
  Math.max(0, Math.round(PACING.typewriterMs * scaleFor(mode)));

export const sleep = (durationMs: number): Promise<void> =>
  durationMs <= 0
    ? Promise.resolve()
    : new Promise((resolve) => setTimeout(resolve, durationMs));

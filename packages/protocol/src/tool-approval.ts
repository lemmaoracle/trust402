/**
 * Pre-tool approval ledger — the seam between a harness hook and the signer
 * gate.
 *
 * A `PreToolUse` hook (Claude Code) or `tool.execute.before` plugin (OpenCode)
 * evaluates the tool call *before* the harness runs it. When the swap intent
 * passes, the hook records the exact intent (including its salt) plus a nonce.
 * The tool that owns the signing key then wires `approvedIntentGuard` into the
 * signer gate's `replayGuard` slot, so a signature is only produced for an
 * intent a hook already approved. The signer gate still re-checks the proof and
 * the USD value right before signing, as before.
 *
 * The hook is the meaning-layer checkpoint; the signature gate is the
 * foundation. The wallet key stays inside the gated tool — the hook never holds
 * it.
 */
import type { SwapIntent } from "./swap-intent.js";
import { unixSecondsNow } from "./wrap-signer-with-proof.js";
import type { SwapGateReplayGuard } from "./wrap-signer-with-proof.js";

export type SwapToolApproval = Readonly<{
  /** Salted swap-intent hash the signer gate checks. */
  intentHash: `0x${string}`;
  /** Unsalted intent hash, retained for compatibility and audit. */
  intentId: `0x${string}`;
  /** Coarse trade key, stable across quotes, salts, and expiry times. */
  tradeId: `0x${string}`;
  /** The exact intent, including the salt, so both sides hash the same bytes. */
  intent: SwapIntent;
  /** Random nonce recorded with the approval (audit / correlation). */
  nonce: string;
  /** Quote-time USD value, cents, copied for a cheap guard-side cross-check. */
  usdAmount: string;
  /** Tool name the hook evaluated (e.g. `mcp__uniswap__swap`). */
  tool: string;
  /** Unix seconds when the approval was recorded. */
  recordedAt: number;
  /** Number of signatures already allowed by this approval. */
  uses: number;
}>;

export type SwapToolApprovalLedger = Readonly<{
  record: (approval: SwapToolApproval) => Promise<boolean>;
  lookup: (intentHash: `0x${string}`) => Promise<SwapToolApproval | undefined>;
  lookupByIntentId: (
    intentId: `0x${string}`,
  ) => Promise<SwapToolApproval | undefined>;
  lookupByTradeId: (
    tradeId: `0x${string}`,
  ) => Promise<SwapToolApproval | undefined>;
  /** Allow one more signature while uses < maxSignatures. */
  use: (intentHash: `0x${string}`, maxSignatures: number) => Promise<boolean>;
  /** Remove an approval (used when a single-signature tool consumes it). */
  consume: (intentHash: `0x${string}`) => Promise<boolean>;
}>;

export const latestSwapToolApproval = (
  approvals: ReadonlyArray<SwapToolApproval>,
  matches: (approval: SwapToolApproval) => boolean,
): SwapToolApproval | undefined =>
  approvals.reduce<SwapToolApproval | undefined>(
    (latest, approval) =>
      matches(approval) &&
      (latest === undefined || approval.recordedAt >= latest.recordedAt)
        ? approval
        : latest,
    undefined,
  );

/* eslint-disable-next-line functional/functional-parameters -- zero-arg factory */
export const createInMemoryApprovalLedger = (): SwapToolApprovalLedger => {
  /* eslint-disable functional/no-expression-statements, functional/no-conditional-statements -- mutable demo store */
  const byHash = new Map<string, SwapToolApproval>();
  /* eslint-disable-next-line functional/functional-parameters -- zero-arg view over the store */
  const values = (): ReadonlyArray<SwapToolApproval> =>
    Array.from(byHash.values());
  return {
    record: (approval) => {
      const key = approval.intentHash.toLowerCase();
      const duplicate = byHash.has(key);
      if (!duplicate) byHash.set(key, { ...approval, uses: 0 });
      return Promise.resolve(!duplicate);
    },
    lookup: (intentHash) =>
      Promise.resolve(byHash.get(intentHash.toLowerCase())),
    lookupByIntentId: (intentId) =>
      Promise.resolve(
        latestSwapToolApproval(
          values(),
          (approval) =>
            approval.intentId.toLowerCase() === intentId.toLowerCase(),
        ),
      ),
    lookupByTradeId: (tradeId) =>
      Promise.resolve(
        latestSwapToolApproval(
          values(),
          (approval) => approval.tradeId.toLowerCase() === tradeId.toLowerCase(),
        ),
      ),
    use: (intentHash, maxSignatures) => {
      const key = intentHash.toLowerCase();
      const found = byHash.get(key);
      if (found === undefined || found.uses >= maxSignatures) {
        return Promise.resolve(false);
      }
      byHash.set(key, { ...found, uses: found.uses + 1 });
      return Promise.resolve(true);
    },
    consume: (intentHash) => {
      const key = intentHash.toLowerCase();
      const found = byHash.get(key);
      if (found === undefined) return Promise.resolve(false);
      byHash.delete(key);
      return Promise.resolve(true);
    },
  };
  /* eslint-enable functional/no-expression-statements, functional/no-conditional-statements */
};

export type ApprovedIntentGuardOptions = Readonly<{
  /** Unix seconds. Defaults to the wall clock. */
  now?: () => number;
  /** Reject approvals older than this. Omit to keep them until consumed. */
  maxAgeSeconds?: number;
  /** Remove the approval after its first signature. */
  consume?: boolean;
  /** Cap signatures per approval (2 for Permit2 approval + swap transaction). */
  maxSignatures?: number;
}>;

const nowSeconds = (now: () => number): number => Math.floor(now());

export const approvedIntentGuard = (
  approvals: SwapToolApprovalLedger,
  options: ApprovedIntentGuardOptions = {},
): SwapGateReplayGuard => {
  const now = options.now ?? unixSecondsNow;
  return (input) =>
    approvals.lookup(input.intentHash).then((approval) => {
      const fresh =
        approval !== undefined &&
        Number(approval.usdAmount) === input.usdAmount &&
        (options.maxAgeSeconds === undefined ||
          nowSeconds(now) - approval.recordedAt <= options.maxAgeSeconds);
      return fresh
        ? options.consume === true
          ? approvals.consume(input.intentHash)
          : options.maxSignatures === undefined
            ? true
            : approvals.use(input.intentHash, options.maxSignatures)
        : false;
    });
};

export const composeReplayGuards = (
  guards: ReadonlyArray<SwapGateReplayGuard>,
): SwapGateReplayGuard => (input) =>
  guards.reduce<Promise<boolean>>(
    (previous, guard) => previous.then((ok) => (ok ? guard(input) : false)),
    Promise.resolve(true),
  );

/**
 * Swap gate wiring for the demo agent.
 *
 * Builds the `verify` / `confirmUsd` / `replayGuard` / `registeredCommitment`
 * hooks that `wrapSignerWithProof` expects, from the pieces the demo has: the
 * identity artifact, a registry of registered commitments, a lemma client, and
 * a persisted ledger.
 *
 * Credential validity (B2) is checked here too: the swap proof cannot show
 * expiry/revocation, so the gate checks the credential's lifecycle alongside it.
 */
import { proofs } from "@lemmaoracle/sdk";
import type { LemmaClient, ProveOutput } from "@lemmaoracle/sdk";
import type { IdentityArtifact, SwapGateVerifyResult } from "@trust402/protocol";
import {
  createInMemoryLedger,
  hashSwapIntent,
  type LedgerStore,
  type SwapIntent,
  type SwapGateUSDConfirm,
} from "@trust402/protocol";
import type { PaymentGate } from "@trust402/roles";
import {
  proveSwapIntent,
  SWAP_INTENT_CIRCUIT_ID,
  swapIntentBinding,
  swapIntentWitness,
} from "@trust402/roles";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { usdCentsFromUsdcOut } from "./intent.js";

const BN254 = BigInt(
  "21888242871839275222246405745257275088548364400416034343698204186575808495617",
);

// ── Ledger persistence ─────────────────────────────────────────────────

export type PersistedLedgerFile = Readonly<{
  /** Key `${agent}:${window}` → USD cents. */
  totals: Readonly<Record<string, number>>;
}>;

/**
 * File-backed LedgerStore. Atomic enough for a demo: load on construct, write
 * after each record. The one-time-use key and the running total survive a
 * restart, which is what makes the replay guard real across demo runs.
 */
export const fileLedger = (path: string): LedgerStore => {
  const load = (): Map<string, number> => {
    if (!existsSync(path)) return new Map();
    const parsed = JSON.parse(readFileSync(path, "utf8")) as PersistedLedgerFile;
    return new Map(Object.entries(parsed.totals));
  };
  const totals = load();
  const persist = (): void => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(
      path,
      JSON.stringify({ totals: Object.fromEntries(totals) }, null, 2),
    );
  };
  return {
    spent: ({ agent, window }) =>
      Promise.resolve(totals.get(`${agent}:${window}`) ?? 0),
    record: ({ agent, window }, usdAmount) => {
      const key = `${agent}:${window}`;
      totals.set(key, (totals.get(key) ?? 0) + usdAmount);
      persist();
      return Promise.resolve();
    },
  };
};

/** Fall back to memory when no persistence path is configured. */
export const ledgerFrom = (path: string | undefined): LedgerStore =>
  path === undefined ? createInMemoryLedger() : fileLedger(path);

// ── Credential lifecycle (B2) ──────────────────────────────────────────

const nowSeconds = (): number => Math.floor(Date.now() / 1000);

const toUnixSeconds = (value: string): number => {
  if (/^\d+$/.test(value)) return Number(value);
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? 0 : Math.floor(ms / 1000);
};

export type CredentialStatus = Readonly<{
  ok: boolean;
  reason?: string;
}>;

/** Expiry / revocation from the committed credential. */
export const checkCredentialLifecycle = (
  artifact: IdentityArtifact,
  nowSec: number = nowSeconds(),
): CredentialStatus => {
  const lifecycle = artifact.commitOutput.normalized.lifecycle;
  const revoked = lifecycle.revoked === "true" || lifecycle.revoked === "1";
  const expiresAt = toUnixSeconds(lifecycle.expiresAt);
  return revoked
    ? { ok: false, reason: "credential revoked" }
    : expiresAt > 0 && expiresAt <= nowSec
      ? { ok: false, reason: "credential expired" }
      : { ok: true };
};

// ── Registry ───────────────────────────────────────────────────────────

export type CommitmentRegistry = Readonly<{
  /** Registered commitment for an agent, or undefined if not registered. */
  lookup: (agentId: string) => `0x${string}` | undefined;
}>;

export const fileRegistry = (
  path: string,
): CommitmentRegistry & Readonly<{ register: (agentId: string, commitment: `0x${string}`) => void }> => {
  const read = (): Record<string, string> =>
    existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as Record<string, string>) : {};
  return {
    lookup: (agentId) => read()[agentId] as `0x${string}` | undefined,
    register: (agentId, commitment) => {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, JSON.stringify({ ...read(), [agentId]: commitment }, null, 2));
    },
  };
};

// ── Proof (swap-intent-v5) ─────────────────────────────────────────────

export type SwapProofResult = Readonly<{
  intent: SwapIntent;
  intentHash: `0x${string}`;
  proof: ProveOutput;
}>;

export type SwapProofOptions = Readonly<{
  lemmaClient: LemmaClient;
  artifact: IdentityArtifact;
  gate: PaymentGate;
  /** Random per-intent salt given to the circuit. */
  intentSalt: string;
  /** The wallet the intent recipient must equal (checked against the bound intent). */
  agentAddress: string;
}>;

/**
 * Generate the swap-intent proof for a trade. Circuit metadata and artifacts
 * come from Lemma/IPFS, then snarkjs runs Groth16 locally in this process.
 */
export const proveSwap = (
  options: SwapProofOptions,
  intent: SwapIntent,
): Promise<SwapProofResult> => {
  const nowSec = nowSeconds();
  const witness = swapIntentWitness(
    options.gate,
    {
      root: options.artifact.commitOutput.root,
      salt: options.artifact.commitOutput.salt,
      spendLimit: options.artifact.commitOutput.normalized.financial.spendLimit,
    },
    {
      intentHash: hashOfIntent(intent),
      attemptedSpendUsd: Number(intent.usdAmount),
      intentSalt: options.intentSalt,
      validUntil: intent.validUntil,
      deadline: intent.deadline,
    },
    options.agentAddress,
    nowSec,
  );
  return proveSwapIntent(options.lemmaClient, witness).then((proof) => ({
    intent,
    intentHash: hashOfIntent(intent),
    proof,
  }));
};

const hashOfIntent = (intent: SwapIntent): `0x${string}` =>
  hashSwapIntent(intent);

/** Submit a generated swap proof to Lemma for the given document. */
export const submitSwapProof = (
  client: LemmaClient,
  docHash: string,
  proof: ProveOutput,
  chainId = 1301,
) =>
  proofs.submit(client, {
    docHash,
    circuitId: SWAP_INTENT_CIRCUIT_ID,
    proof: proof.proof,
    inputs: proof.inputs,
    onchain: true,
    chainId,
  });

/** The public inputs of a swap-intent-v5 proof, in circuit order. */
export type SwapProofPublicInputs = Readonly<{
  requiredRoleHash: string;
  maxSpend: string;
  nowSec: string;
  roleGateCommitment: string;
  credentialCommitmentPublic: string;
  intentHash: string;
  intentBinding: string;
  agentAddress: string;
  validUntil: string;
  deadline: string;
}>;

const PUBLIC_ORDER = [
  "requiredRoleHash",
  "maxSpend",
  "nowSec",
  "roleGateCommitment",
  "credentialCommitmentPublic",
  "intentHash",
  "intentBinding",
  "agentAddress",
  "validUntil",
  "deadline",
] as const;

const addressField = (address: string): string => BigInt(address).toString();

/** Map a proof's ordered public inputs to named fields. */
export const publicInputsOf = (
  proof: ProveOutput,
): SwapProofPublicInputs => {
  const values = proof.inputs as ReadonlyArray<string>;
  return PUBLIC_ORDER.reduce(
    (acc, name) => ({ ...acc, [name]: values[PUBLIC_ORDER.indexOf(name)] }),
    {} as SwapProofPublicInputs,
  );
};

/**
 * Local check of a proof's public inputs against the trade and the registry.
 *
 * Scope, stated honestly: this re-checks binding only — that the proof is
 * bound to this intent, this role gate, a registered commitment, and a live
 * credential. It does NOT re-run Groth16 verification (that is the verifier
 * contract / @lemmaoracle/verify in a future step), so a forged proof with
 * matching public inputs would pass this local check; the on-chain attestation
 * and verifier are what make the proof genuine.
 */
export const verifySwapProofPublic = (
  options: Readonly<{
    artifact: IdentityArtifact;
    gate: PaymentGate;
    registry: CommitmentRegistry;
    /** The agent wallet the proof's recipient is required to equal. */
    agentAddress: string;
    nowSec?: number;
    /** Reject a proof whose public timestamp is outside this window. */
    maxClockSkewSeconds?: number;
  }>,
  intent: SwapIntent,
  intentHash: `0x${string}`,
  proof: ProveOutput,
): SwapGateVerifyResult => {
  const inputs = publicInputsOf(proof);
  const proofNow = Number(inputs.nowSec);
  const now = options.nowSec ?? nowSeconds();
  const maxSkew = options.maxClockSkewSeconds ?? 120;
  const expectedBinding = swapIntentBinding({
    intentHash,
    attemptedSpendUsd: Number(intent.usdAmount),
    intentSalt: intent.salt,
    nowSec: proofNow,
  });

  if (!Number.isFinite(proofNow) || Math.abs(proofNow - now) > maxSkew) {
    return { ok: false, reason: "proof timestamp is stale" };
  }
  if (inputs.intentHash !== (BigInt(hashOfIntent(intent)) % BN254).toString()) {
    return { ok: false, reason: "proof is bound to a different intent" };
  }
  if (inputs.intentBinding !== expectedBinding) {
    return { ok: false, reason: "intent binding mismatch" };
  }
  if (inputs.maxSpend !== String(options.gate.maxSpend)) {
    return { ok: false, reason: "USD ceiling mismatch" };
  }
  if (inputs.agentAddress !== addressField(options.agentAddress)) {
    return { ok: false, reason: "proof is for a different agent" };
  }
  if (addressField(intent.recipient) !== addressField(options.agentAddress)) {
    return { ok: false, reason: "recipient is not the agent wallet" };
  }
  if (
    inputs.validUntil !== String(intent.validUntil) ||
    inputs.deadline !== String(intent.deadline)
  ) {
    return { ok: false, reason: "intent validity mismatch" };
  }
  if (inputs.credentialCommitmentPublic !== options.artifact.commitOutput.root) {
    return { ok: false, reason: "credential commitment mismatch" };
  }
  const registered = options.registry.lookup(options.artifact.commitOutput.normalized.identity.agentId);
  if (
    registered === undefined ||
    BigInt(registered) !== BigInt(inputs.credentialCommitmentPublic)
  ) {
    return { ok: false, reason: "credential not registered" };
  }
  const lifecycle = checkCredentialLifecycle(
    options.artifact,
    options.nowSec ?? nowSeconds(),
  );
  return lifecycle.ok
    ? { ok: true, attestation: { intentHash, proof: inputs } }
    : { ok: false, reason: lifecycle.reason };
};

/** The USD re-check hook: the quote's USD value must equal the proven amount. */
export const confirmUsdFromQuote = (
  quoteOutputAtSigning: () => string | undefined,
): SwapGateUSDConfirm => (input) => {
  const output = quoteOutputAtSigning();
  return Promise.resolve(
    output === undefined
      ? { ok: false, reason: "quote is no longer available" }
      : usdCentsFromOutput(output) === Number(input.usdAmount)
        ? { ok: true }
        : { ok: false, reason: "quote moved since the intent was built" },
  );
};

const usdCentsFromOutput = (output: string): number =>
  Math.round(usdCentsFromUsdcOut(output));

/** Day window for the ledger (UTC). */
export const utcDay = (nowSec: number): string =>
  `day:${new Date(nowSec * 1000).toISOString().slice(0, 10)}`;

/** Inputs the demo's assembled verifier needs beyond the proof itself. */
export type SwapVerifyContext = Readonly<{
  artifact: IdentityArtifact;
  gate: PaymentGate;
  agentAddress: string;
  registry: CommitmentRegistry;
  /** One-time-use store: true if this intent was already signed. */
  isUsed?: (intentHash: `0x${string}`) => boolean;
  nowSec?: number;
}>;

/**
 * The demo's assembled `verify` hook for wrapSignerWithProof.
 *
 * Adds, on top of the public-input match, three checks the swap circuit alone
 * cannot make: the trade is inside the gate ceiling, the intent has not been
 * used, and the credential is not expired or revoked. The gate maps the
 * returned reason to its own error codes (USD_LIMIT_EXCEEDED, INTENT_REPLAYED,
 * PROOF_REJECTED), which Phase 7 uses to decide what to say.
 */
export const verifySwapGate = (
  ctx: SwapVerifyContext,
  intent: SwapIntent,
  intentHash: `0x${string}`,
  proof: ProveOutput,
): Promise<SwapGateVerifyResult> => {
  const nowSec = ctx.nowSec ?? nowSeconds();
  const lifecycle = ctx.artifact.commitOutput.normalized.lifecycle;
  const revoked = lifecycle.revoked === "true" || lifecycle.revoked === "1";
  const expiresAt = toUnixSeconds(lifecycle.expiresAt);
  const expired = expiresAt > 0 && expiresAt <= nowSec;

  const reason: string | undefined =
    BigInt(intent.usdAmount) > BigInt(ctx.gate.maxSpend)
      ? "USD_LIMIT_EXCEEDED"
      : (ctx.isUsed?.(intentHash) ?? false)
        ? "INTENT_REPLAYED"
        : revoked || expired
          ? "PROOF_REJECTED"
          : undefined;
  if (reason !== undefined) {
    return Promise.resolve({ ok: false, reason });
  }

  const registered =
    ctx.registry.lookup(ctx.artifact.commitOutput.normalized.identity.agentId) !==
    undefined;
  return Promise.resolve(
    !registered
      ? { ok: false, reason: "PROOF_REJECTED" }
      : verifySwapProofPublic(
          {
            artifact: ctx.artifact,
            gate: ctx.gate,
            agentAddress: ctx.agentAddress,
            registry: ctx.registry,
            nowSec,
          },
          intent,
          intentHash,
          proof,
        ),
  );
};

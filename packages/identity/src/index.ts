import { create, prover, proofs, encrypt, documents, schemas, define } from "@lemmaoracle/sdk";
import type { LemmaClient, ProveOutput, DocumentCommitments } from "@lemmaoracle/sdk";
import { commit as agentCommit, computeCredentialCommitment } from "@lemmaoracle/agent";
import { poseidon1, poseidon2 } from "poseidon-lite";
import type {
  AgentCredential,
  AgentCredentialInput,
  NormalizedAgentCredential,
  ValidationResult,
  CommitOutput,
  SectionedCommitResult,
  ValidationError,
  ValidationErrorKind,
  CredentialOptions,
} from "@lemmaoracle/agent";

// ── Re-exported types from @lemmaoracle/agent ──────────────────────────

export type {
  AgentCredential,
  AgentCredentialInput,
  NormalizedAgentCredential,
  ValidationResult,
  CommitOutput,
  SectionedCommitResult,
  ValidationError,
  ValidationErrorKind,
  CredentialOptions,
};

// ── Constants ──────────────────────────────────────────────────────────

const CIRCUIT_ID = "agent-identity-v1";

// In-process schema definition cache (schemaId → define() promise).
// agentCommit() normalizes against the SDK's local schema registry, so the
// credential's schema must be defined() in this process before committing.
const schemaDefinitionCache = new Map<string, Promise<unknown>>();

// ── Re-exported functions from @lemmaoracle/agent ──────────────────────

export { computeCredentialCommitment };

// ── Register ──────────────────────────────────────────────────────────

export type RegisterInput = Readonly<{
  credential: AgentCredential;
  holderKey: string;
  schema?: string;
  chainId?: number;
}>;

export type RegisterOutput = Readonly<{
  docHash: string;
  cid: string;
  commitOutput: CommitOutput;
}>;

const DEFAULT_SCHEMA = "passthrough-v1";

const loadSchemaDefinition = (
  client: LemmaClient,
  schemaId: string,
): Promise<unknown> =>
  schemas
    .getById(client, schemaId)
    .then((schemaMeta) => define(schemaMeta))
    .catch((err: unknown) => {
      // Drop failed loads from the cache so a retry can fetch them again.
      // eslint-disable-next-line functional/no-expression-statements -- intentional schema cache eviction
      schemaDefinitionCache.delete(schemaId);
      return Promise.reject(err instanceof Error ? err : new Error(String(err)));
    });

const rememberSchemaDefinition = (
  schemaId: string,
  definition: Promise<unknown>,
): Promise<unknown> => {
  // eslint-disable-next-line functional/no-expression-statements -- intentional schema cache write
  schemaDefinitionCache.set(schemaId, definition);
  return definition;
};

const ensureSchemaDefined = (
  client: LemmaClient,
  schemaId: string,
): Promise<unknown> =>
  schemaDefinitionCache.get(schemaId) ??
  rememberSchemaDefinition(schemaId, loadSchemaDefinition(client, schemaId));

const fieldToBytes32 = (value: string): string => {
  const hex = BigInt(value).toString(16).padStart(64, "0");
  return `0x${hex}`;
};

const commitOutputToCommitments = (co: CommitOutput): DocumentCommitments => ({
  scheme: "poseidon" as const,
  root: fieldToBytes32(co.root),
  leaves: Object.values(co.sectionHashes).map((h: string) => fieldToBytes32(h)),
  randomness: co.salt.startsWith("0x") ? co.salt : fieldToBytes32(co.salt),
});

export const register = (
  client: LemmaClient,
  input: RegisterInput,
): Promise<RegisterOutput> => {
  const schema = input.schema ?? DEFAULT_SCHEMA;
  const chainId = input.chainId ?? 84532;

  return ensureSchemaDefined(client, input.credential.schema).then((_schemaDef) =>
    agentCommit(client, input.credential).then((commitOutput) =>
      encrypt(client, { payload: input.credential, holderKey: input.holderKey }).then(
        (enc) =>
          documents.register(client, {
            schema,
            docHash: enc.docHash,
            cid: enc.cid,
            issuerId: input.credential.provenance.issuerId,
            subjectId: input.credential.identity.subjectId,
            commitments: commitOutputToCommitments(commitOutput),
            revocation: { root: "" },
            chainId,
          }).then((_docRegistered) => ({
            docHash: enc.docHash,
            cid: enc.cid,
            commitOutput,
          })),
      ),
    ),
  );
};

// ── Prove ──────────────────────────────────────────────────────────────

export type ProveInput = Readonly<{
  commitOutput: CommitOutput;
  issuerSecretKey: string;
  mac?: string;
  issuerPublicKey?: string;
  nowSec?: string;
}>;

/** Issuer public key required by agent-identity-v1: poseidon1(issuerSecretKey). */
export const computeIssuerPublicKey = (issuerSecretKey: string): string =>
  poseidon1([BigInt(issuerSecretKey)]).toString();

/** Issuer MAC required by agent-identity-v1: poseidon2(credentialCommitment, issuerSecretKey). */
export const computeIssuerMac = (
  credentialCommitment: string,
  issuerSecretKey: string,
): string =>
  poseidon2([BigInt(credentialCommitment), BigInt(issuerSecretKey)]).toString();

const toUnixSeconds = (value: string): string => {
  const isNumeric = /^\d+$/.test(value);
  const isNone = value === "none" || value === "" || value === "0";
  const parsedMs = isNumeric || isNone ? Number.NaN : Date.parse(value);

  return isNumeric
    ? value
    : isNone || Number.isNaN(parsedMs)
      ? "0"
      : Math.floor(parsedMs / 1000).toString();
};

const commitOutputToWitness = (input: ProveInput): Readonly<Record<string, unknown>> => {
  const co = input.commitOutput;
  const n = co.normalized;
  return {
    identityHash: co.sectionHashes.identityHash,
    authorityHash: co.sectionHashes.authorityHash,
    financialHash: co.sectionHashes.financialHash,
    lifecycleHash: co.sectionHashes.lifecycleHash,
    provenanceHash: co.sectionHashes.provenanceHash,
    salt: co.salt,
    issuerSecretKey: input.issuerSecretKey,
    mac: input.mac ?? computeIssuerMac(co.root, input.issuerSecretKey),
    issuedAt: toUnixSeconds(n.lifecycle.issuedAt),
    expiresAt: toUnixSeconds(n.lifecycle.expiresAt),
    revoked: n.lifecycle.revoked === "true" ? "1" : "0",
    credentialCommitment: co.root,
    issuerPublicKey:
      input.issuerPublicKey ?? computeIssuerPublicKey(input.issuerSecretKey),
    nowSec: input.nowSec ?? Math.floor(Date.now() / 1000).toString(),
  };
};

export const prove = (
  client: LemmaClient,
  input: ProveInput,
): Promise<ProveOutput> =>
  prover.prove(client, {
    circuitId: CIRCUIT_ID,
    witness: commitOutputToWitness(input),
  });

// ── Submit ─────────────────────────────────────────────────────────────

export const submit = (
  client: LemmaClient,
  docHash: string,
  proofResult: ProveOutput,
  chainId: number = 84532,
) =>
  proofs.submit(client, {
    docHash,
    circuitId: CIRCUIT_ID,
    proof: proofResult.proof,
    inputs: proofResult.inputs,
    onchain: true,
    chainId,
  });

// ── Client factory ─────────────────────────────────────────────────────

export const connect = (apiBase: string) => (apiKey: string): LemmaClient =>
  create({ apiBase, apiKey });

import { describe, it, expect, vi, beforeEach } from "vitest";
import { poseidon1, poseidon2 } from "poseidon-lite";
import type { AgentCredential, CommitOutput } from "./index.js";
import type { ProveOutput, LemmaClient, SchemaMeta } from "@lemmaoracle/sdk";

// ── Fixtures ──────────────────────────────────────────────────────────

const sampleCred: AgentCredential = {
  schema: "agent-identity-authority-v1",
  identity: {
    agentId: "agent-0xabc123",
    subjectId: "did:lemma:agent:0xabc123",
    controllerId: "did:lemma:org:acme",
    orgId: "acme",
  },
  authority: {
    roles: [{ name: "purchaser" }, { name: "viewer" }],
    scopes: [{ name: "procurement" }, { name: "reporting" }],
    permissions: [
      { resource: "payments", action: "create" },
      { resource: "reports", action: "read" },
    ],
  },
  financial: {
    spendLimit: 50000,
    currency: "USD",
    paymentPolicy: "auto-approve-below-limit",
  },
  lifecycle: {
    issuedAt: 1745900000,
    expiresAt: 1777436000,
    revoked: false,
    revocationRef: "",
  },
  provenance: {
    issuerId: "did:lemma:org:trust-anchor",
    sourceSystem: "",
    generatorId: "",
    chainContext: {
      chainId: 1,
      network: "mainnet",
    },
  },
};

const mockCommitOutput: CommitOutput = {
  normalized: {
    schema: "agent-identity-authority-v1",
    identity: {
      agentId: "agent-0xabc123",
      subjectId: "did:lemma:agent:0xabc123",
      controllerId: "did:lemma:org:acme",
      orgId: "acme",
    },
    authority: {
      roles: "purchaser,viewer",
      scopes: "procurement,reporting",
      permissions: "payments:create,reports:read",
    },
    financial: {
      spendLimit: "50000",
      currency: "USD",
      paymentPolicy: "auto-approve-below-limit",
    },
    lifecycle: {
      issuedAt: "1745900000",
      expiresAt: "1777436000",
      revoked: "false",
      revocationRef: "",
    },
    provenance: {
      issuerId: "did:lemma:org:trust-anchor",
      sourceSystem: "",
      generatorId: "",
      chainId: "1",
      network: "mainnet",
    },
  },
  root: "1234567890123456789012345678901234567890123456789012345678901234",
  sectionHashes: {
    identityHash: "1111111111111111111111111111111111111111111111111111111111111111",
    authorityHash: "2222222222222222222222222222222222222222222222222222222222222222",
    financialHash: "3333333333333333333333333333333333333333333333333333333333333333",
    lifecycleHash: "4444444444444444444444444444444444444444444444444444444444444444",
    provenanceHash: "5555555555555555555555555555555555555555555555555555555555555555",
  },
  salt: "0xabcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789",
};

const mockProveOutput: ProveOutput = {
  proof: "mock-proof-string",
  inputs: ["1234567890123456789012345678901234567890123456789012345678901234"],
};

const mockSubmission = { txHash: "0xabc123def456", status: "submitted" };
const mockClient = { apiKey: "test" } as unknown as LemmaClient;

// ── Mocks ─────────────────────────────────────────────────────────────

const mockProve = vi.fn().mockResolvedValue(mockProveOutput);
const mockSubmit = vi.fn().mockResolvedValue(mockSubmission);
const mockAgentCommit = vi.fn().mockResolvedValue(mockCommitOutput);
const mockCreate = vi.fn().mockReturnValue(mockClient);
const mockDefine = vi.fn().mockResolvedValue({ id: "mock-schema", normalize: vi.fn() });
const mockGetSchemaById = vi.fn();
const mockEncrypt = vi.fn().mockResolvedValue({ docHash: "0xdoc", cid: "bafy-doc", encrypted: {} });
const mockDocumentsRegister = vi.fn().mockResolvedValue({ ok: true });

vi.mock("@lemmaoracle/sdk", () => ({
  create: mockCreate,
  define: mockDefine,
  schemas: { getById: mockGetSchemaById },
  encrypt: mockEncrypt,
  documents: { register: mockDocumentsRegister },
  prover: { prove: mockProve },
  proofs: { submit: mockSubmit },
}));

vi.mock("@lemmaoracle/agent", () => ({
  commit: mockAgentCommit,
  computeCredentialCommitment: vi.fn(),
  credential: vi.fn(),
  validate: vi.fn(),
}));

// ── Tests ─────────────────────────────────────────────────────────────

describe("register", () => {
  beforeEach(() => {
    mockAgentCommit.mockClear();
    mockDefine.mockClear();
    mockGetSchemaById.mockReset();
    mockEncrypt.mockClear();
    mockDocumentsRegister.mockClear();
    mockGetSchemaById.mockImplementation((_client: unknown, id: string) =>
      Promise.resolve({ id } as unknown as SchemaMeta),
    );
  });

  it("fetches and define()s the credential schema before committing", async () => {
    const { register } = await import("./index.js");
    const schemaId = "test-schema-register-defines-first";
    const cred: AgentCredential = { ...sampleCred, schema: schemaId };

    const result = await register(mockClient, { credential: cred, holderKey: "0x02abcd" });

    expect(mockGetSchemaById).toHaveBeenCalledWith(mockClient, schemaId);
    expect(mockDefine).toHaveBeenCalledWith({ id: schemaId });
    expect(mockAgentCommit).toHaveBeenCalledWith(mockClient, cred);
    expect(mockDefine.mock.invocationCallOrder[0]).toBeLessThan(
      mockAgentCommit.mock.invocationCallOrder[0],
    );
    expect(mockDocumentsRegister).toHaveBeenCalled();
    expect(result).toEqual({
      docHash: "0xdoc",
      cid: "bafy-doc",
      commitOutput: mockCommitOutput,
    });
  });

  it("reuses a cached schema definition on subsequent register calls", async () => {
    const { register } = await import("./index.js");
    const schemaId = "test-schema-register-cached";
    const cred: AgentCredential = { ...sampleCred, schema: schemaId };

    await register(mockClient, { credential: cred, holderKey: "0x02abcd" });
    await register(mockClient, { credential: cred, holderKey: "0x02abcd" });

    expect(mockGetSchemaById).toHaveBeenCalledTimes(1);
    expect(mockDefine).toHaveBeenCalledTimes(1);
    expect(mockAgentCommit).toHaveBeenCalledTimes(2);
  });

  it("evicts a failed schema load from the cache so a retry can succeed", async () => {
    const { register } = await import("./index.js");
    const schemaId = "test-schema-register-retry";
    const cred: AgentCredential = { ...sampleCred, schema: schemaId };

    mockGetSchemaById.mockRejectedValueOnce(new Error("IPFS gateway unavailable"));

    await expect(
      register(mockClient, { credential: cred, holderKey: "0x02abcd" }),
    ).rejects.toThrow("IPFS gateway unavailable");
    expect(mockAgentCommit).not.toHaveBeenCalled();

    await expect(
      register(mockClient, { credential: cred, holderKey: "0x02abcd" }),
    ).resolves.toMatchObject({ docHash: "0xdoc" });
    expect(mockGetSchemaById).toHaveBeenCalledTimes(2);
  });
});

describe("prove", () => {
  beforeEach(() => {
    mockProve.mockClear();
  });

  it("delegates to prover.prove with agent-identity-v1 circuit and commitOutput as witness", async () => {
    const { prove } = await import("./index.js");

    const mockProveInput = {
      commitOutput: mockCommitOutput,
      issuerSecretKey: "0x1",
      mac: "0x2",
      issuerPublicKey: "0x3",
    };

    const result = await prove(mockClient, mockProveInput);

    expect(mockProve).toHaveBeenCalledWith(mockClient, {
      circuitId: "agent-identity-v1",
      witness: {
        identityHash: mockCommitOutput.sectionHashes.identityHash,
        authorityHash: mockCommitOutput.sectionHashes.authorityHash,
        financialHash: mockCommitOutput.sectionHashes.financialHash,
        lifecycleHash: mockCommitOutput.sectionHashes.lifecycleHash,
        provenanceHash: mockCommitOutput.sectionHashes.provenanceHash,
        salt: mockCommitOutput.salt,
        issuerSecretKey: "0x1",
        mac: "0x2",
        issuedAt: mockCommitOutput.normalized.lifecycle.issuedAt,
        expiresAt: mockCommitOutput.normalized.lifecycle.expiresAt,
        revoked: "0",
        credentialCommitment: mockCommitOutput.root,
        issuerPublicKey: "0x3",
        nowSec: expect.any(String),
      },
    });
    expect(result).toEqual(mockProveOutput);
  });

  it("computes mac and issuerPublicKey from commitOutput.root and issuerSecretKey when omitted", async () => {
    const { prove } = await import("./index.js");

    await prove(mockClient, {
      commitOutput: mockCommitOutput,
      issuerSecretKey: "1",
    });

    const witness = mockProve.mock.calls[0]?.[1]?.witness as Record<string, string>;
    const expectedMac = poseidon2([BigInt(mockCommitOutput.root), 1n]).toString();
    const expectedPubKey = poseidon1([1n]).toString();

    expect(witness.issuerSecretKey).toBe("1");
    expect(witness.issuerPublicKey).toBe(expectedPubKey);
    expect(witness.mac).toBe(expectedMac);
    expect(witness.credentialCommitment).toBe(mockCommitOutput.root);

    // Circuit constraint check: poseidon2([credentialCommitment, issuerSecretKey]) === mac
    // and poseidon1([issuerSecretKey]) === issuerPublicKey.
    expect(
      poseidon2([BigInt(witness.credentialCommitment), BigInt(witness.issuerSecretKey)]).toString(),
    ).toBe(witness.mac);
    expect(poseidon1([BigInt(witness.issuerSecretKey)]).toString()).toBe(witness.issuerPublicKey);
  });

  it("supports hex-encoded issuerSecretKey and credential root", async () => {
    const { prove } = await import("./index.js");
    const root = "12345678901234567890";
    const hexRootCommit: CommitOutput = { ...mockCommitOutput, root: `0x${BigInt(root).toString(16)}` };

    await prove(mockClient, {
      commitOutput: hexRootCommit,
      issuerSecretKey: "0x10",
    });

    const witness = mockProve.mock.calls[0]?.[1]?.witness as Record<string, string>;
    expect(witness.issuerPublicKey).toBe(poseidon1([16n]).toString());
    expect(witness.mac).toBe(poseidon2([BigInt(root), 16n]).toString());
  });

  it("exports computeIssuerPublicKey and computeIssuerMac helpers", async () => {
    const { computeIssuerPublicKey, computeIssuerMac } = await import("./index.js");
    expect(computeIssuerPublicKey("1")).toBe(poseidon1([1n]).toString());
    expect(computeIssuerMac(mockCommitOutput.root, "1")).toBe(
      poseidon2([BigInt(mockCommitOutput.root), 1n]).toString(),
    );
  });

  it("is exported as a function", async () => {
    const { prove } = await import("./index.js");
    expect(typeof prove).toBe("function");
  });
});

describe("submit", () => {
  beforeEach(() => {
    mockSubmit.mockClear();
  });

  it("delegates to proofs.submit with agent-identity-v1 circuitId", async () => {
    const { submit } = await import("./index.js");

    await submit(mockClient, "docHash123", mockProveOutput);

    expect(mockSubmit).toHaveBeenCalledWith(mockClient, {
      docHash: "docHash123",
      circuitId: "agent-identity-v1",
      proof: mockProveOutput.proof,
      inputs: mockProveOutput.inputs,
      onchain: true,
      chainId: 84532,
    });
  });

  it("forwards an explicit chainId override", async () => {
    const { submit } = await import("./index.js");
    await submit(mockClient, "docHash123", mockProveOutput, 8453);
    expect(mockSubmit).toHaveBeenCalledWith(mockClient, {
      docHash: "docHash123",
      circuitId: "agent-identity-v1",
      proof: mockProveOutput.proof,
      inputs: mockProveOutput.inputs,
      onchain: true,
      chainId: 8453,
    });
  });

  it("is exported as a function", async () => {
    const { submit } = await import("./index.js");
    expect(typeof submit).toBe("function");
  });
});

describe("connect", () => {
  it("returns a curried function that creates a LemmaClient", async () => {
    const { connect } = await import("./index.js");
    const factory = connect("https://example.com");
    expect(typeof factory).toBe("function");
    const client = factory("test-api-key");
    expect(client).toBeTruthy();
    expect(mockCreate).toHaveBeenCalledWith({ apiBase: "https://example.com", apiKey: "test-api-key" });
  });
});

describe("re-exported types", () => {
  it("AgentCredential is importable", () => {
    const cred: AgentCredential = sampleCred;
    expect(cred.schema).toBe("agent-identity-authority-v1");
  });

  it("CommitOutput is importable", () => {
    const output: CommitOutput = mockCommitOutput;
    expect(output.root).toBeTruthy();
    expect(output.sectionHashes).toBeTruthy();
    expect(output.salt).toBeTruthy();
  });
});

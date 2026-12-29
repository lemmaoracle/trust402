import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ── Mocks (must be before importing cli) ────────────────────────────────

vi.mock("@lemmaoracle/sdk", () => ({
  create: vi.fn().mockReturnValue({ apiKey: "test" }),
  prover: { prove: vi.fn().mockResolvedValue({ proof: "mock-proof", inputs: ["123", "456"] }) },
  proofs: { submit: vi.fn().mockResolvedValue({ txHash: "0xabc", status: "submitted" }) },
}));

vi.mock("@lemmaoracle/agent", () => ({
  commit: vi.fn().mockResolvedValue({
    root: "mock-root",
    sectionHashes: {},
    salt: "0x01",
    normalized: {},
  }),
  computeCredentialCommitment: vi.fn(),
  credential: vi.fn().mockReturnValue({ valid: true, credential: { schema: "test" } }),
  validate: vi.fn().mockReturnValue({ valid: true, credential: { schema: "test" } }),
}));

const mockRegisterIdentity = vi.fn().mockResolvedValue({
  docHash: "0xdoc",
  cid: "bafy-doc",
  commitOutput: { root: "123456" },
});
const mockProveIdentity = vi.fn().mockResolvedValue({
  proof: "mock-proof",
  inputs: ["1", "2"],
});
const mockSubmitIdentity = vi.fn().mockResolvedValue({ txHash: "0xabc", status: "submitted" });

vi.mock("@trust402/identity", () => ({
  register: (...args: unknown[]) => mockRegisterIdentity(...args),
  prove: (...args: unknown[]) => mockProveIdentity(...args),
  submit: (...args: unknown[]) => mockSubmitIdentity(...args),
}));

vi.mock("node:fs/promises", () => ({
  readFile: vi.fn().mockResolvedValue(
    JSON.stringify({
      schema: "agent-identity-authority-v1",
      identity: { agentId: "test", subjectId: "test", controllerId: "test", orgId: "test" },
      authority: { roles: [{ name: "purchaser" }], scopes: [], permissions: [] },
      financial: { spendLimit: 50000, currency: "USD", paymentPolicy: "auto" },
      lifecycle: { issuedAt: 1745900000, expiresAt: 1777436000, revoked: false, revocationRef: "" },
      provenance: { issuerId: "test", sourceSystem: "", generatorId: "", chainContext: { chainId: 1, network: "mainnet" } },
    }),
  ),
}));

import { program } from "./cli.js";

// ── Tests ─────────────────────────────────────────────────────────────

describe("CLI program", () => {
  it("has the correct name", () => {
    expect(program.name()).toBe("trust402");
  });

  it("has create command", () => {
    const cmd = program.commands.find((c) => c.name() === "create");
    expect(cmd).toBeDefined();
  });

  it("has validate command", () => {
    const cmd = program.commands.find((c) => c.name() === "validate");
    expect(cmd).toBeDefined();
  });

  it("has prove command (agent-identity-v1)", () => {
    const cmd = program.commands.find((c) => c.name() === "prove");
    expect(cmd).toBeDefined();
    expect(cmd?.description()).toContain("agent-identity-v1");
  });

  it("prove command requires --credential and --api-key", () => {
    const cmd = program.commands.find((c) => c.name() === "prove");
    const opts = cmd?.options ?? [];
    expect(opts.some((o) => o.long === "--credential")).toBe(true);
    expect(opts.some((o) => o.long === "--api-key")).toBe(true);
  });

  it("prove command requires holder-key and issuer-secret-key but not mac or issuer-public-key", () => {
    const cmd = program.commands.find((c) => c.name() === "prove");
    const opts = cmd?.options ?? [];
    const byLong = (long: string) => opts.find((o) => o.long === long);

    expect(byLong("--holder-key")?.mandatory).toBe(true);
    expect(byLong("--issuer-secret-key")?.mandatory).toBe(true);
    expect(byLong("--mac")?.mandatory).toBe(false);
    expect(byLong("--issuer-public-key")?.mandatory).toBe(false);
  });

  it("does not have witness or role-prove commands", () => {
    expect(program.commands.find((c) => c.name() === "witness")).toBeUndefined();
    expect(program.commands.find((c) => c.name() === "role-prove")).toBeUndefined();
  });
});

describe("trust402 prove execution", () => {
  beforeEach(() => {
    mockRegisterIdentity.mockClear();
    mockProveIdentity.mockClear();
    mockSubmitIdentity.mockClear();
    program.exitOverride();
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  });

  afterEach(() => {
    const spy = process.stdout.write as unknown as { mockRestore?: () => void };
    spy.mockRestore?.();
  });

  it("runs without --mac or --issuer-public-key and passes undefined overrides", async () => {
    await program.parseAsync([
      "node",
      "trust402",
      "prove",
      "--credential",
      "credential.json",
      "--api-key",
      "test-key",
      "--holder-key",
      "0x02abcd",
      "--issuer-secret-key",
      "1",
      "--dry-run",
    ]);

    expect(mockRegisterIdentity).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ holderKey: "0x02abcd" }),
    );
    expect(mockProveIdentity).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        issuerSecretKey: "1",
        mac: undefined,
        issuerPublicKey: undefined,
        commitOutput: { root: "123456" },
      }),
    );
    expect(mockSubmitIdentity).not.toHaveBeenCalled();

    const outputJson = (process.stdout.write as unknown as ReturnType<typeof vi.fn>).mock.calls
      .map((c) => String(c[0]))
      .join("");
    const parsed = JSON.parse(outputJson);
    expect(parsed.docHash).toBe("0xdoc");
    expect(parsed.commit).toEqual({ root: "123456" });
    expect(parsed.proof).toEqual({ proof: "mock-proof", inputs: ["1", "2"] });
    expect(parsed.submission).toBeUndefined();
  });

  it("forwards explicit --mac and --issuer-public-key overrides when given", async () => {
    await program.parseAsync([
      "node",
      "trust402",
      "prove",
      "--credential",
      "credential.json",
      "--api-key",
      "test-key",
      "--holder-key",
      "0x02abcd",
      "--issuer-secret-key",
      "1",
      "--mac",
      "0x2",
      "--issuer-public-key",
      "0x3",
    ]);

    expect(mockProveIdentity).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ mac: "0x2", issuerPublicKey: "0x3" }),
    );
    expect(mockSubmitIdentity).toHaveBeenCalledTimes(1);
  });
});

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyEnvrc, normalizeEnvrc } from "./load-env.js";

describe("normalizeEnvrc", () => {
  it("strips export and surrounding quotes", () => {
    const out = normalizeEnvrc(
      [
        "# comment",
        "",
        'export UNISWAP_API_KEY="abc123"',
        "BASE_SEPOLIA_RPC_URL='https://sepolia.base.org'",
        "PLAIN=value",
      ].join("\n"),
    );
    expect(out).toBe(
      [
        "UNISWAP_API_KEY=abc123",
        "BASE_SEPOLIA_RPC_URL=https://sepolia.base.org",
        "PLAIN=value",
      ].join("\n"),
    );
  });

  it("ignores blank and comment lines", () => {
    expect(normalizeEnvrc("\n# only a comment\n\n")).toBe("");
  });
});

describe("envrc values reach process.env", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "trust402-envrc-"));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("applies export-style values to env without overwriting existing keys", () => {
    const file = join(dir, ".envrc");
    writeFileSync(file, 'export UNISWAP_API_KEY="k-123"\nexport KEEP=from-file\n');
    const env: NodeJS.ProcessEnv = { KEEP: "from-process" };
    const set = applyEnvrc(env, file);
    expect(env.UNISWAP_API_KEY).toBe("k-123");
    expect(env.KEEP).toBe("from-process");
    expect(set).toEqual(["UNISWAP_API_KEY"]);
  });

  it("returns nothing when .envrc is absent", () => {
    expect(applyEnvrc({}, join(dir, "missing.envrc"))).toEqual([]);
  });
});

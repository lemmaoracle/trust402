import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadToolGateConfig } from "./config.js";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "trust402-tool-gate-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("loadToolGateConfig", () => {
  it("loads a gate object from the default export", async () => {
    const path = join(dir, "gate.mjs");
    writeFileSync(
      path,
      `export default {
        matches: () => true,
        evaluateSwapToolCall: async () => ({ allow: true, skipped: true }),
      };`,
    );

    const gate = await loadToolGateConfig(path);
    expect(gate.matches("uniswap.swap")).toBe(true);
    expect(await gate.evaluateSwapToolCall({ tool: "uniswap.swap", args: {} })).toEqual({
      allow: true,
      skipped: true,
    });
  });

  it("loads a gate from a factory export", async () => {
    const path = join(dir, "factory.mjs");
    writeFileSync(
      path,
      `export default async () => ({
        matches: () => true,
        evaluateSwapToolCall: async () => ({ allow: true, skipped: true }),
      });`,
    );

    const gate = await loadToolGateConfig(path);
    expect(gate.matches("anything")).toBe(true);
  });

  it("rejects a module that does not export a gate", async () => {
    const path = join(dir, "not-a-gate.mjs");
    writeFileSync(path, `export default { nope: true };`);
    await expect(loadToolGateConfig(path)).rejects.toThrow(
      /must export a gate/,
    );
  });
});

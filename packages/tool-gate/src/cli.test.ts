import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The hook is a short-lived process. An allow decision produces no output, so
 * nothing but an explicit exit keeps a provider socket in the config from
 * holding the harness's tool call open.
 */
describe("tool-gate CLI", () => {
  it("exits after an allow even when the config leaves a handle open", () => {
    const here = fileURLToPath(new URL(".", import.meta.url));
    const result = spawnSync(
      process.execPath,
      ["--import", "tsx", `${here}cli.ts`],
      {
        input: JSON.stringify({ tool_name: "swap", tool_input: {} }),
        env: {
          ...process.env,
          TRUST402_TOOL_GATE_CONFIG: `${here}__fixtures__/hanging-gate.ts`,
        },
        encoding: "utf8",
        timeout: 10_000,
      },
    );

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(result.stdout).toBe("");
  });
});

#!/usr/bin/env node
/**
 * CLI entry point for the Claude Code `PreToolUse` hook.
 *
 * Register it in `.claude/settings.json` with the swap tool matcher (see the
 * package README). It reads the event JSON from stdin, loads the gate config
 * named by `TRUST402_TOOL_GATE_CONFIG`, and writes the deny JSON on refusal.
 * A missing config, invalid stdin, or gate crash exits 2 (fail closed).
 */
import { readFileSync } from "node:fs";
import { runClaudeCodeHook } from "./claude-code.js";
import { GATE_CONFIG_ENV, loadToolGateConfig } from "./config.js";

/**
 * Exit after the hook's stdout/stderr have drained.
 *
 * A gate config may load a prover or RPC client that leaves a socket or timer
 * open. A PreToolUse hook must terminate once it has a decision; waiting for the
 * event loop to empty would hold the tool call until the harness times out.
 */
const finish = (code: 0 | 2, stdout: string, stderr: string): void => {
  let pending = 2;
  const done = (): void => {
    pending -= 1;
    if (pending === 0) process.exit(code);
  };
  process.stdout.write(stdout, done);
  process.stderr.write(stderr, done);
};

const main = async (): Promise<void> => {
  const specifier = process.env[GATE_CONFIG_ENV];
  if (specifier === undefined || specifier.length === 0) {
    finish(2, "", `trust402: ${GATE_CONFIG_ENV} is not set; refusing the tool call\n`);
    return;
  }
  const raw = readFileSync(0, "utf8");
  const gate = await loadToolGateConfig(specifier);
  const result = await runClaudeCodeHook({
    rawInput: raw,
    evaluate: gate.evaluateSwapToolCall,
  });
  finish(result.exitCode, result.stdout, result.stderr);
};

main().catch((error: unknown) => {
  finish(
    2,
    "",
    `trust402: ${error instanceof Error ? error.message : String(error)}\n`,
  );
});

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

const main = async (): Promise<void> => {
  const specifier = process.env[GATE_CONFIG_ENV];
  if (specifier === undefined || specifier.length === 0) {
    process.stderr.write(
      `trust402: ${GATE_CONFIG_ENV} is not set; refusing the tool call\n`,
    );
    process.exitCode = 2;
    return;
  }
  const raw = readFileSync(0, "utf8");
  const gate = await loadToolGateConfig(specifier);
  const result = await runClaudeCodeHook({
    rawInput: raw,
    evaluate: gate.evaluateSwapToolCall,
  });
  if (result.stdout.length > 0) process.stdout.write(result.stdout);
  if (result.stderr.length > 0) process.stderr.write(result.stderr);
  process.exitCode = result.exitCode;
};

main().catch((error: unknown) => {
  process.stderr.write(
    `trust402: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 2;
});

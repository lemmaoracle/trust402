/**
 * Load a tool-gate config module.
 *
 * The Claude Code hook is a separate `node` process, so its gate (quote, proof,
 * verify, approval store) is supplied by a small user-owned ES module, usually
 * named `trust402.tool-gate.mjs`. The module default-exports a gate, or a
 * function that returns one. Bare package specifiers resolve through Node;
 * paths starting with `.`, `/`, or `file:` resolve against `baseUrl`.
 */
import { pathToFileURL } from "node:url";
import type { SwapToolGate } from "@trust402/protocol";

export const GATE_CONFIG_ENV = "TRUST402_TOOL_GATE_CONFIG";

type GateConfigModule = Readonly<{
  default?: unknown;
  gate?: unknown;
  swapToolGate?: unknown;
}>;

const isGate = (value: unknown): value is SwapToolGate =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as { evaluateSwapToolCall?: unknown })
    .evaluateSwapToolCall === "function";

const isPathLike = (specifier: string): boolean =>
  specifier.startsWith(".") ||
  specifier.startsWith("/") ||
  specifier.startsWith("file:");

const resolveSpecifier = (specifier: string, baseUrl: string): string =>
  isPathLike(specifier) ? new URL(specifier, baseUrl).href : specifier;

const importModule = (specifier: string): Promise<GateConfigModule> =>
  import(specifier) as Promise<GateConfigModule>;

/**
 * Resolve and validate a gate config. A module may export the gate as
 * `default`, `gate`, or `swapToolGate`; a function export may return the gate
 * (or a promise for it), which lets the config do async setup.
 */
export const loadToolGateConfig = (
  specifier: string,
  baseUrl: string = pathToFileURL(`${process.cwd()}/`).href,
): Promise<SwapToolGate> =>
  importModule(resolveSpecifier(specifier, baseUrl))
    .then((module) => module.default ?? module.gate ?? module.swapToolGate)
    .then((candidate) =>
      typeof candidate === "function" ? (candidate as () => unknown)() : candidate,
    )
    .then((resolved) =>
      isGate(resolved)
        ? resolved
        : Promise.reject(
            new Error(
              "tool-gate config must export a gate or a function that returns one",
            ),
          ),
    );

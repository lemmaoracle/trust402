/**
 * Loaded once for the demo CLI: `.env` first, then `.envrc` on top.
 *
 * `.envrc` is the file direnv uses, so it is written with `export KEY=value`
 * lines. Node's dotenv does not understand the `export` prefix, so we normalize
 * it before handing it to dotenv. This lets the demo run whether the user relies
 * on direnv or just fills `.envrc` by hand; a variable already set in the
 * environment is never overwritten.
 */
import { config as loadDotenv } from "dotenv";
import { existsSync, readFileSync } from "node:fs";
import * as path from "node:path";

const repoRoot = path.resolve(import.meta.dirname, "..", "..", "..", "..");

/** Turn `export FOO=bar` / `FOO='bar'` / `FOO="bar"` lines into dotenv form. */
export const normalizeEnvrc = (content: string): string =>
  content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"))
    .map((line) => line.replace(/^export\s+/, ""))
    .map((line) =>
      line.replace(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*'(.+)'\s*$/, "$1=$2"),
    )
    .map((line) =>
      line.replace(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*"(.+)"\s*$/, "$1=$2"),
    )
    .join("\n");

/**
 * Apply `.envrc` onto `env` for keys that are not already set. Returns the list
 * of keys it set, so callers (and tests) can see what was picked up.
 */
export const applyEnvrc = (
  env: NodeJS.ProcessEnv,
  envrcPath: string,
): ReadonlyArray<string> => {
  if (!existsSync(envrcPath)) return [];
  const lines = normalizeEnvrc(readFileSync(envrcPath, "utf8"))
    .split("\n")
    .filter((line) => line.includes("="));
  return lines.reduce<ReadonlyArray<string>>((set, line) => {
    const eq = line.indexOf("=");
    const key = line.slice(0, eq).trim();
    const value = line.slice(eq + 1).trim();
    return key === "" || env[key] !== undefined
      ? set
      : ((env[key] = value), [...set, key]);
  }, []);
};

loadDotenv({ path: path.resolve(repoRoot, ".env") });
applyEnvrc(process.env, path.resolve(repoRoot, ".envrc"));

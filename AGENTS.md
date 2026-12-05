# Trust402 — Agent Guidelines

pnpm workspace. TypeScript strict mode everywhere.

## Packages

- `packages/roles` — ZK role-enforcement circuits for autonomous agent payments (`@trust402/roles`). Includes CLI (`trust402-agent`), Circom circuit, and TypeScript library.
- `packages/roles/circuits` — Circom 2.1.x circuits (Groth16 + BN254).

## Rules

- All types use `Readonly<>` / `ReadonlyArray<>`.
- Follow functional programming style: see `docs/architecture/fp.md`.
- `*.test.ts` files are exempt from `eslint-plugin-functional`.
- CLI entry points (`cli.ts`) have relaxed FP rules (Commander.js imperative patterns).
- Harness-boundary code in `packages/tool-gate/` and the protocol pre-tool gate
  (`packages/protocol/src/swap-tool-gate.ts`, `packages/protocol/src/tool-approval.ts`)
  may relax `eslint-plugin-functional` rules where imperative harness, parser, or
  filesystem APIs require it. TypeScript strict mode and readonly types still apply.
- Tests: Vitest co-located (`foo.ts` → `foo.test.ts`).

## SDK delegation

All cryptographic operations delegate to `@lemmaoracle/sdk`. Circuit artifacts are stored on IPFS (Pinata); metadata via the Lemma oracle API.

## Language

The repo language may be Japanese in docs and conversation, but:

- Commit messages and PR titles/bodies: always English, regardless of the user's language.

---

## OSS Attribution Discipline

When absorbing code from external OSS, declare its origin (repo / commit / upstream
path / whether modified) in `attribution.json` **in the same commit**. Retain an
attribution header (`Portions of this file are derived from <repo>`) at the file head.

Until an automated check is available, reviewers verify the declared origin and
header in the pull request. Undeclared absorption cannot be detected automatically;
declaration remains mandatory.

# fp-lint-cleanup — Scheduled Trigger Prompt Template (trust402)

Use inside a Kilo Cloud Agent **scheduled trigger** configured for the
`lemmaoracle/trust402` repository. The skill file lives in this repository, so
re-deploying the trigger config is not needed when the skill changes.

## Prompt

```
You are running the scheduled daily FP lint and type-check cleanup for this repository (lemmaoracle/trust402).

1. Read docs/agents/fp-lint-cleanup.md and follow its steps strictly: pre-flight and sync to latest main, audit lint/type-check errors and ignore comments, process at most 20 items in priority order, refactor to functional style or defer, verify (type-check clean, lint error count reduced with zero new errors in touched files, tests pass), then commit and open an English PR against main if there are changes.

2. Constraints to respect (do not override):
- Never modify eslint.config.*, .eslintrc*, tsconfig*.json, vitest.config.*, package.json, pnpm-lock.yaml, or pnpm-workspace.yaml, and never relax any lint or compiler rule.
- Never edit or stage generated files, tests, or fixtures: dist/, __fixtures__/, packages/demo/normalize/pkg/*.d.ts, packages/roles/circuits/, packages/demo/circuit/, *.test.ts, *.spec.ts.
- Never touch or stage .swap/ files (local git-ignored runtime state); stage only intended files explicitly by path (no git add -A).
- Respect intentional imperative boundaries from AGENTS.md and eslint.config.js: FP rules are off in cli.ts, tool-gate harness files, and demo/agent; leave boundary suppressions that carry explanatory reasons in place.
- Preserve public APIs and observable behavior. Do not copy external OSS code into files.
- English only for branches, commits, PRs, and code comments. Do not merge the PR yourself — open it and stop.

3. If this repository has zero actionable items after filtering exempt/boundary scope, do NOT open a branch or PR. Report that the repository is clean and stop.

4. Report in your final response: per-category item counts (lint errors fixed, type-check errors fixed, ignore comments removed, errors deferred), lint error count before vs after, and the opened PR URL (or "clean" if nothing changed).
```

## Notes

- Activation: **Scheduled** (cron), daily. Timezone Asia/Tokyo (matches the
  lemma/workers triggers).
- Mode: **Code** (writes code and opens PRs — must not stay on default "Ask").
- Model: Auto Efficient (default).
- Auto commit: **off** (the skill runs its own `git commit` / `git push` /
  `gh pr create`).
- Skip if running: **on** (avoid overlapping cleanup runs).
- Environment Profile: **Use defaults** (the skill installs pnpm 9.15.1 and runs
  `pnpm install --frozen-lockfile` itself).
- The skill file (`docs/agents/fp-lint-cleanup.md`) is versioned with the
  repository — update it via a normal PR.
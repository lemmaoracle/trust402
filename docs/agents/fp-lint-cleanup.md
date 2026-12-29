# Trust402 FP Lint / Type-Check Cleanup

Maintain strict Functional Programming compliance across the **`lemmaoracle/trust402`
monorepo** (the workspace root is the repository root) by resolving lint / type-check
errors and eliminating suppression comments incrementally.

This skill supports scheduled automation runs (Kilo Cloud Agent triggers) and
on-demand requests to clean up lint/type errors and suppression comments in this
repository.

## Non-Negotiable Constraints

1. **Do NOT modify lint or compiler configs**: Never edit `eslint.config.*`,
   `.eslintrc*`, `tsconfig*.json`, `vitest.config.*`, `package.json` scripts or
   dependencies, or relax any ESLint/TypeScript rule (including adding new rule
   overrides to `eslint.config.js`).
2. **Do NOT edit generated, fixture, or contract/circuit files**: Never edit or
   stage changes in `dist/`, `**/dist/**`, `**/pkg/**/*.d.ts` (wasm-bindgen
   declarations under `packages/demo/normalize/pkg/`), `__fixtures__/**` (test
   fixtures intentionally hang or fail), `packages/roles/circuits/**` (Circom
   circuits and Foundry `lib/forge-std` dependencies), `packages/demo/circuit/**`,
   or external `lib/forge-std/**` sources.
3. **Do NOT touch repository state files**: Never modify, stage, or commit
   `.swap/**` (the swap ledger is tracked runtime state) or `.env*` files. Always
   stage files explicitly by path (`git add <path>`) — never `git add -A` or
   `git add .`.
4. **Preserve public APIs and behavior**: Keep refactors minimal and internal.
   Do not change exported function signatures, return shapes, `package.json`
   exports, circuit IDs, or observable behavior. Do not rewrite CLI flags or
   command descriptions.
5. **Respect intentional imperative boundaries**: Follow the boundary carve-outs
   already documented in `AGENTS.md` and `eslint.config.js`. Do not force FP style
   into harness-boundary, filesystem, CLI, or test code that is explicitly allowed
   to be imperative (see "Exempt / Boundary Scope" below).
6. **Hard cap of 20 items per run**: Process at most **20 items** per run (active
   errors fixed + ignore comments removed + errors deferred with a new ignore
   comment).
7. **Defer unresolvable errors**: If an active error cannot be resolved cleanly
   without risky refactoring, public API changes, or config edits, add a narrowly
   scoped inline ignore comment tagged `TODO(fp-cleanup): <reason>` to defer it to
   a future cycle.
8. **OSS attribution discipline**: Do not copy or absorb external OSS code into
   repository files. Preserve existing attribution headers and `attribution.json`
   entries.
9. **English only for Git & PRs**: Write all branch names, commit messages, code
   comments, PR titles, and PR bodies in English.

## Exempt / Boundary Scope (Do Not "Clean Up")

`eslint.config.js` already disables FP rules for these areas — leave them alone:

- **Test files**: `**/*.test.ts`, `**/*.spec.ts` (both FP and strict type-checked TS
  rules are relaxed there; never touch tests to satisfy lint).
- **Fixtures**: `**/__fixtures__/**` — excluded from lint scope; never edit them.
- **CLI entry files**: `**/cli.ts` (Commander-based imperative parsing; FP rules are
  relaxed by design).
- **Demo agent**: `packages/demo/agent/**` — FP rules are off by design because the
  scripted demo CLI is intentionally imperative. Its remaining lint errors come
  from **strict TypeScript rules** (e.g. `no-non-null-assertion`,
  `no-unnecessary-type-assertion`, `no-unsafe-*`). You may fix those strict-TS
  lint errors, but do not restructure demo flow or rewrite imperative style.
- **Harness boundary code**: per `AGENTS.md`, `packages/tool-gate/**` and the
  protocol pre-tool gate (`packages/protocol/src/swap-tool-gate.ts`,
  `packages/protocol/src/tool-approval.ts`) may relax `eslint-plugin-functional`
  rules where imperative harness, parser, or filesystem APIs require it.

### Suppression comments in boundary code

Many `eslint-disable` comments in `tool-gate/`, `swap-tool-gate.ts`,
`tool-approval.ts`, `wrap-signer-with-proof.ts`, and `cli.ts` carry deliberate
reasons (`-- zero-arg thunks`, `-- mutable demo store`, `-- fs boundary`,
`-- boundary`). **Do NOT remove a suppression that has an explanatory reason or
sits in a listed boundary file unless the surrounding code was refactored in this
run and lint genuinely passes without it.** Never trade a `TODO(fp-cleanup)`
comment for a bare `eslint-disable`.

## Step 1: Pre-Flight & Sync

1. Read `AGENTS.md` and `docs/architecture/fp.md`.
2. Ensure `main` is current:
   ```bash
   git fetch origin
   git checkout main
   git pull --ff-only origin main
   ```
3. Check for open cleanup PRs to avoid merge conflicts with previous runs:
   ```bash
   gh pr list --state open --search "chore/fp-lint-cleanup in:head" --json number,headRefName,files
   ```
   Record files already modified by open `chore/fp-lint-cleanup-*` PRs and skip them.
4. Install dependencies if `node_modules` is absent:
   ```bash
   corepack enable 2>/dev/null || true
   (corepack prepare pnpm@9.15.1 --activate 2>/dev/null || npm install -g pnpm@9.15.1)
   pnpm install --frozen-lockfile
   ```
   (`pnpm-lock.yaml` is lockfileVersion `9.0` and root `package.json` has no
   `packageManager` field — pin pnpm 9.15.1 so corepack does not pick an incompatible
   pnpm 10/11 without a packageManager pin.)

> Running in a Cloud Agent container: the repository root is the container's
> checkout directory. Use relative paths from the repository root — do not rely on
> any absolute path.

## Step 2: Audit Errors & Ignore Comments

### Run Lint & Type-Check

```bash
pnpm lint
pnpm type-check
```

Note: root `pnpm lint` runs `eslint .` and exits non-zero when errors exist —
capture its output (exit code + file/rule list) rather than stopping the run.
Use JSON output to enumerate exact rules when useful:
`pnpm exec eslint . --format json`.

### Scan Existing Ignore Comments

`rg` is not guaranteed in the container — use `grep`:

```bash
grep -rnE '(eslint-disable|@ts-ignore|@ts-expect-error|@ts-nocheck)' packages \
  --include='*.ts' \
  --exclude='*.test.ts' --exclude='*.spec.ts' \
  --exclude-dir=node_modules --exclude-dir=dist \
  --exclude-dir=__fixtures__ --exclude-dir=circuits --exclude-dir=lib
```

Exclude matches that are plain JSDoc/prose mentions (not active directives) and the
generated `.d.ts` files under `packages/demo/normalize/pkg/`.

## Step 3: Select Up to 20 Items

Allocate a budget of **at most 20 items** in strict priority order:

1. **Priority 1 — Active lint / type-check errors**:
   - Non-exempt packages first: `packages/protocol/**`, `packages/identity/**`,
     `packages/roles/**` (strict FP + strict TS apply here).
   - Then `packages/tool-gate/**` non-harness files and `packages/demo/resource/**`,
     then `packages/demo/agent/**` (strict-TS lint errors only; respect that FP rules
     are intentionally off there).
   - Skip files currently modified by an open `chore/fp-lint-cleanup-*` PR, and skip
     any error located inside `__fixtures__` (config territory, not code).
2. **Priority 2 — Untagged, unexplained ignore comments**: Active suppression
   directives without `TODO(fp-cleanup)` and without an explanatory `-- <reason>`,
   outside the exempt/boundary files listed above (Priority on cleanly
   refactorable FP violations: `functional/no-conditional-statements`,
   `functional/no-try-statements`, `functional/no-let`,
   `functional/no-loop-statements`, `functional/no-expression-statements`,
   `functional/functional-parameters`, `functional/immutable-data`, and
   `@typescript-eslint/*`).
3. **Priority 3 — Previously deferred items**: Directives tagged
   `TODO(fp-cleanup)` only if Priorities 1 and 2 leave remaining budget, and only
   in non-boundary files.

Group edits by file so diffs stay cohesive and reviewable. Prefer **few files done
well** over broad shallow edits.

If zero actionable items exist, skip creating a branch or PR and report the
repository is clean.

## Step 4: Refactor to Functional Style (or Defer)

Apply idiomatic FP patterns from `docs/architecture/fp.md` and the rule options in
`eslint.config.js`:

- **Branching**: Replace `if` / `switch` with `R.cond`, `R.ifElse`, `R.when`,
  `R.unless`, or ternary expressions (ternaries are expressions and pass
  `functional/no-conditional-statements`).
- **Variables & Loops**: Replace `let` / `for` / `while` with `const` and `R.map`,
  `R.filter`, `R.reduce`, or immutable array methods.
- **Immutability**: Use `Readonly<>`, `ReadonlyArray<>`, spread syntax, `R.assoc`,
  `R.dissoc`, `R.evolve`.
- **Error handling**: Replace sync `try`/`catch` with `R.tryCatch`; use
  `return Promise.reject(new Error(...))` for async errors (the config enables
  `allowToRejectPromises` on `no-throw-statements`) and `.then` / `.catch` for
  async flows.
- **Expression statements**: `functional/no-expression-statements` has
  `ignoreVoid: true`, so prefixing an intentional side-effect call with `void` is
  an accepted idiom — prefer refactoring to a pure pipeline first where natural.
- **Unused vars**: Unused args/vars are allowed when prefixed with `_`
  (`argsIgnorePattern`/`varsIgnorePattern: ^_`). Prefer genuinely removing unused
  code over renaming to `_`.
- **Non-null assertions**: Replace `x!` with narrowing (`if` replaced by ternary
  where FP applies, or `R.isNil` checks, `??` fallbacks, or explicit type guards).
- **Type assertions**: Remove redundant `as T` when the inferred type already
  satisfies (`no-unnecessary-type-assertion`); tighten types rather than casting
  where a cast is asserted as necessary.
- **No-floating-promises**: Chain `.then(...).catch(...)` or `void` an intentionally
  fire-and-forget call, keeping the intended error handling.
- **Boundary effects**: Keep unavoidable I/O (fetch, fs, timers, crypto) isolated at
  boundary functions.
- **Removing ignore comments**: Only remove a directive after refactoring so lint
  and type-check pass without it (unless it is an intentional boundary directive
  per the boundary section above — then leave it untouched).

### Deferral Procedure

If an active error cannot be resolved cleanly within this cycle:

- Add a single-line, narrowly scoped suppression on the exact offending line:
  - ESLint: `// eslint-disable-next-line <rule-id> -- TODO(fp-cleanup): <concise reason>`
  - TypeScript: `// @ts-expect-error -- TODO(fp-cleanup): <concise reason>`
- Prefer deferral over adding a new multi-line `/* eslint-disable */` block.
- Count deferred errors toward the 20-item cap and list them under
  **Deferred Items** in the PR body.
- Never add a `TODO(fp-cleanup)` suppression for an error in test files or
  `__fixtures__` — leave test files untouched.

## Step 5: Verify

1. Confirm no forbidden files were touched:
   ```bash
   git status --short
   git diff --name-only
   ```
   Verify **zero** edits to `eslint.config.*`, `.eslintrc*`, `tsconfig*.json`,
   `vitest.config.*`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`,
   `__fixtures__/**`, `**/*.test.ts`, `.swap/**`, circuits, or generated files.
2. Re-run `pnpm lint` and `pnpm type-check`:
   - `pnpm type-check` must pass with zero errors.
   - `pnpm lint` must have **strictly fewer errors than the baseline recorded in
     Step 2** (and zero new errors in files you touched). Compare counts rather
     than requiring zero total — remaining backlog and any untouched fixture
     errors may keep `pnpm lint` non-zero across runs. Count errors exactly with:
     ```bash
     pnpm exec eslint . --format json 2>/dev/null | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const r=JSON.parse(s);let e=0;for(const f of r)for(const m of f.messages)if(m.severity===2)e++;console.log('errors:',e)})"
     ```
   - Run targeted eslint on each modified source file and confirm zero errors in
     that file (`pnpm exec eslint <file>`).
3. Run tests for modified packages (`pnpm --filter @trust402/<pkg> test`) and
   confirm they pass. Run `pnpm test` when demo/resource or shared code was touched
   and practical.
4. Do not run repository-wide formatting rewrites. Do not run `eslint --fix` on
   whole packages — only format the lines you touched.

## Step 6: Commit & Open an English PR

If there are verified changes:

1. Create a dated branch from `main`:
   ```bash
   git checkout -b chore/fp-lint-cleanup-$(date -u +%Y-%m-%d)
   ```
   (If the branch already exists on origin, append `-2`, `-3`, etc.)
2. Stage only the intended files explicitly by path and commit in English:
   ```bash
   git commit -m "chore(fp): resolve lint/type errors and remove ignore comments"
   ```
3. Push the branch and open a PR in **English** with `gh pr create --base main`:
   - **Title**: `chore(fp): daily lint & type-check cleanup (YYYY-MM-DD)`
   - **Body**:
     ```markdown
     ## Summary
     Daily Functional Programming lint/type-check and ignore-comment cleanup
     (<= 20 items processed in this repository).

     ## Counts
     - **Lint errors fixed**: <count>
     - **Type-check errors fixed**: <count>
     - **Ignore comments removed**: <count>
     - **Errors deferred**: <count>

     ### Details
     - `<path>`: <brief summary of FP refactor / rule resolved>

     ## Deferred Items
     - None (or list `<path>:<line>` — `<rule>` — `<reason>`)

     ## Verification
     - `pnpm type-check` — PASS
     - `pnpm exec eslint <changed files>` — PASS (0 errors)
     - `pnpm lint` — errors reduced from <before> to <after>
     - `pnpm test` (or per-package) — PASS
     ```
4. Report the opened PR URL and per-category item counts in your final response.
   If nothing changed, report that the repository is clean and stop.
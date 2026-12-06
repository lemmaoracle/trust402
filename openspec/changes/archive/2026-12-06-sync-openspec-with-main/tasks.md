## 1. Spec hygiene

- [x] 1.1 Add a `## Purpose` section to every spec under `openspec/specs/` and normalize legacy `## ADDED Requirements` headings to `## Requirements` [US0]
- [x] 1.2 Remove the duplicated contract-endpoint requirements and the trailing `## Requirements — Registration Script` section from `openspec/specs/demo-resource/spec.md` [US0]
- [x] 1.3 Publish the spend-limit capability under its implemented name `role-spend-limit-v1`, superseding `role-spend-limit-v2` [US1]

## 2. Proof-Before-Swap specs

- [x] 2.1 Write the `swap-intent-v5` capability: private/public inputs, constraints, witness, binding, proof, local verification, build and registration [US1]
- [x] 2.2 Write the `swap-signer-gate` capability: intent model and hashes, signer wrapper and error codes, approved-intent guard, cumulative ledger, demo runner seam [US2]
- [x] 2.3 Write the `tool-gate-hooks` capability: shared pre-tool gate, proof-only approvals, approval ledger, Claude Code and OpenCode adapters, config loading, trust boundary [US3]
- [x] 2.4 Write the `swap-demo` capability: phase order, Phase 5 card before proof, Enter milestones, real `[y/N]` consent, Phase 6 settlement block, live/dry parity, summary [US4]
- [x] 2.5 Write the `guarded-x402-payment` capability: `payFetch` guards, EIP-3009 payload, and pass-through behavior [US5]

## 3. Existing spec corrections

- [x] 3.1 Rewrite `role-spend-limit-v1` to the implemented circuit, 5 public inputs, witness, register/prove/submit/connect, preset, and `ROLES_VERIFIER_ADDRESS` script [US1]
- [x] 3.2 Update `identity-artifact` for `docHash`/`credential` and the `attemptedSpend` option [US2]
- [x] 3.3 Update `proof-gated-payment` for the proof/payment config and the guarded payment composition [US5]
- [x] 3.4 Update `demo-agent` query copy, reasoning pacing, artifact prompt, environment variables, and phase count [US4]
- [x] 3.5 Update `demo-tui-pacing` for Enter-only pauses, the `[y/N]` consent prompt, and the spinner completion callback [US4]
- [x] 3.6 Update `highlighted-console-states` for the terminal-kit alternate screen, 60-column title bar, 700-character truncation, and Enter/`q` dismissal [US4]
- [x] 3.7 Update `ens-resolution` for mainnet `ETHEREUM_RPC_URL`, agent + issuer resolution, and the budget-table display [US4]
- [x] 3.8 Update `keeperhub-alert` for the positional API, optional bearer key, and empty-URL no-op [US2]
- [x] 3.9 Update `artifact-auto-gen` for the current credential defaults and `.env`/`.envrc` loading [US4]

## 4. CLUBS provenance note

- [x] 4.1 Add the supplied CLUBS snapshot note to the top of this change [US0]
- [x] 4.2 Add the same note to the README before the package table [US0]

## 5. Verification

- [x] 5.1 Run `openspec validate sync-openspec-with-main --type change --no-interactive` [US0]
- [x] 5.2 Run `openspec validate --specs --no-interactive` after archiving and confirm every spec passes [US0]
- [x] 5.3 Review `git diff` to confirm no runtime code, circuit, or configuration changed [US0]

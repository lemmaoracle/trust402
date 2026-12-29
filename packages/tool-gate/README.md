# @trust402/tool-gate

Pre-tool hooks for swap tool calls, backed by Trust402's proof-before-swap gate.

**The hook is the proof checkpoint; the signature gate is the foundation.**
A hook decides whether a tool call can produce a valid proof *before* the
harness runs it. It makes no separate USD, expiry, recipient, or budget decision.
The wallet key never lives in the hook: it stays inside the gated tool, whose
signer re-verifies the stored proof and enforces the stateful checks before
signing.

```
tool args → stated trade → quote (USD fixed here) → swap intent
  → proof → verification → approval ledger (intent + proof + nonce)
  → harness runs the tool → signer gate re-verifies and signs
```

The shared core lives in `@trust402/protocol`
(`createSwapToolGate(...).evaluateSwapToolCall({ tool, args })`). This package
only adapts that core to each harness and provides a file-backed approval
ledger for the cross-process case.

## 1. Write the gate config

The Claude Code hook runs in its own `node` process, so it loads a small ES
module. The module default-exports a gate built with the same quote / prove /
verify pieces the tool already uses.

**Keep the config and approval ledger outside the agent-writable project.** They
are trusted policy inputs: an agent that can rewrite the config can weaken the
hook, and an agent that can insert an approval can satisfy the approval guard.
The examples below use `~/.config/trust402` and `~/.local/state/trust402`. The
file ledger creates directories with mode `0700` and files with mode `0600`.
A same-user agent with unrestricted filesystem access can still tamper with
these files; a hard boundary requires running the hook and signer under a
separate user or process. The signer gate's proof, recipient, and `confirmUsd`
checks remain the backstop.

```js
// ~/.config/trust402/tool-gate.mjs
import { createSwapToolGate } from "@trust402/protocol";
import { fileApprovalLedger } from "@trust402/tool-gate";

export default createSwapToolGate({
  defaults: {
    agent: process.env.TRUST402_AGENT,   // the agent's own wallet
    usdLimit: "5000",                    // per-trade ceiling, USD cents
    chainId: 1301,                       // chain is policy, not tool input
  },

  // 1) Quote the stated trade. USD comes from the quote, never from the agent.
  quote: async (request) => {
    const q = await myUniswapQuote(request); // your Trading API client
    return {
      usdAmount: String(myUsdCents(q)),
      minAmountOut: myMinAmountOut(q, request.slippage),
      validUntil: myQuoteValidUntil(q),
      deadline: myQuoteDeadline(q),
    };
  },

  // 2) Prove and verify with the existing swap-intent-v5 wiring.
  //    The returned proof is stored in the approval for the signer to verify.
  prove: (intent, intentHash) => myProveSwap(intent, intentHash),
  verify: (intent, intentHash, proof) => myVerifySwap(intent, intentHash, proof),

  // 3) Record the approved intent so the signer gate can find it.
  approvals: fileApprovalLedger(
    `${process.env.HOME}/.local/state/trust402/approvals.json`,
  ),
});
```

`myUniswapQuote`, `myUsdCents`, `myMinAmountOut`, `myQuoteValidUntil`,
`myQuoteDeadline`, `myProveSwap`, and `myVerifySwap` are placeholders for the
project's existing pieces. In this repo the quote helpers are in
`packages/demo/agent/src/swap`, and `proveSwap` / `verifySwapGate` are in
`packages/demo/agent/src/swap/verify.ts`.

The core calls `prove`, then passes the generated proof to `verify`, and stores
both the exact intent and proof in the approval ledger. The hook makes no USD,
expiry, recipient, or cumulative-budget decision. Those are enforced by the
signer gate; the hook's allow/deny comes from proof generation and verification.

The gate refuses (never silently passes) when:

- the tool args do not describe a swap;
- the quote cannot be obtained;
- the prover or verifier fails, or the proof is bound to another intent;
- the same exact intent hash is already in the approval ledger.

The default matcher requires a `swap` token in the tool name, so a read-only
tool such as `mcp__uniswap__quote` is skipped rather than being allowed to mint
a swap approval. Other non-swap tools are also skipped, and the harness keeps
its normal permission flow. Override `matchTool` if your swap tool name is
different.

The per-trade ceiling, TTL, slippage, and chain come from `defaults`; the
default arg parser ignores attempts to set them in the tool args. The default
TTL is 120 seconds to cover the hook proof and the tool's pre-signature check.
Return the quote's own `validUntil` and `deadline` when available. Use a custom
`parseToolCall` only when a different policy is intentional.

## 2. Claude Code

Register the hook in `.claude/settings.json` with a matcher for the swap tool.
Claude Code names MCP tools `mcp__<server>__<tool>`.

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "mcp__uniswap__swap",
        "hooks": [
          {
            "type": "command",
            "command": "TRUST402_TOOL_GATE_CONFIG=$HOME/.config/trust402/tool-gate.mjs pnpm exec trust402-tool-gate-claude"
          }
        ]
      }
    ]
  }
}
```

`pnpm exec` resolves the binary from this workspace. To run the same hook from
outside the project, use the package through `npx` instead:

```json
"command": "TRUST402_TOOL_GATE_CONFIG=$HOME/.config/trust402/tool-gate.mjs npx --yes --package @trust402/tool-gate trust402-tool-gate-claude"
```

The package is published as `@trust402/tool-gate` with `@trust402/protocol` as a
dependency. Inside this repo, `pnpm exec` resolves the workspace binary; outside,
use the `npx` form above (or install `@trust402/tool-gate` and `@trust402/protocol`
in a directory above the config file). Keep the config's own imports resolvable
from the config file: install the packages in a directory above it, or import
them by absolute `file://` URL. The config path passed in the environment is
absolute, so the hook's working directory does not matter.

The hook reads the event JSON from stdin and prints the documented
`hookSpecificOutput.permissionDecision: "deny"` JSON only when the gate refuses.
An approval prints nothing, so the normal permission prompt still applies.

It fails closed: a missing `TRUST402_TOOL_GATE_CONFIG`, invalid stdin JSON, or a
gate crash exits `2`, which blocks the call and shows the error to Claude.

If you use a different tool name, change the matcher (and `matchTool`, if the
default swap-name matcher does not see it). Keep the matcher scoped to swap
tools: the hook is not meant to judge unrelated calls.

## 3. OpenCode

Add a plugin under `.opencode/plugins/`:

```ts
// .opencode/plugins/trust402-tool-gate.ts
import { createOpenCodePlugin, loadToolGateConfig } from "@trust402/tool-gate";

export const Trust402ToolGate = async (context: { directory?: string }) => {
  const gate = await loadToolGateConfig(
    process.env.TRUST402_TOOL_GATE_CONFIG ??
      `${process.env.HOME}/.config/trust402/tool-gate.mjs`,
  );
  return createOpenCodePlugin(gate)(context);
};
```

The config path is absolute, so it does not depend on the plugin's working
directory. If you intentionally keep the config inside the project, resolve it
from `context.directory` rather than `process.cwd()`.

`tool.execute.before` calls the same core and rejects with
`trust402 <CODE>: <reason>` on a refusal, which stops the tool. Allowed and
non-swap calls resolve normally.

## 4. Connect the hook to the signer gate

The hook's approval is keyed by the salted intent hash. The tool finds the
newest approval using a **coarse trade id** derived only from chain, pair,
maximum input, and recipient. Unlike `swapIntentId`, this key does not contain
the quote, salt, or expiry, so it is stable across the hook and tool processes.

```ts
import {
  approvedIntentGuard,
  composeReplayGuards,
  cumulativeGuard,
  swapTradeId,
  wrapSignerWithProof,
} from "@trust402/protocol";

const signer = wrapSignerWithProof(innerSigner, {
  resolveIntent: async () => {
    // statedTrade: chain, pair, amountInMax, and recipient for this call.
    const approved = await approvals.lookupByTradeId(
      swapTradeId({
        chainId: statedTrade.chainId,
        sellToken: statedTrade.sellToken,
        buyToken: statedTrade.buyToken,
        amountInMax: statedTrade.amountInMax,
        recipient: statedTrade.recipient,
      }),
    );
    return approved === undefined
      ? undefined // fail closed: no approval, no signature
      : { intent: approved.intent, provenIntentHash: approved.intentHash };
  },
  verify: async (intent, intentHash) => {
    const approval = await approvals.lookup(intentHash);
    return approval === undefined
      ? { ok: false, reason: "pre-tool approval is missing" }
      : verifySwap(intent, intentHash, approval.proof);
  },
  // Required: re-quote and confirm the signed trade's USD value.
  confirmUsd: (input) => confirmQuote(input),
  replayGuard: composeReplayGuards([
    approvedIntentGuard(approvals, { maxSignatures: 2 }),
    cumulativeGuard(ledger, { agent, dailyLimitCents: 5000 }),
  ]),
});
```

What this gives you:

- `approvedIntentGuard` refuses any signature whose intent hash has no hook
  approval (the gate maps a false guard to `INTENT_REPLAYED`).
- `cumulativeGuard` is the budget recorder, **not** a one-time trade guard. The
  hook only peeks at spend, so the ledger is not charged twice.
- The signer gate re-checks the proof and recipient and uses the exact approved
  intent (including its salt). **Do not omit `confirmUsd`**: it is the final
  check tying the signed trade to the quote.

Two practical notes:

1. **Use the approved intent.** Look up by `tradeId`, then prove/re-check that
   exact intent. A fresh intent with a new salt has a different hash and is
   correctly refused. The coarse `tradeId` is only a lookup key; it does not
   replace the exact intent hash check.
2. **Signatures per approval.** `maxSignatures: 2` allows the Permit2 approval
   and swap transaction, then refuses a third signature. Use `consume: true`
   for a single-signature tool. A new tool call creates a new approval and is
   still subject to proof generation and the signer's daily budget;
   `cumulativeGuard` does not deduplicate trades by `intentId`.

`wrapSignerWithProofWithLedger` installs its own cumulative guard, so a tool
that currently uses it should switch to `wrapSignerWithProof` and compose
`approvedIntentGuard` with `cumulativeGuard` as above. The signer API itself
does not change.

## 5. Approval ledger

`fileApprovalLedger(path)` stores the exact intent and a coarse trade id:

```json
{
  "approvals": {
    "0x<salted intent hash>": {
      "intentHash": "0x...",
      "intentId": "0x...",
      "tradeId": "0x...",
      "intent": { "...": "the exact intent, including salt" },
      "proof": { "proof": "0x...", "inputs": ["..."] },
      "nonce": "0x...",
      "usdAmount": "800",
      "tool": "mcp__uniswap__swap",
      "recordedAt": 1700000000,
      "uses": 0
    }
  }
}
```

`lookupByIntentId` and `lookupByTradeId` return the newest matching approval by
`recordedAt`, so a retry does not select an older expired intent. `use` records
each allowed signature and enforces `maxSignatures`; `consume` removes an
approval.

Writes use a temp file + rename, but read-modify-write is not locked across
processes. Use one gate per agent, or replace the store with a database if
concurrent hook processes can race.

## Tests

```bash
pnpm --filter @trust402/tool-gate test
```

The tests cover the core allow/deny paths (including the over-limit case), the
signer-gate seam, both adapter input/output shapes, config loading, newest
approval selection, signature limits, and the file ledger.

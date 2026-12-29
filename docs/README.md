# Trust402 documentation

Trust402 adds proof of identity, role, and spend scope to AI agent payments
and trades. Out-of-scope calls stop before they are sent or signed.

## Start here

1. [Quickstart](quickstart.md) — install the buyer SDK, create an
   `IdentityArtifact`, gate a `fetch`, and optionally pay x402 challenges.
2. Pick the integration you need:
   - **Gate a buyer agent's fetch / x402 payments** — [Quickstart](quickstart.md)
   - **Gate a swap or transaction signer** — [`@trust402/protocol`](../packages/protocol/README.md)
   - **Gate tool calls in Claude Code / OpenCode** — [`@trust402/tool-gate`](../packages/tool-gate/README.md)
   - **Create agent credentials and identity proofs** — [`@trust402/cli`](../packages/cli/README.md) and [`@trust402/identity`](../packages/identity/README.md)
   - **Role and swap-intent proofs** — [`@trust402/roles`](../packages/roles/README.md)

## Buyer SDK packages

| Package | Use it for |
|---|---|
| [`@trust402/protocol`](https://www.npmjs.com/package/@trust402/protocol) | Proof-gated `fetch` (`wrapFetchWithProof`), proof-gated signer (`wrapSignerWithProof`), payment fetch, and swap guards |
| [`@trust402/roles`](https://www.npmjs.com/package/@trust402/roles) | `role-spend-limit-v1` and `swap-intent-v5` witnesses and proofs |
| [`@trust402/identity`](https://www.npmjs.com/package/@trust402/identity) | `agent-identity-v1` register / prove / submit helpers |
| [`@trust402/cli`](https://www.npmjs.com/package/@trust402/cli) | `trust402` command for agent credentials and identity artifacts |
| [`@trust402/tool-gate`](https://www.npmjs.com/package/@trust402/tool-gate) | Pre-tool hooks for Claude Code and OpenCode |

Use `@trust402/protocol` 0.0.4 or later for new installs — 0.0.4 pins
`@lemmaoracle/sdk@^0.1.5` (snarkjs 0.8.1), which removes the three high-severity
`npm audit` findings present in 0.0.3; 0.0.1 was published with unresolved
`workspace:*` dependencies.

> `@trust402/sdk` on npm is a separate Trust402 package from the
> `lemmaoracle/lemma` repository (content listings / storefront). It is not
> this buyer-side SDK.

## Reference

- [Weak points and honest lines](weak-points.md) — what is wired today and what
  is out of scope
- [Architecture](../README.md#architecture) — protocol, circuits, and swap gate
- [Functional style guide](architecture/fp.md)
- [Demos](../packages/demo/README.md) — local proof-gated payment and swap
  demos (not published to npm)

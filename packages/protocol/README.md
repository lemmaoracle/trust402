# @trust402/protocol

Buyer-side enforcement of the Trust402 proof-before-payment / proof-before-signing
protocol. Wrap your agent's `fetch` or signer so that out-of-scope payments and
trades stop before they are sent or signed.

Built on [Lemma](https://github.com/lemmaoracle/lemma). Proof generation and
attestation delegate to `@lemmaoracle/sdk`.

## Install

```bash
npm install @trust402/protocol
```

The identity CLI used to create an agent `IdentityArtifact` lives in
[`@trust402/cli`](https://www.npmjs.com/package/@trust402/cli).

## Proof-gated fetch (buyer payments)

```ts
import { wrapFetchWithProof } from "@trust402/protocol";

const fetchWithProof = wrapFetchWithProof(fetch, artifact, gate, client);
```

- `artifact` — the agent's `IdentityArtifact` (see below)
- `gate` — `{ role, maxSpend }` (`PaymentGate`)
- `client` — a Lemma client from `@lemmaoracle/sdk` (`create({ apiKey })`)

Every call to `fetchWithProof` generates a `role-spend-limit-v1` proof before
the underlying `fetch` runs. If the proof cannot be made (for example the spend
limit is exceeded), the promise rejects and the underlying `fetch` is never
called.

To also pay x402 challenges below the proof gate, either pass the `payment`
option (`{ apiBase, getSigner, maxAmountMicroUsdc, ... }`) or compose with
`wrapFetchWithPayment` from `@x402/fetch`:

```ts
import { wrapFetchWithPayment } from "@x402/fetch";
import { x402Client } from "@x402/core/client";
import { ExactEvmScheme } from "@x402/evm/exact/client";

const pay = new x402Client();
pay.register("eip155:84532", new ExactEvmScheme(signer)); // signer: { address, signTypedData }

const proofFetch = wrapFetchWithProof(fetch, artifact, gate, client);
const paymentFetch = wrapFetchWithPayment(proofFetch, pay);
```

### Identity artifact

Create a credential and generate its identity artifact once with the CLI:

```bash
trust402 create \
  --agent-id agent-1 \
  --subject-id did:lemma:agent:1 \
  --roles purchaser \
  --issuer-id did:lemma:org:trust-anchor \
  --spend-limit 100000 \
  --currency USD > credential.json

trust402 prove \
  --credential credential.json \
  --api-key "$LEMMA_API_KEY" \
  --holder-key "$HOLDER_KEY" \
  --issuer-secret-key "$ISSUER_SECRET_KEY" \
  > artifact.json
```

`trust402 prove` loads and `define()`s the credential schema locally, and derives
`mac` (`poseidon2(commitOutput.root, issuerSecretKey)`) and `issuerPublicKey`
(`poseidon1(issuerSecretKey)`) from that run's commitment.

`trust402 prove` prints `{ docHash, cid, commit, proof, submission, credential }`.
Map it to an `IdentityArtifact`:

```ts
const raw = JSON.parse(await fs.readFile("artifact.json", "utf8"));
const artifact = {
  commitOutput: raw.commit,
  identityProof: raw.proof,
  docHash: raw.docHash,
  credential: raw.credential,
};
```

## Other exports

- `proveRoleFromArtifact(client, artifact, gate, options?)` — generate and
  submit the role proof without making an HTTP request.
- `wrapSignerWithProof(innerSigner, options)` — proof-gated signer for swaps
  and other transactions. `resolveIntent`, `verify`, and `confirmUsd` are
  supplied by the caller; see the repository README and
  `packages/demo/agent/src/swap` for a complete wiring.
- `createSwapToolGate(options)` — pre-tool gate core used by
  [`@trust402/tool-gate`](https://www.npmjs.com/package/@trust402/tool-gate).
- `approvedIntentGuard`, `cumulativeGuard`, `composeReplayGuards` — replay and
  budget guards for the signer gate.
- `payFetch(options)` — guarded x402 payment fetch (origin, path, amount,
  network, and `payTo` checks before signing an EIP-3009 authorization).
- `nodeSigner(privateKey, options?)` — Node.js x402 signer backed by viem.
- `swapIntentHash`, `swapTradeId`, and related swap-intent helpers.

## Agent skill

`SKILL.md` in this package documents the proof-before-payment flow for agents
that load skill files.

## What this does and does not claim

The gate sits in front of the signer/fetch. It checks the declared intent,
proof, recipient, expiration, and USD re-check before signing. It does not
claim that keys are isolated in a TEE/HSM, and proof generation currently goes
through the Lemma API. See the repository's
[`docs/weak-points.md`](https://github.com/lemmaoracle/trust402/blob/main/docs/weak-points.md)
for the full list.

## License

Apache-2.0

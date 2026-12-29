# Quickstart: gate a buyer agent's fetch

Wrap your agent's `fetch` so that every request is preceded by a
`role-spend-limit-v1` proof of the agent's identity, role, and spend limit.
If the proof cannot be generated, the underlying `fetch` is never called.

This is the buyer-side path in `@trust402/protocol`. For the swap signer gate
and pre-tool hooks, see [Next steps](#next-steps).

## What you'll build

```text
agent fetch()
  → wrapFetchWithProof (prove role + spend limit)
    → fetch(resource)
```

With the optional x402 step, a `402 Payment Required` challenge is paid only
after the proof succeeds:

```text
agent fetch()
  → wrapFetchWithPayment
    → wrapFetchWithProof (prove role + spend limit)
      → fetch(resource)
```

## Prerequisites

- Node.js 20 or later
- A Lemma API key
- An `IdentityArtifact` for the agent (step 2)
- For x402 payments: a wallet/signer for the network your resource server
  accepts

## 1. Install

```bash
npm install @trust402/protocol @lemmaoracle/sdk
```

To compose with x402 payment handling, install the x402 packages and a signer
library as well:

```bash
npm install @x402/fetch @x402/core @x402/evm viem
```

To create credentials and identity artifacts from the command line, install
`@trust402/cli`:

```bash
npm install -g @trust402/cli@latest
```

Use `@trust402/cli` **0.0.3 or later** (with `@trust402/identity` 0.0.2 or later
installed as its dependency). Earlier CLI versions required `--mac` and
`--issuer-public-key` up front and did not `define()` the credential schema
locally, so `trust402 prove` could not succeed.

## 2. Create an IdentityArtifact

The buyer SDK needs an `IdentityArtifact`, not the raw credential JSON. With
the CLI, create a credential and generate its identity artifact once:

```bash
trust402 create \
  --agent-id agent-1 \
  --subject-id did:lemma:agent:1 \
  --roles purchaser \
  --issuer-id did:lemma:org:trust-anchor \
  --spend-limit 1000 \
  --currency USD > credential.json

trust402 prove \
  --credential credential.json \
  --api-key "$LEMMA_API_KEY" \
  --holder-key "$HOLDER_PUBLIC_KEY" \
  --issuer-secret-key "$ISSUER_SECRET_KEY" \
  > artifact.json
```

The variables passed to `trust402 prove`:

- `LEMMA_API_KEY` — your Lemma API key.
- `HOLDER_PUBLIC_KEY` — the holder's compressed secp256k1 public key in hex
  (`0x02...` or `0x03...`), used to encrypt the credential document on Lemma.
  Use the buyer/holder's own public key so it can decrypt later. For the
  repository demo, this is `HOLDER_PUBLIC_KEY` in `packages/demo/agent/.env`.
- `ISSUER_SECRET_KEY` — the issuer's secret key as a decimal or `0x`-hex field
  element (used as a private witness input in `agent-identity-v1`). For local
  testing with the demo issuer, set `ISSUER_SECRET_KEY=1`
  (`DEMO_ISSUER_SECRET_KEY` in
  [`packages/demo/agent/src/artifact.ts`](../packages/demo/agent/src/artifact.ts)).
  Never use a demo issuer secret in production.

`trust402 prove` handles the parts you would otherwise have to script yourself:

- Fetches the credential's schema (`agent-identity-authority-v1`) from Lemma and
  runs `define()` locally before committing, so local WASM normalization finds
  the schema.
- Commits the credential with a fresh random salt and derives `issuerPublicKey`
  (`poseidon1(issuerSecretKey)`) and `mac`
  (`poseidon2(commitOutput.root, issuerSecretKey)`) from that run's commitment
  root. `--mac` and `--issuer-public-key` exist only as optional overrides —
  you normally omit them.
- Submits the identity proof on-chain (Base Sepolia, `84532`) by default. Pass
  `--dry-run` to generate the artifact and proof without submitting.

`trust402 prove` prints `{ docHash, cid, commit, proof, submission?, credential }`.
Map it to an `IdentityArtifact`:

```ts
import fs from "node:fs/promises";

const raw = JSON.parse(await fs.readFile("artifact.json", "utf8"));
const artifact = {
  commitOutput: raw.commit,
  identityProof: raw.proof,
  docHash: raw.docHash,
  credential: raw.credential,
};
```

Using libraries directly instead of the CLI: `register` and `prove` from
`@trust402/identity` (0.0.2 or later) do the same schema `define()` and MAC
derivation — see the [`@trust402/identity` README](../packages/identity/README.md).
Inside a clone of this repository you can also run `pnpm demo:agent` and let the
demo generate `artifact.json` for you (see the
[demo README](../packages/demo/README.md)).

## 3. Gate a fetch

```ts
import { create } from "@lemmaoracle/sdk";
import { wrapFetchWithProof } from "@trust402/protocol";

const lemma = create({ apiKey: process.env.LEMMA_API_KEY });
const gate = { role: "purchaser", maxSpend: 1000 }; // USD cents ($10.00)

const proofFetch = wrapFetchWithProof(fetch, artifact, gate, lemma);
const res = await proofFetch("https://api.example.com/resource");
```

- `gate.role` — role required by the payment gate
- `gate.maxSpend` — per-request ceiling in USD cents
- `lemma` — a Lemma client from `@lemmaoracle/sdk`

The proof is generated before the underlying `fetch` runs. If it cannot be
generated — for example the credential's `spendLimit` is greater than
`gate.maxSpend` — the promise rejects and no HTTP request is sent.

## 4. Pay x402 challenges after the proof (optional)

```ts
import { wrapFetchWithPayment } from "@x402/fetch";
import { x402Client } from "@x402/core/client";
import { ExactEvmScheme } from "@x402/evm/exact/client";
import { privateKeyToAccount } from "viem/accounts";

const account = privateKeyToAccount(
  process.env.AGENT_PRIVATE_KEY as `0x${string}`,
);
const x402 = new x402Client();
x402.register(
  "eip155:84532", // Base Sepolia
  new ExactEvmScheme({
    address: account.address,
    signTypedData: account.signTypedData.bind(account),
  }),
);

const proofFetch = wrapFetchWithProof(fetch, artifact, gate, lemma);
const payFetch = wrapFetchWithPayment(proofFetch, x402);
const res = await payFetch("https://api.example.com/paid");
```

`wrapFetchWithPayment` handles `402 Payment Required` challenges on top of
`wrapFetchWithProof`; the proof step runs first. Replace `eip155:84532` with
the network your resource server uses.

## Troubleshooting

- **`Unsupported URL Type "workspace:"`** — an old `@trust402/protocol` 0.0.1
  install. Upgrade to 0.0.3 or later.
- **CLI rejects missing `--mac` / `--issuer-public-key`, or fails with
  `Unknown schemaId: ... Call define() first.`** — an older `@trust402/cli`
  (0.0.2 or earlier). Upgrade to 0.0.3 or later with
  `npm install -g @trust402/cli@latest`.
- **`artifact.json` is empty or `JSON.parse` fails on it** — `trust402 prove`
  exited with an error before printing JSON. Run the command once without
  `> artifact.json` to see the error (check `LEMMA_API_KEY`,
  `HOLDER_PUBLIC_KEY` format, and network access to Lemma / IPFS).
- **Proof fails before any request is sent** — check that the credential's
  `financial.spendLimit` is less than or equal to `gate.maxSpend` (both are in
  USD cents), and that `gate.role` is the role you intend to require.
- **`ERR_MODULE_NOT_FOUND` for `@x402/evm/exact/client` or `@lemmaoracle/sdk`** —
  install the packages from step 1 as direct dependencies (especially with
  pnpm).
- **`artifact` is undefined or lacks `commitOutput`** — pass an
  `IdentityArtifact` mapped from `trust402 prove` output, not the raw
  `credential.json`.

## Next steps

- [Protocol package](../packages/protocol/README.md) — `wrapSignerWithProof`,
  `createSwapToolGate`, `payFetch`, replay and budget guards
- [Tool gate for Claude Code / OpenCode](../packages/tool-gate/README.md)
- [Identity package](../packages/identity/README.md) and
  [CLI](../packages/cli/README.md)
- [Roles package](../packages/roles/README.md)
- [Weak points and honest lines](weak-points.md)
- [Repository README](../README.md#architecture)

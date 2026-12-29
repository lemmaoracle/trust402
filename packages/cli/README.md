# @trust402/cli

Command-line tool for Trust402 agent identity operations.

## Install

```bash
npm install -g @trust402/cli
# or run without installing:
npx @trust402/cli --help
```

The binary is named `trust402`.

## Commands

### `trust402 create` — build a validated credential

```bash
trust402 create \
  --agent-id agent-1 \
  --subject-id did:lemma:agent:1 \
  --roles purchaser \
  --issuer-id did:lemma:org:trust-anchor \
  --spend-limit 100000 \
  --currency USD \
  > credential.json
```

Required options: `--agent-id`, `--subject-id`, `--roles`,
`--issuer-id`. Optional: `--controller-id`, `--org-id`, `--scopes`,
`--spend-limit`, `--currency`, `--expires-at`, `--source-system`,
`--generator-id`, `--chain-id`, `--network`. Omitting `--expires-at` sets
no expiration. (`--spend-limit` with `--currency USD` is in USD cents, so
`100000` is $1,000.00; the proof checks `spendLimit <= gate.maxSpend`.)

### `trust402 validate <file>` — validate a credential file

```bash
trust402 validate credential.json
# Valid
```

### `trust402 prove` — register, prove, and submit `agent-identity-v1`

```bash
trust402 prove \
  --credential credential.json \
  --api-key "$LEMMA_API_KEY" \
  --holder-key "$HOLDER_PUBLIC_KEY" \
  --issuer-secret-key "$ISSUER_SECRET_KEY" \
  > artifact.json
```

Required options:

- `--credential` — path to the credential JSON created by `trust402 create`
- `--api-key` — Lemma API key
- `--holder-key` — holder's compressed secp256k1 public key in hex (`0x02...`
  or `0x03...`), used to encrypt the credential document. Pass the buyer/holder's
  own public key so it can decrypt the document later (for the demo, the same
  value as `HOLDER_PUBLIC_KEY` in `packages/demo/agent/.env`).
- `--issuer-secret-key` — issuer's secret key as a decimal or `0x`-hex field
  element. It is used as a private witness input (`poseidon1` and `poseidon2`
  are computed in-circuit). For local testing with the demo issuer secret, use
  `"1"` (`DEMO_ISSUER_SECRET_KEY` in
  `packages/demo/agent/src/artifact.ts`). Never use a demo issuer secret in
  production.

Optional options:

- `--mac` — explicit issuer MAC override. Omit this: by default `prove` computes
  `mac = poseidon2(commitOutput.root, issuerSecretKey)` from the commitment root
  generated in that run (the commitment includes a fresh random salt, so an
  externally precomputed MAC cannot match).
- `--issuer-public-key` — explicit issuer public key override. Omit this: by
  default `prove` derives `poseidon1(issuerSecretKey)`.
- `--now-sec <timestamp>` — current unix timestamp (defaults to now).
- `--dry-run` — skip submitting the identity proof to the oracle.

Schema loading is handled internally: before committing, `prove` fetches the
credential's schema (`agent-identity-authority-v1`) from Lemma and runs `define()`
locally (cached per process). Without this, local WASM normalization fails with
`Unknown schemaId: ... Call define() first.`.

Without `--dry-run`, the identity proof is submitted on-chain on Base Sepolia
(`84532`) by default.

The output is JSON containing `docHash`, `cid`, `commit`, `proof`, `credential`
(and `submission` unless `--dry-run`). Map it to an `IdentityArtifact` for
[`@trust402/protocol`](https://www.npmjs.com/package/@trust402/protocol):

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

## License

Apache-2.0

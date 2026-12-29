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
  --expires-at 1777436000 \
  > credential.json
```

Required options: `--agent-id`, `--subject-id`, `--roles`,
`--issuer-id`. Optional: `--controller-id`, `--org-id`, `--scopes`,
`--spend-limit`, `--currency`, `--expires-at`, `--source-system`,
`--generator-id`, `--chain-id`, `--network`.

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
  --holder-key "$HOLDER_KEY" \
  --issuer-secret-key "$ISSUER_SECRET_KEY" \
  --mac "$ISSUER_MAC" \
  --issuer-public-key "$ISSUER_PUBLIC_KEY" \
  > artifact.json
```

Add `--dry-run` to skip submission. The output is JSON containing
`docHash`, `cid`, `commit`, `proof`, `credential` (and `submission` unless
`--dry-run`).

Use the output to build an `IdentityArtifact` for
[`@trust402/protocol`](https://www.npmjs.com/package/@trust402/protocol):

```ts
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

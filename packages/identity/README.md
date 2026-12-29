# @trust402/identity

Agent identity proof (`agent-identity-v1`) helpers for Trust402: register the
encrypted credential, prove the identity commitment through Lemma, and submit
the proof.

Built on [Lemma](https://github.com/lemmaoracle/lemma) — cryptographic
operations delegate to `@lemmaoracle/sdk` and `@lemmaoracle/agent`.

## Install

```bash
npm install @trust402/identity
```

## API

```ts
import { create } from "@lemmaoracle/sdk";
import { register, prove, submit } from "@trust402/identity";

const client = create({ apiKey: process.env.LEMMA_API_KEY });

const { docHash, cid, commitOutput } = await register(client, {
  credential,
  holderKey,
});

// mac and issuerPublicKey are derived from commitOutput.root and issuerSecretKey.
const proof = await prove(client, {
  commitOutput,
  issuerSecretKey,
});

await submit(client, docHash, proof);
```

- `register(client, input)` — ensures `credential.schema` is fetched from Lemma
  and `define()`d in the SDK's local schema registry (cached per process, with
  failed loads evicted so retries work), then commits the credential via
  `@lemmaoracle/agent` (with a fresh random commitment salt), encrypts the
  credential payload for `holderKey`, and registers the document on Lemma.
- `prove(client, input)` — generates the `agent-identity-v1` proof. Because the
  commitment root is salted per run, `mac` defaults to
  `poseidon2(commitOutput.root, issuerSecretKey)` and `issuerPublicKey` defaults
  to `poseidon1(issuerSecretKey)` — the values `agent-identity-v1` constrains.
  Pass `mac` / `issuerPublicKey` only when you want to override them explicitly.
- `computeIssuerPublicKey(issuerSecretKey)` — `poseidon1(issuerSecretKey)` as a
  decimal string.
- `computeIssuerMac(credentialCommitment, issuerSecretKey)` —
  `poseidon2(credentialCommitment, issuerSecretKey)` as a decimal string.
- `submit(client, docHash, proofResult, chainId?)` — submits the proof for
  on-chain recording (default chain: Base Sepolia, `84532`).
- `connect(apiBase)(apiKey)` — curried Lemma client factory.

For the end-to-end credential + identity flow, use
[`@trust402/cli`](https://www.npmjs.com/package/@trust402/cli).

## License

Apache-2.0

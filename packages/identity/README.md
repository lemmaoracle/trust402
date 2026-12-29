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
import { register, prove, submit, connect } from "@trust402/identity";

const client = create({ apiKey: process.env.LEMMA_API_KEY });

const { docHash, cid, commitOutput } = await register(client, {
  credential,
  holderKey,
});

const proof = await prove(client, {
  commitOutput,
  issuerSecretKey,
  mac,
  issuerPublicKey,
});

await submit(client, docHash, proof);
```

- `register(client, input)` — commits the credential via `@lemmaoracle/agent`,
  encrypts the credential payload, and registers the document on Lemma.
- `prove(client, input)` — generates the `agent-identity-v1` proof.
- `submit(client, docHash, proofResult, chainId?)` — submits the proof for
  on-chain recording (default chain: Base Sepolia, `84532`).
- `connect(apiBase)(apiKey)` — curried Lemma client factory.

For the end-to-end credential + identity flow, use
[`@trust402/cli`](https://www.npmjs.com/package/@trust402/cli).

## License

Apache-2.0

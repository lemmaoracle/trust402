# @trust402/roles

ZK role-enforcement witnesses for autonomous agent payments (Groth16 + BN254,
built on [Lemma](https://github.com/lemmaoracle/lemma)).

Generates the witness and proof for `role-spend-limit-v1` — proving that an AI
agent holds a required role **and** its spend limit falls within a payment gate
ceiling — and for `swap-intent-v5` (proof bound to a swap intent). All
cryptographic operations delegate to `@lemmaoracle/sdk` and
`@lemmaoracle/agent`.

## Install

```bash
npm install @trust402/roles
```

## API Surface

### `witness(gate, commitOutput)` — Role + spend-limit witness

Builds the `CircuitWitness` for `role-spend-limit-v1` from a `PaymentGate` and
the agent's `CommitOutput` (from `@lemmaoracle/agent`).

```typescript
import { witness, prove, submit } from "@trust402/roles";
import type { PaymentGate } from "@trust402/roles";

const gate: PaymentGate = { role: "purchaser", maxSpend: 100000 };
const circuitWitness = witness(gate, commitOutput);
const proof = await prove(client, circuitWitness);
await submit(client, docHash, proof);
```

### `fieldHash(name)` — Role/member name hash

SHA-256 with top-nibble masking for BN254 field-element derivation.

### `register(client, input)` — Register a document for the proof

Encrypts the payload, registers a passthrough document on Lemma, and returns
`{ docHash, cid }`.

```typescript
import { register } from "@trust402/roles";

const { docHash, cid } = await register(client, { payload, holderKey });
```

### `prove(client, circuitWitness)` — Generate the proof

Generates a `role-spend-limit-v1` proof with `circuitWitness`.

### `submit(client, docHash, proofResult, chainId?)` — Submit the proof

Submits the proof to the Lemma oracle for on-chain recording (default chain:
Base Sepolia, `84532`).

### `connect(apiBase)(apiKey)` — Client factory

Curried Lemma client factory.

```typescript
import { connect } from "@trust402/roles";

const client = connect("https://workers.lemma.workers.dev")("your-api-key");
```

### Swap intent (`swap-intent-v5`)

- `SWAP_INTENT_CIRCUIT_ID` — `"swap-intent-v5"`
- `swapIntentWitness(gate, connection, intent, agentAddress, nowSec)` — build
  the swap-intent witness
- `swapIntentBinding({ intentHash, attemptedSpendUsd, intentSalt, nowSec })` —
  public intent binding
- `intentField(intentHash)` — reduce a hash into the BN254 scalar field
- `proveSwapIntent(client, circuitWitness)` — prove the swap intent

## Types

Re-exported from `@lemmaoracle/agent`: `CommitOutput`. Local types:
`PaymentGate`, `CircuitWitness`, `RegisterInput`, `RegisterOutput`,
`SwapIntentConnection`, `SwapIntentWitness`.

## Browser/agent usage

Most buyer integrations use [`@trust402/protocol`](https://www.npmjs.com/package/@trust402/protocol),
which calls this package internally. Use `@trust402/roles` directly when you
need the witness/proof functions on their own.

The identity CLI lives in [`@trust402/cli`](https://www.npmjs.com/package/@trust402/cli)
(`trust402` command).

## Build

```bash
pnpm build
pnpm test
pnpm type-check
```

Circuits and Foundry deployment scripts live under `packages/roles/circuits` in
the repository.

## License

Apache-2.0

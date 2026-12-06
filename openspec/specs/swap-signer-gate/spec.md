## Purpose

Defines the signer gate that refuses any signature without a verified, live, recipient-correct, in-budget proof for the exact approved swap intent.

## Requirements

### Requirement: Swap intent model and canonical hashing

The system SHALL define a `SwapIntent` in `@trust402/protocol` with `chainId`,
`sellToken`, `buyToken`, `amountInMax`, `minAmountOut`, `recipient`,
`validUntil`, `deadline`, `usdAmount`, `usdLimit`, and `salt`.

`normalizeSwapIntent` SHALL lowercase addresses, express all integer amounts as
decimal strings, reject negative amounts, validate Unix-second fields as
non-negative integers, and generate a fresh 32-byte salt when none is supplied.

The canonical encoding SHALL be keccak256 over JSON with the explicit key order
`chainId`, `sellToken`, `buyToken`, `amountInMax`, `minAmountOut`, `recipient`,
`validUntil`, `deadline`, `usdAmount`, `usdLimit`, `salt`.

The system SHALL expose:

- `hashSwapIntent(intent)` — the salted hash a proof is bound to.
- `hashSwapIntentFields(input)` — the same encoding with `salt: "0"`, used only
  for the gate-side intent id.
- `swapTradeId({ chainId, sellToken, buyToken, amountInMax, recipient })` — a
  coarse key that is stable across re-quotes, salts, and expiry times.

#### Scenario: Stable hash for the same normalized intent

- **WHEN** the same intent fields are normalized and hashed twice
- **THEN** both `hashSwapIntent` results are identical

#### Scenario: Address case does not change the hash

- **WHEN** a token or recipient address is supplied in mixed case
- **THEN** normalization lowercases it before hashing

#### Scenario: A new salt changes the salted hash but not the field hash

- **WHEN** the same trade is normalized with a different salt
- **THEN** `hashSwapIntent` changes and `hashSwapIntentFields` stays the same

#### Scenario: Trade id survives a re-quote

- **WHEN** the quote output, slippage minimum, salt, or expiry changes for the
  same chain, pair, maximum input, and recipient
- **THEN** `swapTradeId` stays the same while the salted intent hash changes

#### Scenario: Malformed intent is rejected

- **WHEN** an address is not 20-byte hex, an amount is negative, or a Unix field
  is not a non-negative integer
- **THEN** normalization throws before the intent can reach hashing or signing

### Requirement: Proof-gated signer wrapper

The system SHALL provide `wrapSignerWithProof(inner, options)` in
`@trust402/protocol`. The returned signer SHALL gate `signTypedData`,
`signTransaction`, and `sendTransaction` through `gateSwapIntent`.

For every signature, the gate SHALL:

1. call `options.resolveIntent(kind, params)`; `undefined` is refused with
   `NO_INTENT`;
2. recompute `hashSwapIntent(intent)` and require it to equal the proven intent
   hash (`INTENT_MISMATCH`);
3. require `validUntil` and `deadline` to be after the clock (`INTENT_EXPIRED`);
4. require `intent.recipient` to equal the inner signer's address
   (`RECIPIENT_NOT_AGENT`);
5. require `intent.usdAmount <= intent.usdLimit` (`USD_LIMIT_EXCEEDED`);
6. call `options.verify(intent, intentHash)` and refuse when it returns
   `ok: false` (`PROOF_REJECTED`);
7. when `registeredCommitment` is configured, require the intent-bound
   commitment to be one of the registered values
   (`UNREGISTERED_CREDENTIAL`);
8. when `confirmUsd` is configured, require it to return `ok: true`
   (`USD_MISMATCH`);
9. when `replayGuard` is configured, require it to return `true`
   (`INTENT_REPLAYED` or the guard's own error);
10. call the inner signature only after all checks pass, then invoke
    `onProofResult`.

Only a typed `SwapGateError` with one of the codes above SHALL be produced on a
refusal; a failed check never falls through to signing.

#### Scenario: Valid typed-data signature is released

- **WHEN** the resolved intent matches the proven hash, is live, names the
  signer's wallet, is within its USD limit, and the proof verifies
- **THEN** the inner `signTypedData` is called and the signature is returned

#### Scenario: Valid transaction signature is released

- **WHEN** the same checks pass for a `signTransaction` request
- **THEN** the inner signer signs the transaction

#### Scenario: No intent to gate

- **WHEN** `resolveIntent` returns `undefined`
- **THEN** the gate rejects with `NO_INTENT` and no signature is produced

#### Scenario: Signing a different trade

- **WHEN** the signing request hashes to a different intent than the proven one
- **THEN** the gate rejects with `INTENT_MISMATCH`

#### Scenario: Expired intent

- **WHEN** the intent's `validUntil` or `deadline` is at or before the clock
- **THEN** the gate rejects with `INTENT_EXPIRED`

#### Scenario: Buy token would go to another wallet

- **WHEN** the intent's `recipient` is not the inner signer's address
- **THEN** the gate rejects with `RECIPIENT_NOT_AGENT`

#### Scenario: Trade over the USD limit

- **WHEN** the intent's `usdAmount` is greater than its `usdLimit`
- **THEN** the gate rejects with `USD_LIMIT_EXCEEDED`

#### Scenario: Proof no longer verifies

- **WHEN** `verify` returns `ok: false`
- **THEN** the gate rejects with `PROOF_REJECTED` and includes the verifier's
  reason

#### Scenario: Self-issued credential

- **WHEN** `registeredCommitment` is configured and the commitment supplied by
  `commitmentOf` is not in the allow list
- **THEN** the gate rejects with `UNREGISTERED_CREDENTIAL`

#### Scenario: Quote moved before signing

- **WHEN** `confirmUsd` recomputes a USD value that differs from the intent's
  `usdAmount`
- **THEN** the gate rejects with `USD_MISMATCH`

#### Scenario: Proof callback runs only after a pass

- **WHEN** a signature is released
- **THEN** `onProofResult` receives the intent, intent hash, and verification
  result; when any check fails the callback is not invoked

### Requirement: Approved-intent guard

The system SHALL provide `approvedIntentGuard(approvals, options)` as a
`SwapGateReplayGuard`. The guard SHALL look up the approval by the exact salted
intent hash and allow the signature only when:

- an approval exists;
- the approval's `usdAmount` equals the signature input's `usdAmount`;
- when `maxAgeSeconds` is set, the approval is not older than that; and
- the approval has remaining signatures.

`consume: true` SHALL remove the approval on the first allowed signature.
Otherwise `maxSignatures` SHALL cap the number of signatures; omitting it means
no per-approval cap. A refusal SHALL return `false`, which the signer gate maps
to `INTENT_REPLAYED`.

The demo runner SHALL use `maxSignatures: 2` so one pre-tool approval covers the
Permit2 approval and the swap transaction, and a third signature is refused.

#### Scenario: First signature consumes one of two

- **WHEN** an approval is recorded with `maxSignatures: 2` and the first
  signature passes
- **THEN** the guard records one use and allows the signature

#### Scenario: Second signature is allowed

- **WHEN** the same approval's second signature passes
- **THEN** the guard records the second use and allows the signature

#### Scenario: Third signature is refused

- **WHEN** a third signature arrives for the same approval with
  `maxSignatures: 2`
- **THEN** the guard returns `false` and the signer gate rejects with
  `INTENT_REPLAYED`

#### Scenario: Missing approval

- **WHEN** no approval exists for the salted intent hash
- **THEN** the guard returns `false`

#### Scenario: USD mismatch

- **WHEN** the approval's stored `usdAmount` differs from the signature input
- **THEN** the guard returns `false`

#### Scenario: Approval older than the allowed age

- **WHEN** `maxAgeSeconds` is set and the approval is older than that
- **THEN** the guard returns `false`

#### Scenario: Consume mode removes the approval

- **WHEN** `consume: true` is set and the first signature passes
- **THEN** the approval is removed and a retry for the same hash finds nothing

### Requirement: Cumulative budget ledger

The system SHALL provide a `LedgerStore` with `spent({ agent, window })` and
`record({ agent, window }, usdAmount)`, plus `cumulativeGuard(ledger, options)`
as a `SwapGateReplayGuard`.

`cumulativeGuard` SHALL use a UTC day window, read the amount already spent for
the agent, and refuse the attempt when `spent + usdAmount` exceeds
`dailyLimitCents` (`CUMULATIVE_LIMIT_EXCEEDED`). When the attempt is within the
ceiling, the guard SHALL record the amount and return `true`.

The system SHALL provide `composeReplayGuards(guards)`, which runs the guards in
order and stops at the first refusal, and `wrapSignerWithProofWithLedger` as a
backward-compatible helper that installs a cumulative guard.

#### Scenario: Attempt within the daily ceiling

- **WHEN** the ledger shows 3000 cents spent and the next trade is 1900 cents
  against a 5000-cent daily limit
- **THEN** the guard records the trade and allows the signature

#### Scenario: Attempt would exceed the daily ceiling

- **WHEN** the ledger shows 3000 cents spent and the next trade is 2100 cents
  against a 5000-cent daily limit
- **THEN** the guard rejects with `CUMULATIVE_LIMIT_EXCEEDED` and records
  nothing

#### Scenario: Composed guards stop at the first refusal

- **WHEN** the approved-intent guard refuses and the cumulative guard would
  allow
- **THEN** `composeReplayGuards` returns `false` without calling the cumulative
  guard

### Requirement: Demo swap runner seam

The demo SHALL provide `runGatedSwap(deps, request)`. The runner SHALL:

1. derive `swapTradeId` for the stated trade and find the newest matching
   pre-tool approval; no approval is refused as
   `PRE_TOOL_APPROVAL_MISSING`;
2. use the approval's exact intent, including its salt;
3. check the Permit2 approval, re-quote the trade, and sign both the permit and
   the swap transaction through `wrapSignerWithProof`;
4. resolve every signature to the approved intent, verify the stored proof,
   re-check USD from the fresh quote, and compose `approvedIntentGuard` with
   `cumulativeGuard`;
5. send the signed swap and return the intent, intent hash, and transaction
   hash.

The wallet key SHALL stay inside the runner; the pre-tool hook never receives
it.

#### Scenario: Approved trade runs end to end

- **WHEN** a pre-tool approval covers the trade, the fresh quote matches the
  approved USD value, and both the Permit2 approval and the swap transaction
  pass the guard
- **THEN** the swap is sent and the result includes the intent hash and
  transaction hash

#### Scenario: Missing pre-tool approval

- **WHEN** no approval matches the coarse `tradeId`
- **THEN** the runner stops at the gate stage and returns no transaction

#### Scenario: Quote moved after approval

- **WHEN** the fresh quote's USD value differs from the approved intent
- **THEN** `confirmUsd` refuses with `USD_MISMATCH` and no swap transaction is
  sent

#### Scenario: Guard refuses the signature

- **WHEN** the approval was already used for two signatures or the daily ledger
  would exceed its ceiling
- **THEN** the signer gate refuses and the runner reports the refusal without
  sending a transaction

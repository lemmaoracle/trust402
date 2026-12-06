## Purpose

Defines the guarded EIP-3009 payment path that only signs an x402 challenge after every origin, path, amount, asset, payee, and EIP-712 guard passes.

## Requirements

### Requirement: Guarded x402 payment fetch

The system SHALL provide `payFetch(options, baseFetch?)` in `@trust402/protocol`.
It SHALL call the base fetch and SHALL only handle a `402 Payment Required`
response whose payment requirements pass every guard below. Any other response,
or any failed guard, SHALL be returned to the caller untouched, with no
signature and no retry.

The guards SHALL be:

- **Origin**: in a browser, the request URL's origin equals
  `location.origin`; in Node.js, it equals the origin of `options.apiBase`.
- **Path**: the request pathname starts with `options.allowedPathPrefix`
  (default `/v1/`).
- **Method and body**: the request method is `POST` and the body is `undefined`
  or a string.
- **Amount**: `maxAmountRequired` is at most `options.maxAmountMicroUsdc`
  (default 5000 micro USDC).
- **Network**: the network is a known x402 network (`base-sepolia` or `base`).
- **Asset**: the asset equals the canonical USDC address for that network.
- **Payee**: when `allowedPayTo` is configured, `payTo` matches one of the
  allowed addresses.
- **Domain**: the EIP-712 extra object supplies both `name` and `version`.

#### Scenario: Payable challenge is paid once

- **WHEN** a POST response is 402, the origin, path, amount, network, asset,
  payTo, and domain guards all pass, and a signer is available
- **THEN** `payFetch` signs an EIP-3009 authorization and retries the request
  exactly once with the `X-PAYMENT` header

#### Scenario: Wrong origin

- **WHEN** the 402 comes from a different origin than `apiBase` in Node.js
- **THEN** the response passes through untouched and nothing is signed

#### Scenario: Path outside the allowed prefix

- **WHEN** the request path does not start with the configured prefix
- **THEN** the response passes through untouched

#### Scenario: Amount above the cap

- **WHEN** `maxAmountRequired` is greater than `maxAmountMicroUsdc`
- **THEN** the response passes through untouched

#### Scenario: Unknown network or non-USDC asset

- **WHEN** the challenge names an unsupported network or a different asset
- **THEN** the response passes through untouched

#### Scenario: Unpinned payee

- **WHEN** `allowedPayTo` is configured and `payTo` is not in the list
- **THEN** the response passes through untouched

#### Scenario: Missing EIP-712 domain

- **WHEN** the challenge does not supply both the domain name and version
- **THEN** the response passes through untouched

#### Scenario: Not a 402

- **WHEN** the base fetch returns any status other than 402
- **THEN** `payFetch` returns that response without parsing requirements

### Requirement: EIP-3009 authorization payload

When a challenge passes the guards, `payFetch` SHALL obtain a signer through
`options.getSigner` and SHALL build an `ExactEvmAuthorization` with:

- `from` = the signer address;
- `to` = the challenge's `payTo`;
- `value` = the challenge's `maxAmountRequired`;
- `validAfter` = `"0"`;
- `validBefore` = the current Unix time plus `maxTimeoutSeconds`;
- `nonce` = a fresh 32-byte random value.

The signer SHALL use EIP-712 typed data with `TransferWithAuthorization` fields
`from`, `to`, `value`, `validAfter`, `validBefore`, and `nonce`, and a domain
carrying `name`, `version`, `chainId`, and `verifyingContract`.

The payment payload SHALL be `{ x402Version: 1, scheme: "exact", network,
payload: { signature, authorization } }`, base64-encoded into the `X-PAYMENT`
header.

In a browser, the adapter SHALL switch to the challenge network (or add it when
the wallet reports it missing) before requesting the signature. In Node.js, it
SHALL use the signer as created and SHALL NOT call wallet-switch RPC methods.

`options.onPayment` SHALL be called with the amount and resource before signing.

#### Scenario: EIP-3009 payload matches the challenge

- **WHEN** a payable challenge is signed
- **THEN** the `to`, `value`, and domain verifying contract match the
  challenge, and the nonce is a fresh 32-byte value

#### Scenario: Browser chain switch

- **WHEN** the environment is a browser and the wallet is on another chain
- **THEN** `payFetch` requests `wallet_switchEthereumChain` and, if the wallet
  reports the chain missing, `wallet_addEthereumChain` before signing

#### Scenario: Node signer skips wallet switching

- **WHEN** `location` is undefined
- **THEN** `payFetch` does not call `wallet_switchEthereumChain`

#### Scenario: Payment callback fires before signing

- **WHEN** a challenge passes the guards
- **THEN** `onPayment` receives the amount and resource before the signature is
  requested

### Requirement: Guarded payment composes below the proof gate

The system SHALL allow `wrapFetchWithProof` to take a
`WrapFetchWithProofConfig` with separate `proof` and `payment` options. When
`payment` includes `getSigner`, the wrapper SHALL compose `payFetch` below
`proveRoleFromArtifact`, so the order is proof → payment guards → base fetch.
When no signer is supplied, the request SHALL pass through unpaid; nothing is
signed implicitly.

#### Scenario: Proof runs before payment

- **WHEN** a request is made through the configured proof/payment wrapper
- **THEN** the role proof is generated and verified before the 402 challenge is
  examined for payment

#### Scenario: No payment signer configured

- **WHEN** `payment.getSigner` is absent
- **THEN** the wrapper passes the 402 response through without signing

#### Scenario: Payment guard refuses

- **WHEN** the proof passes but the 402 challenge fails a payment guard
- **THEN** the response is returned untouched and no EIP-3009 signature is
  produced

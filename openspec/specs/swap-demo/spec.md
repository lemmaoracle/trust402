## Purpose

Defines the narrated Proof-Before-Swap demo: its phase order, signing card, real consent, proof gate, settlement block, live/dry parity, and summary.

## Requirements

### Requirement: Swap demo phase order

The system SHALL provide the narrated Proof-Before-Swap scenario through
`pnpm scenario`, with the following phases in order:

1. **Phase 1 — Agent Loaded**: skill line and shortened agent wallet.
2. **Phase 2 — Delegation as a Contract**: scope, recipient, monthly cap,
   treasury, signer, and budget bar.
3. **Phase 3 — Agent Noticed a Shortage**: agent thinking, stock meter, and the
   detergent proposal.
4. **Phase 4 — User**: the real consent prompt for the detergent order.
5. **Phase 5 — Quote & Intent**: the signing card, then the Phase 6 banner.
6. **Phase 6 — Gate → Sign → Swap**: proof spinner, gate verdict, ticks, swap
   transaction, and the Lemma verification block.
7. **Phase 7 — The Bigger Basket**: the over-cap proposal, consent, refusal, and
   closing line.
8. **Summary**: budget, proof timeline, attestation note, balances, and closing
   line.

Every phase boundary SHALL wait for Enter so the presenter controls the pace.
The live and dry paths SHALL use the same phases, copy, and pacing; only speed
and chain I/O differ.

#### Scenario: Phase banners and Enter gates

- **WHEN** the scenario runs from start to finish
- **THEN** each phase is labelled with its banner and the flow waits for Enter
  at each milestone before advancing

#### Scenario: Dry run uses the same beats

- **WHEN** `pnpm scenario --dry` runs
- **THEN** it prints the same cards, verdicts, and refusal copy at rehearsal
  speed with no chain I/O

### Requirement: Real consent in Phases 4 and 7

The system SHALL ask for consent with `askYesNo`, which displays a `[y/N]`
prompt and treats only `y` or `yes` as affirmative. The scenario SHALL echo the
answer as `> yes` or `> no`.

When the user declines in Phase 4, the agent SHALL leave the order for now and
the flow SHALL go to the summary without building an intent or generating a
proof. When the user declines in Phase 7, the flow SHALL go to the summary
without attempting the over-cap trade.

The dry path SHALL answer yes automatically; the live path SHALL use the real
stdin answer.

#### Scenario: User says yes to the detergent

- **WHEN** the user answers `y` or `yes` to "Order the detergent?"
- **THEN** the scenario prints `> yes` and continues to Phase 5

#### Scenario: User says no to the detergent

- **WHEN** the user answers anything else to "Order the detergent?"
- **THEN** the scenario prints `> no`, shows the agent's acknowledgement, and
  skips to the summary without a trade

#### Scenario: User says no to the multipack

- **WHEN** the user answers anything other than `y` or `yes` to "Order the
  fabric softener multipack?"
- **THEN** the scenario prints `> no` and does not attempt the over-cap trade

#### Scenario: Dry run consents automatically

- **WHEN** the scenario runs with `--dry`
- **THEN** both consent prompts resolve to yes without reading stdin

### Requirement: Phase 5 signing card before proof

The system SHALL display the signing card after the quote and intent are fixed
and before the proof is generated. The pre-tool gate SHALL call `onIntentReady`
with the finalized intent and hash; the demo SHALL render the card from those
values, then wait for Enter and display the Phase 6 banner.

The card SHALL show the pair, amount sold, quoted amount received, USD value and
cap, recipient (shortened, marked as the agent's wallet), validity deadline, and
a shortened intent hash. The card title SHALL be "WHAT I AM ABOUT TO SIGN".

Phase 7 SHALL pass `showCard: false`, so the refusal keeps its own visual.

#### Scenario: Card appears before the proof spinner

- **WHEN** Phase 5 begins and the quote fixes the intent
- **THEN** the card is printed before the proof is attempted, the flow waits for
  Enter, and the Phase 6 banner appears next

#### Scenario: Card contents match the intent

- **WHEN** the card is rendered
- **THEN** the USD value, recipient, deadline, and intent hash shown are the
  values the proof will be bound to

#### Scenario: Phase 7 does not show the card

- **WHEN** the over-cap basket is attempted
- **THEN** Phase 7 skips the signing card and shows the refusal card instead

### Requirement: Phase 6 proof gate and Lemma verification block

The Phase 6 banner SHALL appear after the Phase 5 card's Enter gate. The proof
attempt SHALL be shown with a spinner labelled "Attempting swap-intent proof
locally". On completion, the scenario SHALL print a gate verdict:

- passed: `✓ PROOF PASSED` with `intent-bound proof · <usd> ≤ <cap>`;
- rejected: `✗ PROOF REJECTED` with the rejection reason.

A passed trade SHALL light the following ticks in order: proof bound to this
intent (`swap-intent-v5`), signature made by the gated signer, and swap sent on
Unichain Sepolia. It SHALL then print the swap transaction hash.

After the swap result is on screen, the scenario SHALL display the Lemma
verification block:

1. a separator and `Lemma verification`;
2. `Verification ID` with the submission's `verificationId`, when available;
3. a spinner labelled `Verification tx` while polling `ProofSettled` for that
   verification ID, for up to 60 seconds;
4. on success, `Verification tx` with the explorer link shortened to the
   terminal width;
5. on timeout, `Verification tx not found within 60s`.

The verification ID is available from the submission response earlier, but the
scenario SHALL display it only after the swap/signature visuals, and SHALL NOT
block the swap on submission. If submission is unavailable, the scenario SHALL
print a warning and skip the block.

#### Scenario: Passed trade shows the ticks and settlement link

- **WHEN** the proof verifies and the swap is sent
- **THEN** the gate verdict is passed, the three ticks light in order, the swap
  transaction is printed, the verification ID is printed, and the settlement
  transaction link appears after the spinner finds `ProofSettled`

#### Scenario: Settlement transaction is slow

- **WHEN** `ProofSettled` does not appear within 60 seconds
- **THEN** the spinner ends with `Verification tx not found within 60s` and the
  demo continues

#### Scenario: Submission unavailable

- **WHEN** the Lemma proof submission returned no verification ID
- **THEN** the scenario prints a warning and continues without blocking

#### Scenario: Rejected proof

- **WHEN** the proof cannot be generated or verification fails
- **THEN** the gate verdict is rejected and the ticks show `Did not proceed`

### Requirement: Phase 7 refusal after a real yes

Phase 7 SHALL first present the over-cap proposal and its cost, wait for Enter,
and ask for consent. Only after a real yes SHALL the scenario submit the trade
with `showCard: false`.

The over-cap amount SHALL reach the prover and fail the circuit constraint,
reported as `UNSATISFIABLE_WITNESS`. The scenario SHALL then show the banner
`Phase 7: PROOF CANNOT BE FORMED — Nothing Signed`, wait half a gate beat, and
render the refusal card with:

- `<$attempted> > <$cap> delegated cap`;
- "No witness satisfies the circuit — proof cannot be formed.";
- "Signatures: 0 — nothing was signed.";
- the refusal code.

The scenario SHALL then print the agent's closing line chosen from the refusal
code (`UNSATISFIABLE_WITNESS`, `CUMULATIVE_LIMIT_EXCEEDED`, `USD_LIMIT_EXCEEDED`
and `USD_MISMATCH` use the over-limit line; `INTENT_REPLAYED` uses the replay
line; anything else uses the generic refusal line) and wait for Enter before the
summary.

#### Scenario: Over-cap trade reaches the prover

- **WHEN** the user says yes to the $62 multipack against the $50 cap
- **THEN** the trade is attempted, the local proof fails, and the refusal card
  shows `UNSATISFIABLE_WITNESS` with zero signatures

#### Scenario: Refusal copy matches the code

- **WHEN** the refusal code is a USD or cumulative-limit code
- **THEN** the agent's closing line says no valid proof can be formed for this
  trade and offers to raise the limit or order one

#### Scenario: No refusal card before consent

- **WHEN** the user has not yet answered the Phase 7 consent prompt
- **THEN** the refusal banner and card are not displayed

### Requirement: Live and dry execution paths

The live path SHALL require the identity artifact at the repository root and
SHALL NOT fall back to a simulated trade. It SHALL quote the real Uniswap
Trading API, prove locally with the real artifact, sign through the signer gate,
send on Unichain Sepolia, and read real balances.

The dry path SHALL use a well-known dummy key, simulate the quote and intent
hash, send nothing, and read no chain state. It SHALL display simulated balances
and a simulated success transaction. A dry run SHALL never read the real private
key even when one is present in the environment.

The scenario SHALL use a 5000-cent monthly cap, an approximately 810-cent
detergent trade, and an approximately 6200-cent multipack trade.

#### Scenario: Live run requires a real artifact

- **WHEN** the artifact is missing in a live run
- **THEN** the scenario stops with an error instead of showing a simulated swap

#### Scenario: Dry run never uses the real key

- **WHEN** `--dry` is set and a real `AGENT_PRIVATE_KEY` is in the environment
- **THEN** the scenario uses the dummy key and performs no signing or sending

#### Scenario: Live over-cap proof fails locally

- **WHEN** the live scenario attempts the 6200-cent trade against the 5000-cent
  cap
- **THEN** local Groth16 proving fails on the circuit constraint and no
  signature is produced

### Requirement: Swap demo summary

After Phase 7 or an early decline, the scenario SHALL print a summary with:

- a budget bar showing spent and remaining cents;
- a proof timeline (intent built, proof bound to the hash and verified, swap
  sent or no swap);
- the refused second basket and its amount when attempted;
- an attestation note explaining that the proof was checked before the
  transaction and the on-chain attestation is the record;
- final WETH and USDC balances;
- a closing line that matches what the user chose and whether the trade
  succeeded;
- a dry-run note when applicable;
- an Enter gate to finish.

#### Scenario: Successful live summary

- **WHEN** the detergent trade succeeds and the multipack is refused
- **THEN** the summary shows the spend, proof timeline, refused amount,
  attestation note, balances, and the closing line

#### Scenario: Declined summary

- **WHEN** the user declines the first order
- **THEN** the summary shows that no purchase was attempted and spends nothing

#### Scenario: Dry summary

- **WHEN** the scenario ran with `--dry`
- **THEN** the summary notes that no chain state changed

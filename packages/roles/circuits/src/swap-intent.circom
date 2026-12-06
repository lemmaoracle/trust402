pragma circom 2.1.0;

include "circomlib/circuits/poseidon.circom";
include "circomlib/circuits/comparators.circom";

/**
 * SwapIntent — proves an agent holds a required role AND an attempt to swap is
 * inside the gate's USD ceiling, bound to a specific swap intent.
 *
 * This is the Uniswap (Proof-Before-Swap) variant of RoleSpendLimit. The
 * difference: the intent hash is a public input passed through unchanged
 * (`intentHashOut <== intentHash`). A verifier therefore proves "these exact
 * public inputs belong to this proof", so a caller cannot present the proof
 * with a different intent hash than the one the prover committed to.
 *
 * Private inputs:
 *   credentialCommitment  Poseidon commitment to the agent's normalized credential
 *   roleHash              Hash of the role the agent claims
 *   spendLimit            Agent's spend limit from the credential (USD cents)
 *   salt                  Binding randomness
 *   intentSalt            Binding randomness tying this proof to one intent
 *                         (kept private so the binding is not forgeable from
 *                         the public intent hash alone)
 *
 * Public inputs:
 *   requiredRoleHash      Hash of the role required by the gate
 *   maxSpend              Ceiling imposed by the gate (USD cents)
 *   nowSec                Current unix timestamp (freshness only)
 *   roleGateCommitment    Poseidon4(credentialCommitment, roleHash, spendLimit, salt)
 *   credentialCommitmentPublic Same as private credentialCommitment
 *   intentHash            keccak-derived swap intent hash (BN254-reduced)
 *   intentBinding         Poseidon4(intentHash, attemptedSpend, intentSalt, nowSec)
 *   agentAddress          the agent wallet expected by the gate
 *   validUntil            intent validity, unix seconds
 *   deadline              transaction deadline, unix seconds
 *
 * Constraints:
 *   1. roleHash === requiredRoleHash
 *   2. spendLimit <= maxSpend
 *   3. Poseidon4(credentialCommitment, roleHash, spendLimit, salt) === roleGateCommitment
 *   4. credentialCommitment === credentialCommitmentPublic
 *   5. Poseidon4(intentHash, attemptedSpend, intentSalt, nowSec) === intentBinding
 *      (the prover commits to exactly this intentHash for exactly this attempt)
 *   6. attemptedSpend <= maxSpend
 *      (attemptedSpend is a private input; it is bound through 5)
 *   7. validUntil >= nowSec
 *   8. deadline >= nowSec
 *
 * The buy-token recipient is not a separate signal: it is committed to by
 * intentHash, and the verifier checks `intent.recipient === agentAddress`
 * against the preimage of that hash. Keeping it out of the public list keeps
 * the circuit at 10 public signals, which is the maximum LemmaProofSettlement
 * supports on-chain.
 *
 * Note: credential validity (expiresAt / revoked) and the cumulative budget are
 * NOT in this circuit. They are carried by agent-identity-v1 and by the gate's
 * ledger respectively (see `verify` / `replayGuard` / cumulative ledger on the
 * buyer side).
 */

template SwapIntent() {
    // ── Private ─────────────────────────────────────────────────────
    signal input credentialCommitment;
    signal input roleHash;
    signal input spendLimit;
    signal input salt;
    signal input intentSalt;
    signal input attemptedSpend;

    // ── Public ──────────────────────────────────────────────────────
    signal input requiredRoleHash;
    signal input maxSpend;
    signal input nowSec;
    signal input roleGateCommitment;
    signal input credentialCommitmentPublic;
    signal input intentHash;
    signal input intentBinding;
    signal input agentAddress;
    signal input validUntil;
    signal input deadline;

    // 1. Role membership
    roleHash === requiredRoleHash;

    // 2. Credential spend ceiling
    component leqCredential = LessEqThan(128);
    leqCredential.in[0] <== spendLimit;
    leqCredential.in[1] <== maxSpend;
    leqCredential.out === 1;

    // 3. Credential binding
    component binder = Poseidon(4);
    binder.inputs[0] <== credentialCommitment;
    binder.inputs[1] <== roleHash;
    binder.inputs[2] <== spendLimit;
    binder.inputs[3] <== salt;
    binder.out === roleGateCommitment;

    // 4. Cross-proof correlation
    credentialCommitment === credentialCommitmentPublic;

    // 5. Intent binding: ties the proof to this exact intent hash + attempt
    component intentBinder = Poseidon(4);
    intentBinder.inputs[0] <== intentHash;
    intentBinder.inputs[1] <== attemptedSpend;
    intentBinder.inputs[2] <== intentSalt;
    intentBinder.inputs[3] <== nowSec;
    intentBinder.out === intentBinding;

    // 6. Attempt ceiling (USD cents; 128 bits for headroom)
    component leqAttempt = LessEqThan(128);
    leqAttempt.in[0] <== attemptedSpend;
    leqAttempt.in[1] <== maxSpend;
    leqAttempt.out === 1;

    // 7-8. The proof is only valid while the intent is still live.
    component validUntilCheck = GreaterEqThan(128);
    validUntilCheck.in[0] <== validUntil;
    validUntilCheck.in[1] <== nowSec;
    validUntilCheck.out === 1;

    component deadlineCheck = GreaterEqThan(128);
    deadlineCheck.in[0] <== deadline;
    deadlineCheck.in[1] <== nowSec;
    deadlineCheck.out === 1;
}

component main {public [requiredRoleHash, maxSpend, nowSec, roleGateCommitment, credentialCommitmentPublic, intentHash, intentBinding, agentAddress, validUntil, deadline]} = SwapIntent();

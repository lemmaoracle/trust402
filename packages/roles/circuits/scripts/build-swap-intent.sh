#!/usr/bin/env bash
set -euo pipefail

# Build swap-intent-v5 after role-spend-limit-v1 (which creates the pot12 ptau).
#
#   pnpm build:circuit            # role-spend-limit-v1
#   bash scripts/build-swap-intent.sh
#
# v5 keeps the intent-expiry constraints on top of the v1 role + spend +
# intent-binding checks and stays within the 10 public signals that
# LemmaProofSettlement supports on-chain.

CIRCUIT_NAME="swap-intent"
CIRCUIT_ID="swap-intent-v5"
SCRIPT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
SRC_DIR="$SCRIPT_DIR/src"
BUILD_DIR="$SCRIPT_DIR/build"
PTAU_DIR="$BUILD_DIR/ptau"
CIRCOMLIB_DIR="$SCRIPT_DIR/node_modules"
SNARKJS="npx snarkjs"

PTAU="$PTAU_DIR/pot12_final.ptau"
if [ ! -f "$PTAU" ]; then
  echo "→ pot12_final.ptau missing; run 'pnpm build' in packages/roles/circuits first"
  exit 1
fi

echo "→ compiling $CIRCUIT_NAME"
circom "$SRC_DIR/$CIRCUIT_NAME.circom" \
  --r1cs \
  --wasm \
  --sym \
  -l "$CIRCOMLIB_DIR" \
  -o "$BUILD_DIR"

mv "$BUILD_DIR/$CIRCUIT_NAME.r1cs" "$BUILD_DIR/${CIRCUIT_ID}.r1cs" 2>/dev/null || true
mv "$BUILD_DIR/$CIRCUIT_NAME.sym" "$BUILD_DIR/${CIRCUIT_ID}.sym" 2>/dev/null || true
if [ -d "$BUILD_DIR/${CIRCUIT_NAME}_js" ]; then
  rm -rf "$BUILD_DIR/${CIRCUIT_ID}_js"
  mv "$BUILD_DIR/${CIRCUIT_NAME}_js" "$BUILD_DIR/${CIRCUIT_ID}_js"
  mv "$BUILD_DIR/${CIRCUIT_ID}_js/${CIRCUIT_NAME}.wasm" \
    "$BUILD_DIR/${CIRCUIT_ID}_js/${CIRCUIT_ID}.wasm" 2>/dev/null || true
fi

echo "→ constraint info"
$SNARKJS r1cs info "$BUILD_DIR/${CIRCUIT_ID}.r1cs"

echo "→ phase 2 setup"
$SNARKJS groth16 setup \
  "$BUILD_DIR/${CIRCUIT_ID}.r1cs" \
  "$PTAU" \
  "$BUILD_DIR/${CIRCUIT_ID}_0000.zkey"

$SNARKJS zkey contribute \
  "$BUILD_DIR/${CIRCUIT_ID}_0000.zkey" \
  "$BUILD_DIR/${CIRCUIT_ID}_final.zkey" \
  --name="First contribution" -v -e="trust402 ${CIRCUIT_ID}"

echo "→ exporting verification key"
$SNARKJS zkey export verificationkey \
  "$BUILD_DIR/${CIRCUIT_ID}_final.zkey" \
  "$BUILD_DIR/${CIRCUIT_ID}_vkey.json"

echo "→ exporting Solidity verifier"
$SNARKJS zkey export solidityverifier \
  "$BUILD_DIR/${CIRCUIT_ID}_final.zkey" \
  "$BUILD_DIR/SwapIntentVerifierV5.sol"
sed -i 's/contract Groth16Verifier/contract SwapIntentVerifierV5/' \
  "$BUILD_DIR/SwapIntentVerifierV5.sol"

echo "✓ $CIRCUIT_ID built"

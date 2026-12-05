#!/usr/bin/env node
/**
 * Register swap-intent-v2 on the Lemma oracle so `proveSwapIntent` works.
 *
 * Mirrors register-circuit.ts: upload the wasm/zkey to IPFS (Pinata), then
 * register the circuit metadata with the on-chain Groth16 verifier. The demo
 * verifies locally (proof binding), but the proof itself is produced and
 * attested by Lemma, so the circuit must exist there.
 *
 *   pnpm --filter @trust402/roles register:swap-intent
 */
import { create, circuits } from "@lemmaoracle/sdk";
import type { LemmaClient, CircuitMeta } from "@lemmaoracle/spec";
import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PKG_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
dotenv.config({ path: path.join(PKG_ROOT, "..", "..", ".env") });
// .envrc is direnv-style (export KEY=value); normalize for dotenv.
const envrcPath = path.join(PKG_ROOT, "..", "..", ".envrc");
if (fs.existsSync(envrcPath)) {
  const lines = fs.readFileSync(envrcPath, "utf8")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== "" && !l.startsWith("#"))
    .map((l) => l.replace(/^export\s+/, "").replace(/^([A-Za-z_]\w*)\s*=\s*['"]?(.*?)['"]?$/, "$1=$2"))
    .join("\n");
  dotenv.parse(lines);
  for (const [k, v] of Object.entries(dotenv.parse(lines))) {
    if (process.env[k] === undefined) process.env[k] = String(v);
  }
}

const LEMMA_API_KEY = process.env.LEMMA_API_KEY;
const PINATA_API_KEY = process.env.PINATA_API_KEY;
const PINATA_SECRET_API_KEY = process.env.PINATA_SECRET_API_KEY;
const WASM_URL = process.env.SWAP_INTENT_V2_WASM_URL;
const ZKEY_URL = process.env.SWAP_INTENT_V2_ZKEY_URL;
const VERIFIER = process.env.SWAP_INTENT_V2_VERIFIER_ADDRESS;
const CHAIN_ID = Number(process.env.CHAIN_ID ?? 1301);
const pinnedUrls =
  WASM_URL !== undefined && WASM_URL.length > 0 &&
  ZKEY_URL !== undefined && ZKEY_URL.length > 0;

const upload = (filePath: string, name: string): Promise<string> => {
  const form = new FormData();
  form.append("file", new Blob([fs.readFileSync(filePath)]), name);
  form.append("pinataMetadata", JSON.stringify({ name, keyvalues: { project: "trust402-swap-intent" } }));
  form.append("pinataOptions", JSON.stringify({ cidVersion: 0 }));
  return fetch("https://api.pinata.cloud/pinning/pinFileToIPFS", {
    method: "POST",
    headers: { pinata_api_key: PINATA_API_KEY!, pinata_secret_api_key: PINATA_SECRET_API_KEY! },
    body: form,
  }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`pinata ${r.status}`))))
    .then((d: { IpfsHash: string }) => `ipfs://${d.IpfsHash}`);
};

const main = async (): Promise<void> => {
  if (
    LEMMA_API_KEY === undefined ||
    (!pinnedUrls && (!PINATA_API_KEY || !PINATA_SECRET_API_KEY))
  ) {
    return Promise.reject(
      new Error(
        "Missing LEMMA_API_KEY, or PINATA keys / SWAP_INTENT_V2_*_URL",
      ),
    );
  }
  const wasm = path.join(PKG_ROOT, "circuits/build/swap-intent-v2_js/swap-intent-v2.wasm");
  const zkey = path.join(PKG_ROOT, "circuits/build/swap-intent-v2_final.zkey");
  const [wasmUrl, zkeyUrl] = pinnedUrls
    ? [WASM_URL!, ZKEY_URL!]
    : await Promise.all([
        upload(wasm, "swap-intent-v2.wasm"),
        upload(zkey, "swap-intent-v2_final.zkey"),
      ]);
  const client: LemmaClient = create({ apiBase: "https://workers.lemma.workers.dev", apiKey: LEMMA_API_KEY! });
  const meta: CircuitMeta = {
    circuitId: "swap-intent-v2",
    schema: "passthrough-v1",
    description: "Role + spend ceiling + recipient/expiry, bound to a public swap intent hash.",
    inputs: [
      "requiredRoleHash",
      "maxSpend",
      "nowSec",
      "roleGateCommitment",
      "credentialCommitmentPublic",
      "intentHash",
      "intentBinding",
      "agentAddress",
      "recipient",
      "validUntil",
      "deadline",
    ],
    verifiers: VERIFIER === undefined
      ? []
      : [{ type: "onchain" as const, address: VERIFIER, chainId: CHAIN_ID, alg: "groth16-bn254-snarkjs" }],
    artifact: {
      location: {
        type: pinnedUrls ? "https" : "ipfs",
        wasm: wasmUrl,
        zkey: zkeyUrl,
      },
    },
  };
  const result = await circuits.register(client, meta);
  console.log("circuit registered:", result.circuitId);
};

main().catch((e) => { console.error(e); process.exit(1); });

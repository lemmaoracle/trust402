import { describe, it, expect } from "vitest";
import { verifyTypedData } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { nodeSigner } from "./node-signer.js";

const PRIVATE_KEY =
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const EXPECTED_ADDRESS = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
const USDC_BASE_SEPOLIA = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";

const TRANSFER_TYPES = {
  TransferWithAuthorization: [
    { name: "from", type: "address" },
    { name: "to", type: "address" },
    { name: "value", type: "uint256" },
    { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" },
    { name: "nonce", type: "bytes32" },
  ],
} as const;

const DOMAIN = {
  name: "USDC",
  version: "2",
  chainId: 84532,
  verifyingContract: USDC_BASE_SEPOLIA,
} as const;

const signTypedDataOf = (signer: ReturnType<typeof nodeSigner>) => {
  const fn = signer.signTypedData;
  if (fn === undefined) throw new Error("nodeSigner must expose signTypedData");
  return fn;
};

describe("nodeSigner", () => {
  it("derives the viem account address from the private key", () => {
    const signer = nodeSigner(PRIVATE_KEY);
    const account = privateKeyToAccount(PRIVATE_KEY as `0x${string}`);
    expect(signer.address).toBe(account.address);
    expect(signer.address).toBe(EXPECTED_ADDRESS);
  });

  it("defaults eth_chainId to Unichain Sepolia (0x515)", async () => {
    const signer = nodeSigner(PRIVATE_KEY);
    await expect(signer.provider.request({ method: "eth_chainId" })).resolves.toBe(
      "0x515",
    );
  });

  it("reports a configured chain", async () => {
    const signer = nodeSigner(PRIVATE_KEY, { chainId: 84532 });
    await expect(signer.provider.request({ method: "eth_chainId" })).resolves.toBe(
      "0x14a34",
    );
  });

  it("answers eth_accounts with the signer address", async () => {
    const signer = nodeSigner(PRIVATE_KEY);
    await expect(
      signer.provider.request({ method: "eth_accounts" }),
    ).resolves.toEqual([EXPECTED_ADDRESS]);
  });

  it("rejects eth_signTypedData_v4 with a use-signTypedData hint", async () => {
    const signer = nodeSigner(PRIVATE_KEY);
    await expect(
      signer.provider.request({ method: "eth_signTypedData_v4" }),
    ).rejects.toThrow("eth_signTypedData_v4 not available (use signTypedData)");
  });

  it("rejects unsupported RPC methods", async () => {
    const signer = nodeSigner(PRIVATE_KEY);
    await expect(
      signer.provider.request({ method: "eth_sendTransaction" }),
    ).rejects.toThrow("Unsupported RPC method: eth_sendTransaction");
  });

  it("signs EIP-712 payloads that verify against the signer address", async () => {
    const signer = nodeSigner(PRIVATE_KEY);
    const message = {
      from: EXPECTED_ADDRESS as `0x${string}`,
      to: `0x${"1".repeat(40)}`,
      value: "5000",
      validAfter: "0",
      validBefore: "9999999999",
      nonce: `0x${"ab".repeat(32)}` as `0x${string}`,
    } as const;

    const signature = await signTypedDataOf(signer)({
      domain: DOMAIN,
      types: TRANSFER_TYPES,
      primaryType: "TransferWithAuthorization",
      message,
    });

    expect(signature).toMatch(/^0x[0-9a-f]{130}$/);
    await expect(
      verifyTypedData({
        address: EXPECTED_ADDRESS,
        domain: DOMAIN,
        types: TRANSFER_TYPES,
        primaryType: "TransferWithAuthorization",
        message: message as unknown as {
          from: `0x${string}`;
          to: `0x${string}`;
          value: bigint;
          validAfter: bigint;
          validBefore: bigint;
          nonce: `0x${string}`;
        },
        signature: signature as `0x${string}`,
      }),
    ).resolves.toBe(true);
  });

  it("produces different signatures for different messages", async () => {
    const signer = nodeSigner(PRIVATE_KEY);
    const baseMessage = {
      from: EXPECTED_ADDRESS,
      to: `0x${"1".repeat(40)}`,
      validAfter: "0",
      validBefore: "9999999999",
      nonce: `0x${"ab".repeat(32)}`,
    } as const;

    const sigA = await signTypedDataOf(signer)({
      domain: DOMAIN,
      types: TRANSFER_TYPES,
      primaryType: "TransferWithAuthorization",
      message: { ...baseMessage, value: "5000" },
    });
    const sigB = await signTypedDataOf(signer)({
      domain: DOMAIN,
      types: TRANSFER_TYPES,
      primaryType: "TransferWithAuthorization",
      message: { ...baseMessage, value: "5001" },
    });

    expect(sigA).not.toBe(sigB);
  });
});

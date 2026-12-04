/**
 * Node.js signer factory — creates an x402-compatible Signer from a private key.
 *
 * Uses viem's privateKeyToAccount + custom EIP-1193 provider (no browser wallet).
 * Exported so callers (agents, cron, scripts) don't need a direct viem
 * dependency just to sign x402 payments.
 *
 * Ported from lemma/packages/trust402 (node-signer.ts).
 */
import { privateKeyToAccount } from "viem/accounts";
import { type Signer } from "./pay-fetch.js";
import { UNICHAIN_SEPOLIA_CHAIN_ID } from "./swap-intent.js";

/**
 * Create a Signer for Node.js from a hex private key.
 *
 * viem's WalletClient does not support the raw eth_signTypedData_v4 RPC, so
 * this Signer exposes signTypedData directly (the payFetch path) and reports
 * eth_signTypedData_v4 as unavailable if it is ever called.
 */
export type NodeSignerOptions = Readonly<{
  /** Chain the signer reports from eth_chainId. Default: Unichain Sepolia. */
  chainId?: number;
}>;

export const nodeSigner = (
  privateKey: string,
  options?: NodeSignerOptions,
): Signer => {
  const chainIdHex = `0x${(options?.chainId ?? UNICHAIN_SEPOLIA_CHAIN_ID).toString(16)}`;
  const account = privateKeyToAccount(privateKey as `0x${string}`);
  return {
    address: account.address,
    provider: {
      request: ({ method }: Readonly<{ method: string }>) =>
        method === "eth_signTypedData_v4"
          ? Promise.reject(
              new Error("eth_signTypedData_v4 not available (use signTypedData)"),
            )
          : method === "eth_chainId"
            ? Promise.resolve(chainIdHex)
            : method === "eth_accounts"
              ? Promise.resolve([account.address])
              : Promise.reject(
                  new Error(`Unsupported RPC method: ${method}`),
                ),
    },
    signTypedData: async (params) => {
      const { domain, types, primaryType, message } = params;
      return account.signTypedData({
        domain,
        types,
        primaryType,
        message,
      });
    },
  };
};

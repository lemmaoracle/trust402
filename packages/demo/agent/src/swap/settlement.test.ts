import { describe, expect, it, vi } from "vitest";
import type { PublicClient } from "viem";
import { LEMMA_PROOF_SETTLEMENT_ADDRESSES, waitForSettlementTx } from "./settlement.js";

const TX_HASH = `0x${"ab".repeat(32)}` as const;

describe("waitForSettlementTx", () => {
  it("polls until ProofSettled appears", async () => {
    const getLogs = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ transactionHash: TX_HASH }]);
    const client = {
      getBlockNumber: vi.fn().mockResolvedValue(1000n),
      getLogs,
    } as unknown as PublicClient;
    const sleep = vi.fn().mockResolvedValue(undefined);

    const result = await waitForSettlementTx(client, {
      chainId: 1301,
      verificationId: "vrf_test",
      intervalMs: 1,
      sleep,
    });

    expect(result).toBe(TX_HASH);
    expect(getLogs).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
    const params = getLogs.mock.calls[0]?.[0] as {
      address: string;
      fromBlock: bigint;
      toBlock: string;
    };
    expect(params.address).toBe(LEMMA_PROOF_SETTLEMENT_ADDRESSES[1301]);
    expect(params.fromBlock).toBe(500n);
    expect(params.toBlock).toBe("latest");
  });

  it("returns undefined when the chain has no settlement address", async () => {
    const getLogs = vi.fn();
    const client = {
      getBlockNumber: vi.fn(),
      getLogs,
    } as unknown as PublicClient;

    await expect(
      waitForSettlementTx(client, { chainId: 1, verificationId: "vrf_test" }),
    ).resolves.toBeUndefined();
    expect(getLogs).not.toHaveBeenCalled();
  });

  it("stops at the timeout", async () => {
    const getLogs = vi.fn().mockResolvedValue([]);
    const client = {
      getBlockNumber: vi.fn().mockResolvedValue(1000n),
      getLogs,
    } as unknown as PublicClient;
    let clock = 0;
    const now = (): number => {
      clock += 30;
      return clock;
    };

    const result = await waitForSettlementTx(client, {
      chainId: 1301,
      verificationId: "vrf_test",
      timeoutMs: 10,
      intervalMs: 0,
      now,
      sleep: () => Promise.resolve(),
    });

    expect(result).toBeUndefined();
  });
});

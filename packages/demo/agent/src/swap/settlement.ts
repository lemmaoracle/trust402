/**
 * Find the LemmaProofSettlement transaction for a submitted proof.
 *
 * `proofs.submit` returns as soon as the proof is accepted; the off-chain
 * verification and the settlement transaction happen asynchronously. The
 * settlement contract emits `ProofSettled`, indexed by the API's
 * `keccak256(verificationId)`, so the demo can poll for the receipt without
 * asking the API for a tx hash it does not expose.
 */
import { keccak256, parseAbiItem, toBytes, type PublicClient } from "viem";

/** LemmaProofSettlement addresses used by the demo. */
export const LEMMA_PROOF_SETTLEMENT_ADDRESSES: Readonly<
  Partial<Record<number, `0x${string}`>>
> = {
  1301: "0xB47Ab282AAc1d0e5EFE79a2De9a251EEae602D6B",
};

const PROOF_SETTLED = parseAbiItem(
  "event ProofSettled(bytes32 indexed verificationId, bytes32 indexed docHash, bytes32 indexed circuitIdHash, address verifier, bool valid)",
);

export type SettlementWaitOptions = Readonly<{
  chainId: number;
  /** The `verificationId` returned by `proofs.submit`. */
  verificationId: string;
  /** How far back the first poll looks. Defaults to 500 blocks. */
  lookbackBlocks?: bigint;
  /** Give up after this long. Defaults to 60s. */
  timeoutMs?: number;
  /** Poll interval. Defaults to 1s. */
  intervalMs?: number;
  /** Injectable for tests. */
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}>;

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Poll the settlement contract for `ProofSettled(verificationId)`.
 * Returns the transaction hash, or undefined when it does not appear in time.
 */
export const waitForSettlementTx = async (
  client: PublicClient,
  options: SettlementWaitOptions,
): Promise<`0x${string}` | undefined> => {
  const settlement = LEMMA_PROOF_SETTLEMENT_ADDRESSES[options.chainId];
  if (settlement === undefined) return undefined;

  const verificationId = keccak256(toBytes(options.verificationId));
  const timeoutMs = options.timeoutMs ?? 60_000;
  const intervalMs = options.intervalMs ?? 1_000;
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? defaultSleep;
  const deadline = now() + timeoutMs;

  const lookback = options.lookbackBlocks ?? 500n;
  const latest = await client.getBlockNumber();
  const fromBlock = latest > lookback ? latest - lookback : 0n;

  const findTx = (): Promise<`0x${string}` | undefined> =>
    client
      .getLogs({
        address: settlement,
        event: PROOF_SETTLED,
        args: { verificationId },
        fromBlock,
        toBlock: "latest",
      })
      .then((logs) => logs[0]?.transactionHash);

  // Plain loop: the first check happens before sleeping, and each poll can
  // pick up a receipt that was mined while the previous request was in flight.
  let seen = await findTx();
  while (seen === undefined && now() < deadline) {
    await sleep(intervalMs);
    seen = await findTx();
  }
  return seen;
};

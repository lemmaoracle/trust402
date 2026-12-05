/**
 * File-backed approval ledger for the pre-tool hook.
 *
 * The hook runs in a separate process from the tool that signs, so the approval
 * has to survive the process boundary. The file stores the exact intent (with
 * its salt), its proof, and a coarse trade id keyed by the salted intent hash,
 * so the tool can find the newest approval and re-verify the proof before the
 * trade it is about to sign.
 *
 * Atomicity is demo-grade: writes go through a temp file + rename, but two
 * concurrent hook processes can still race on read-modify-write. Run one gate
 * per agent, or replace this store with a database when that matters.
 */
import type {
  SwapToolApproval,
  SwapToolApprovalLedger,
} from "@trust402/protocol";
import { latestSwapToolApproval } from "@trust402/protocol";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

type FileShape = Readonly<{
  approvals?: Readonly<Record<string, SwapToolApproval>>;
}>;

export const fileApprovalLedger = (path: string): SwapToolApprovalLedger => {
  /* eslint-disable-next-line functional/functional-parameters -- zero-arg closure over the file path */
  const read = (): Readonly<Record<string, SwapToolApproval>> =>
    existsSync(path)
      ? (JSON.parse(readFileSync(path, "utf8")) as FileShape).approvals ?? {}
      : {};

  /* eslint-disable functional/no-expression-statements -- fs boundary */
  const write = (approvals: Readonly<Record<string, SwapToolApproval>>): void => {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    const temp = `${path}.${String(process.pid)}.tmp`;
    writeFileSync(temp, JSON.stringify({ approvals }, null, 2), { mode: 0o600 });
    renameSync(temp, path);
  };
  /* eslint-enable functional/no-expression-statements */

  const recordNew = (
    approvals: Readonly<Record<string, SwapToolApproval>>,
    key: string,
    approval: SwapToolApproval,
  ): boolean => {
    write({ ...approvals, [key]: { ...approval, uses: 0 } });
    return true;
  };

  const remove = (
    approvals: Readonly<Record<string, SwapToolApproval>>,
    key: string,
  ): Readonly<Record<string, SwapToolApproval>> => {
    const { [key]: _removed, ...rest } = approvals;
    return rest;
  };

  const consumeExisting = (
    approvals: Readonly<Record<string, SwapToolApproval>>,
    key: string,
  ): Promise<boolean> => {
    write(remove(approvals, key));
    return Promise.resolve(true);
  };

  const useExisting = (
    approvals: Readonly<Record<string, SwapToolApproval>>,
    key: string,
    found: SwapToolApproval,
  ): Promise<boolean> => {
    write({
      ...approvals,
      [key]: { ...found, uses: found.uses + 1 },
    });
    return Promise.resolve(true);
  };

  return {
    record: (approval) => {
      const approvals = read();
      const key = approval.intentHash.toLowerCase();
      return Object.hasOwn(approvals, key)
        ? Promise.resolve(false)
        : Promise.resolve(recordNew(approvals, key, approval));
    },
    lookup: (intentHash) => Promise.resolve(read()[intentHash.toLowerCase()]),
    lookupByIntentId: (intentId) =>
      Promise.resolve(
        latestSwapToolApproval(
          Object.values(read()),
          (approval) =>
            approval.intentId.toLowerCase() === intentId.toLowerCase(),
        ),
      ),
    lookupByTradeId: (tradeId) =>
      Promise.resolve(
        latestSwapToolApproval(
          Object.values(read()),
          (approval) => approval.tradeId.toLowerCase() === tradeId.toLowerCase(),
        ),
      ),
    use: (intentHash, maxSignatures) => {
      const approvals = read();
      const key = intentHash.toLowerCase();
      const found = approvals[key];
      return !Object.hasOwn(approvals, key) || found.uses >= maxSignatures
        ? Promise.resolve(false)
        : useExisting(approvals, key, found);
    },
    consume: (intentHash) => {
      const approvals = read();
      const key = intentHash.toLowerCase();
      return Object.hasOwn(approvals, key)
        ? consumeExisting(approvals, key)
        : Promise.resolve(false);
    },
  };
};

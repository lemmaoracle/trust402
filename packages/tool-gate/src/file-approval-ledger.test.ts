import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SwapToolApproval } from "@trust402/protocol";
import { fileApprovalLedger } from "./file-approval-ledger.js";

let dir: string;
let path: string;

const approval = (overrides: Partial<SwapToolApproval> = {}): SwapToolApproval =>
  ({
    intentHash: `0x${"1".repeat(64)}`,
    intentId: `0x${"2".repeat(64)}`,
    tradeId: `0x${"3".repeat(64)}`,
    intent: {},
    proof: { proof: "0xproof", inputs: [] },
    nonce: "0xnonce",
    usdAmount: "800",
    tool: "uniswap.swap",
    recordedAt: 1_700_000_000,
    uses: 0,
    ...overrides,
  }) as SwapToolApproval;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "trust402-approvals-"));
  path = join(dir, "approvals.json");
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("fileApprovalLedger", () => {
  it("persists an approval across instances and looks it up by hash and intent id", async () => {
    const a = fileApprovalLedger(path);
    expect(await a.record(approval())).toBe(true);

    const b = fileApprovalLedger(path);
    const stored = await b.lookup(approval().intentHash);
    expect(stored?.nonce).toBe("0xnonce");
    expect(stored?.proof).toEqual({ proof: "0xproof", inputs: [] });
    expect(await b.lookupByIntentId(approval().intentId)).toEqual(stored);
    expect(JSON.parse(readFileSync(path, "utf8"))).toMatchObject({
      approvals: { [approval().intentHash]: { tool: "uniswap.swap" } },
    });
  });

  it("refuses a duplicate intent hash", async () => {
    const ledger = fileApprovalLedger(path);
    expect(await ledger.record(approval())).toBe(true);
    expect(await ledger.record(approval())).toBe(false);
  });

  it("consumes an approval and then reports it missing", async () => {
    const ledger = fileApprovalLedger(path);
    await ledger.record(approval());
    expect(await ledger.consume(approval().intentHash)).toBe(true);
    expect(await ledger.lookup(approval().intentHash)).toBeUndefined();
    expect(await ledger.consume(approval().intentHash)).toBe(false);
  });

  it("finds an approval by the unsalted intent id", async () => {
    const ledger = fileApprovalLedger(path);
    await ledger.record(approval());
    const found = await ledger.lookupByIntentId(approval().intentId);
    expect(found?.intentHash).toBe(approval().intentHash);
  });

  it("returns the newest approval for both intent id and trade id", async () => {
    const ledger = fileApprovalLedger(path);
    const newer = approval({
      intentHash: `0x${"4".repeat(64)}`,
      nonce: "0xnewer",
      recordedAt: 1_700_000_100,
    });
    await ledger.record(approval());
    await ledger.record(newer);

    expect((await ledger.lookupByIntentId(approval().intentId))?.nonce).toBe(
      "0xnewer",
    );
    expect((await ledger.lookupByTradeId(approval().tradeId))?.nonce).toBe(
      "0xnewer",
    );

    await ledger.consume(newer.intentHash);
    expect((await ledger.lookupByTradeId(approval().tradeId))?.nonce).toBe(
      "0xnonce",
    );
  });

  it("persists signature use counts and enforces the maximum", async () => {
    const ledger = fileApprovalLedger(path);
    await ledger.record(approval());
    expect(await ledger.use(approval().intentHash, 2)).toBe(true);
    expect(await ledger.use(approval().intentHash, 2)).toBe(true);
    expect(await ledger.use(approval().intentHash, 2)).toBe(false);

    const reloaded = fileApprovalLedger(path);
    expect((await reloaded.lookup(approval().intentHash))?.uses).toBe(2);
  });
});

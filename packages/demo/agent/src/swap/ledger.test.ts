import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cumulativeGuard } from "@trust402/protocol";
import { fileLedger, ledgerFrom, utcDay } from "./verify.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "trust402-ledger-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const scope = { agent: "0xabc", window: utcDay(1_700_000_000) };

describe("fileLedger", () => {
  it("persists the running total across instances", async () => {
    const path = join(dir, "ledger.json");
    const a = fileLedger(path);
    await a.record(scope, 800);
    const b = fileLedger(path);
    expect(await b.spent(scope)).toBe(800);
  });

  it("a new instance still refuses an attempt that breaks the budget", async () => {
    const path = join(dir, "ledger.json");
    const first = cumulativeGuard(fileLedger(path), {
      agent: "0xabc",
      dailyLimitCents: 900,
      now: () => 1_700_000_000,
    });
    expect(
      await first({ intentId: `0x${"0".repeat(64)}`, intentHash: `0x${"0".repeat(64)}`, usdAmount: 800, nowSec: 1_700_000_000 }),
    ).toBe(true);

    const second = cumulativeGuard(fileLedger(path), {
      agent: "0xabc",
      dailyLimitCents: 900,
      now: () => 1_700_000_000,
    });
    await expect(
      second({ intentId: `0x${"1".repeat(64)}`, intentHash: `0x${"1".repeat(64)}`, usdAmount: 200, nowSec: 1_700_000_000 }),
    ).rejects.toMatchObject({ code: "CUMULATIVE_LIMIT_EXCEEDED" });
  });
});

describe("ledgerFrom", () => {
  it("uses memory when no path is configured", async () => {
    const l = ledgerFrom(undefined);
    await l.record(scope, 100);
    expect(await l.spent(scope)).toBe(100);
  });
});

describe("utcDay", () => {
  it("keys by UTC date", () => {
    expect(utcDay(1_700_000_000)).toBe("day:2023-11-14");
  });
});

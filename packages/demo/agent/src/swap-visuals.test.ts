import { describe, it, expect, vi } from "vitest";
import {
  agentThinking,
  bar,
  budgetLine,
  compactUrl,
  refusalCard,
  shortAddr,
  usd,
} from "./swap-visuals.js";
import { PACING, ms, scaleFor } from "./pacing.js";
import { refusalMessage } from "./scenario.js";

describe("show visuals", () => {
  it("budget bar fills in proportion and never overflows", () => {
    expect(bar(0, 5000, 10, "━", "─")).toBe("──────────");
    expect(bar(5000, 5000, 10, "━", "─")).toBe("━━━━━━━━━━");
    expect(bar(99999, 5000, 10, "━", "─")).toBe("━━━━━━━━━━");
    expect(bar(2500, 5000, 10, "━", "─")).toBe("━━━━━─────");
  });

  it("budget line shows the spent and cap figures", () => {
    const line = budgetLine(810, 5000);
    expect(line).toContain("$8.10");
    expect(line).toContain("$50.00");
  });

  it("shortens addresses to 6…4 and leaves short strings alone", () => {
    expect(shortAddr("0x6C91105A1cAA44dB2Fba5cC3B731231a6ccD17ff")).toBe("0x6C91…17ff");
    expect(shortAddr("0x1234")).toBe("0x1234");
  });

  it("formats USD cents", () => {
    expect(usd(810)).toBe("$8.10");
    expect(usd(6200)).toBe("$62.00");
  });

  it("drops the URL scheme and fits a long tx link to the width", () => {
    const url =
      "https://sepolia.uniscan.xyz/tx/0xe5cbbce00dab5d784cc8a7b94b3780ef07b8e61d1b98924081bcfba74a89f2f1";
    expect(compactUrl(url, 200)).toBe(url.replace("https://", ""));
    const fitted = compactUrl(url, 40);
    expect(fitted.length).toBeLessThanOrEqual(40);
    expect(fitted.startsWith("sepolia.uniscan.xyz/tx/0x")).toBe(true);
    expect(fitted.endsWith("…")).toBe(true);
  });

  it("leaves a short URL alone after dropping the scheme", () => {
    expect(compactUrl("https://example.com/a", 40)).toBe("example.com/a");
  });

  it("refusal message maps the cap codes to the soft ask-back", () => {
    expect(refusalMessage("USD_LIMIT_EXCEEDED")).toContain("Raise the limit, or order just one?");
    expect(refusalMessage("CUMULATIVE_LIMIT_EXCEEDED")).toContain("Raise the limit");
  });

  it("blinks a cursor while the agent is thinking", async () => {
    vi.useFakeTimers();
    const writes: string[] = [];
    const write = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      writes.push(String(chunk));
      return true;
    });
    try {
      const thinking = agentThinking();
      await vi.advanceTimersByTimeAsync(2500);
      await thinking;
      const output = writes.join("");
      expect(output).toContain("▌");
      expect(output).toContain("\r\x1b[2K");
    } finally {
      write.mockRestore();
      vi.useRealTimers();
    }
  });

  it("shows that the circuit cannot produce a valid proof", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    try {
      refusalCard(6200, 5000, "USD_LIMIT_EXCEEDED");
      const output = log.mock.calls.flat().join("\n");
      expect(output).toContain("No witness satisfies the circuit");
      expect(output).toContain("proof cannot be formed");
      expect(output).toContain("Signatures: 0");
      expect(output).not.toContain("PROOF REJECTED");
    } finally {
      log.mockRestore();
    }
  });
});

describe("pacing", () => {
  it("dry mode is faster than film mode but keeps the same beats", () => {
    expect(scaleFor("dry")).toBeLessThan(scaleFor("film"));
    expect(ms(PACING.gateBeatMs, "dry")).toBeLessThan(PACING.gateBeatMs);
  });
});

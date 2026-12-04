import { describe, it, expect } from "vitest";
import { dryRunIntake } from "./dry-run.js";

describe("offline dry run (gate pipeline without network)", () => {
  it("signs the $8 detergent restock", async () => {
    const out = await dryRunIntake({ note: "detergent", quoteOutputUsdc: "8000000" });
    expect(out.stage).toBe("signed");
  });

  it("refuses the $62 multipack over the $50 ceiling", async () => {
    const out = await dryRunIntake({ note: "softener", quoteOutputUsdc: "62000000" });
    expect(out.stage).toBe("refused");
    expect(out.reason).toBe("USD_LIMIT_EXCEEDED");
  });
});

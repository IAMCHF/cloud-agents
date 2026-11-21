import { describe, expect, it } from "vitest";
import { diffTotals, summarizeDiff } from "./summary";

describe("summarizeDiff", () => {
  it("splits unified diff into files with line counts", () => {
    const diff = [
      "--- a/src/a.ts",
      "+++ b/src/a.ts",
      "@@ -1,2 +1,3 @@",
      "-old",
      "+new",
      "+added",
      "--- a/src/b.ts",
      "+++ b/src/b.ts",
      "@@ -1 +1 @@",
      "-x",
      "+y",
    ].join("\n");

    const files = summarizeDiff(diff);

    expect(files.map((file) => file.path)).toEqual(["src/a.ts", "src/b.ts"]);
    expect(files[0]).toMatchObject({ additions: 2, deletions: 1 });
    expect(files[1]).toMatchObject({ additions: 1, deletions: 1 });
    expect(diffTotals(files)).toEqual({ additions: 3, deletions: 2 });
  });

  it("returns no files for an empty diff", () => {
    expect(summarizeDiff("")).toEqual([]);
    expect(diffTotals([])).toEqual({ additions: 0, deletions: 0 });
  });
});

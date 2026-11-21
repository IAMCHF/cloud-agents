/** unified diff → 文件列表与行数统计（仅展示用，不解析完整语义）。 */

export interface DiffFileSummary {
  path: string;
  additions: number;
  deletions: number;
  diff: string;
}

export function summarizeDiff(diff: string): DiffFileSummary[] {
  if (diff.trim() === "") {
    return [];
  }
  const chunks = diff.includes("diff --git ")
    ? diff.split(/(?=^diff --git )/m)
    : diff.split(/(?=^--- )/m);
  return chunks
    .filter((chunk) => chunk.trim() !== "")
    .map((chunk) => {
      const lines = chunk.split("\n");
      const plus = lines.find((line) => line.startsWith("+++ "));
      const minus = lines.find((line) => line.startsWith("--- "));
      const rawPath = plus?.slice(4).trim() ?? minus?.slice(4).trim() ?? "变更";
      const path = rawPath.replace(/^[ab]\//, "");
      return {
        path,
        additions: lines.filter((line) => line.startsWith("+") && !line.startsWith("+++")).length,
        deletions: lines.filter((line) => line.startsWith("-") && !line.startsWith("---")).length,
        diff: `${chunk.trimEnd()}\n`,
      };
    });
}

export function diffTotals(files: DiffFileSummary[]): { additions: number; deletions: number } {
  return files.reduce(
    (total, file) => ({
      additions: total.additions + file.additions,
      deletions: total.deletions + file.deletions,
    }),
    { additions: 0, deletions: 0 },
  );
}

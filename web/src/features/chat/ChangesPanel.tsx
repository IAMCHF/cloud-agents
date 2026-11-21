/** Diff 检查器：文件列表 + 行数统计 + 单文件/全部 diff。 */

import { FileDiff, Files } from "lucide-react";
import { useMemo, useState } from "react";
import { DiffView } from "../diff/DiffView";
import { type DiffFileSummary, diffTotals, summarizeDiff } from "../diff/summary";

export function ChangesPanel({ diff }: { diff: string }) {
  const files = useMemo(() => summarizeDiff(diff), [diff]);
  const totals = useMemo(() => diffTotals(files), [files]);
  const [selected, setSelected] = useState<string | null>(null);
  const active = files.find((file) => file.path === selected) ?? null;

  if (files.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted">
        <Files size={22} aria-hidden="true" />
        <p>本轮暂无文件变更；执行写文件或补丁后在这里显示 diff。</p>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col text-xs">
      <div className="flex items-center gap-2 border-b border-border px-3 py-2">
        <FileDiff size={13} className="text-accent" aria-hidden="true" />
        <span className="font-medium text-foreground">{files.length} 个文件</span>
        <span className="text-success">+{totals.additions}</span>
        <span className="text-danger">−{totals.deletions}</span>
        {active !== null ? (
          <button
            type="button"
            className="ml-auto rounded px-2 py-0.5 text-[11px] text-muted hover:bg-surface-raised hover:text-foreground"
            onClick={() => {
              setSelected(null);
            }}
          >
            全部变更
          </button>
        ) : null}
      </div>
      <div className="max-h-[42%] min-h-0 overflow-y-auto border-b border-border py-1">
        {files.map((file) => (
          <FileRow
            key={file.path}
            file={file}
            active={file.path === active?.path}
            onClick={() => {
              setSelected(file.path);
            }}
          />
        ))}
      </div>
      <div className="min-h-0 flex-1">
        <DiffView diff={active?.diff ?? diff} />
      </div>
    </div>
  );
}

function FileRow({
  file,
  active,
  onClick,
}: {
  file: DiffFileSummary;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`flex w-full items-center gap-2 px-3 py-1.5 text-left font-mono text-[11px] ${
        active ? "bg-surface-raised text-foreground" : "text-muted hover:bg-surface-raised/60"
      }`}
      onClick={onClick}
    >
      <span className="truncate">{file.path}</span>
      <span className="ml-auto shrink-0 text-success">+{file.additions}</span>
      <span className="shrink-0 text-danger">−{file.deletions}</span>
    </button>
  );
}

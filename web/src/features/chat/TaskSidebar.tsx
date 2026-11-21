/** 左侧任务栏：新建任务、搜索与历史线程。 */

import { Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import type { ThreadSummary } from "../../state/session";

export function TaskSidebar({
  threads,
  activeThreadId,
  status,
  sessionShort,
  onSelect,
  onNewTask,
}: {
  threads: ThreadSummary[];
  activeThreadId: string | null;
  status: string;
  sessionShort: string | null;
  onSelect: (threadId: string) => void;
  onNewTask: () => void;
}) {
  const [query, setQuery] = useState("");
  const visible = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (keyword === "") {
      return threads;
    }
    return threads.filter((thread) => labelOf(thread).toLowerCase().includes(keyword));
  }, [query, threads]);

  return (
    <aside className="flex h-full w-64 shrink-0 flex-col border-r border-border bg-surface/30">
      <div className="space-y-2 p-3">
        <button
          type="button"
          aria-label="新建线程"
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-accent px-3 py-2 text-xs font-medium text-accent-foreground hover:opacity-90"
          onClick={onNewTask}
        >
          <Plus size={14} aria-hidden="true" />
          新建任务
        </button>
        <label className="flex items-center gap-2 rounded-lg border border-border bg-background px-2 py-1.5 text-xs text-muted focus-within:border-border-strong">
          <Search size={13} aria-hidden="true" />
          <input
            aria-label="搜索任务"
            className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted"
            placeholder="搜索任务"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
            }}
          />
        </label>
      </div>
      <div className="flex items-center justify-between px-3 pb-1 text-[10px] font-medium uppercase tracking-wide text-muted">
        <span>任务</span>
        <span>{threads.length}</span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {visible.length === 0 ? (
          <p className="px-2 py-3 text-xs text-muted">
            {query === "" ? "暂无历史任务" : "没有匹配的任务"}
          </p>
        ) : (
          visible.map((thread) => (
            <ThreadRow
              key={thread.id}
              thread={thread}
              active={thread.id === activeThreadId}
              status={status}
              onSelect={() => {
                onSelect(thread.id);
              }}
            />
          ))
        )}
      </div>
      <div className="border-t border-border px-3 py-2 text-[10px] text-muted">
        {sessionShort !== null ? (
          <span className="font-mono">会话 {sessionShort}</span>
        ) : (
          "未连接会话"
        )}
      </div>
    </aside>
  );
}

function ThreadRow({
  thread,
  active,
  status,
  onSelect,
}: {
  thread: ThreadSummary;
  active: boolean;
  status: string;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      className={`mb-1 block w-full rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${
        active
          ? "border-border-strong bg-surface-raised text-foreground"
          : "border-transparent text-muted hover:bg-surface-raised/60"
      }`}
      onClick={onSelect}
    >
      <span className="flex items-start gap-2">
        <span
          className={`mt-1 size-1.5 shrink-0 rounded-full ${
            active ? (status === "open" ? "bg-success" : "bg-warning") : "bg-muted/50"
          }`}
          aria-hidden="true"
        />
        <span className="line-clamp-2 min-w-0 flex-1">{labelOf(thread)}</span>
      </span>
      <span className="mt-1 block pl-3.5 text-[10px] text-muted">
        {formatSeconds(thread.updatedAt)}
      </span>
    </button>
  );
}

function labelOf(thread: ThreadSummary): string {
  return thread.name ?? (thread.preview !== "" ? thread.preview : thread.id);
}

function formatSeconds(value: number): string {
  if (!Number.isFinite(value) || value <= 0) {
    return "";
  }
  return new Date(value * 1000).toLocaleString();
}

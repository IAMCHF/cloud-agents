/** 任务头：品牌、线程、连接/执行状态与移动端入口。 */

import { Menu, Plus, Settings, Sparkles } from "lucide-react";

const STATUS_LABEL: Record<string, string> = {
  connecting: "连接中",
  open: "已连接",
  error: "连接失败",
  closed: "已断开",
};

export function TaskHeader({
  status,
  turnId,
  threadLabel,
  sessionShort,
  onOpenSidebar,
  onNewTask,
  onOpenSettings,
}: {
  status: string;
  turnId: string | null;
  threadLabel: string;
  sessionShort: string | null;
  onOpenSidebar: () => void;
  onNewTask: () => void;
  onOpenSettings: () => void;
}) {
  const running = turnId !== null;
  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border bg-surface/40 px-4">
      <button
        type="button"
        aria-label="打开任务列表"
        className="rounded p-1.5 text-muted hover:bg-surface-raised hover:text-foreground lg:hidden"
        onClick={onOpenSidebar}
      >
        <Menu size={16} aria-hidden="true" />
      </button>
      <div className="flex items-center gap-2">
        <span className="flex size-7 items-center justify-center rounded-lg bg-accent/15 text-accent">
          <Sparkles size={15} aria-hidden="true" />
        </span>
        <span className="text-sm font-semibold text-foreground">Cloud Agents</span>
      </div>
      <span className="hidden h-4 w-px bg-border sm:block" aria-hidden="true" />
      <div className="flex min-w-0 items-center gap-2">
        <span className="truncate text-sm text-foreground">{threadLabel}</span>
        {sessionShort !== null ? (
          <span className="hidden rounded border border-border px-1.5 py-0.5 font-mono text-[10px] text-muted xl:inline">
            {sessionShort}
          </span>
        ) : null}
      </div>
      <div className="ml-auto flex items-center gap-2">
        <StatusPill label={STATUS_LABEL[status] ?? status} tone={statusTone(status)} />
        <span
          className={`flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] ${
            running
              ? "border-accent/30 bg-accent/10 text-accent"
              : "border-border bg-surface-raised text-muted"
          }`}
        >
          {running ? (
            <span className="size-1.5 animate-pulse rounded-full bg-accent" aria-hidden="true" />
          ) : null}
          {running ? "执行中" : "空闲"}
        </span>
        <button
          type="button"
          aria-label="打开设置"
          title="设置"
          className="rounded p-1.5 text-muted hover:bg-surface-raised hover:text-foreground"
          onClick={onOpenSettings}
        >
          <Settings size={15} aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="新建任务"
          className="hidden items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs text-foreground hover:bg-surface-raised sm:flex lg:hidden"
          onClick={onNewTask}
        >
          <Plus size={13} aria-hidden="true" />
          新建任务
        </button>
      </div>
    </header>
  );
}

function StatusPill({ label, tone }: { label: string; tone: string }) {
  return (
    <span
      className={`flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] ${tone}`}
    >
      <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
      {label}
    </span>
  );
}

function statusTone(status: string): string {
  if (status === "open") {
    return "border-success/30 bg-success/10 text-success";
  }
  if (status === "error") {
    return "border-danger/30 bg-danger/10 text-danger";
  }
  return "border-warning/30 bg-warning/10 text-warning";
}

/** 任务输入区：目标输入、上下文提示与发送状态。 */

import { ArrowUp, Command, ShieldCheck } from "lucide-react";
import type { KeyboardEvent } from "react";

export function Composer({
  draft,
  status,
  turnId,
  onChange,
  onSend,
}: {
  draft: string;
  status: string;
  turnId: string | null;
  onChange: (value: string) => void;
  onSend: () => void;
}) {
  const disabled = status !== "open" || turnId !== null || draft.trim() === "";
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (!disabled) {
        onSend();
      }
    }
  };
  return (
    <footer className="shrink-0 border-t border-border bg-background/80 px-6 py-4 backdrop-blur">
      <div className="mx-auto w-full max-w-3xl">
        <div className="rounded-xl border border-border bg-surface px-3 py-2 transition-colors focus-within:border-border-strong">
          <textarea
            aria-label="任务描述"
            className="min-h-[56px] w-full resize-none bg-transparent text-sm text-foreground outline-none placeholder:text-muted"
            placeholder="描述一个编码任务，例如：修复登录接口的空指针，并补一个回归测试"
            value={draft}
            onChange={(event) => {
              onChange(event.target.value);
            }}
            onKeyDown={onKeyDown}
          />
          <div className="flex items-center gap-2 pt-1">
            <span className="rounded border border-border px-1.5 py-0.5 font-mono text-[10px] text-muted">
              codex
            </span>
            <span className="flex items-center gap-1 rounded border border-border px-1.5 py-0.5 text-[10px] text-muted">
              <ShieldCheck size={10} aria-hidden="true" />
              审批：on-request
            </span>
            <span className="ml-auto hidden items-center gap-1 text-[10px] text-muted sm:flex">
              <Command size={10} aria-hidden="true" />
              Enter 发送 · Shift+Enter 换行
            </span>
            <button
              className="flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-accent-foreground disabled:opacity-40"
              type="button"
              disabled={disabled}
              onClick={onSend}
            >
              <ArrowUp size={13} aria-hidden="true" />
              发送
            </button>
          </div>
        </div>
        <p className="mt-2 text-center text-[10px] text-muted">
          {status === "open"
            ? turnId === null
              ? "云端沙箱执行；命令与写文件会先请求审批"
              : "任务执行中，可切换到其他任务查看"
            : "正在连接云端会话…"}
        </p>
      </div>
    </footer>
  );
}

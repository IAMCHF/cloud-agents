/** 设置弹窗：左侧分类（通用 / 权限 / 模型供应商），参考 Codex 设置页。 */

import { Cpu, Settings, ShieldCheck, ShieldOff, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { ApprovalPolicy } from "../../state/session";
import { ProviderSettings } from "./ProviderSettings";

type SettingsSection = "general" | "permissions" | "providers";

const SECTIONS: Array<{ id: SettingsSection; label: string; icon: typeof Settings }> = [
  { id: "general", label: "通用", icon: Settings },
  { id: "permissions", label: "权限", icon: ShieldCheck },
  { id: "providers", label: "模型供应商", icon: Cpu },
];

export function SettingsDialog({
  open,
  approvalPolicy,
  sessionId,
  httpOrigin,
  onClose,
  onApprovalPolicyChange,
  onProvidersChanged,
}: {
  open: boolean;
  approvalPolicy: ApprovalPolicy;
  sessionId?: string | undefined;
  httpOrigin?: string | undefined;
  onClose: () => void;
  onApprovalPolicyChange: (policy: ApprovalPolicy) => void;
  onProvidersChanged?: (() => void) | undefined;
}) {
  const [section, setSection] = useState<SettingsSection>("general");
  const [confirmNever, setConfirmNever] = useState(false);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 px-4 py-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="设置"
        className="flex h-full max-h-[720px] w-full max-w-4xl overflow-hidden rounded-2xl border border-border bg-surface shadow-[0_24px_80px_rgba(0,0,0,0.55)]"
      >
        <aside className="flex w-48 shrink-0 flex-col border-r border-border bg-background/40 p-2">
          <p className="px-2 py-2 text-[10px] font-medium uppercase tracking-wide text-muted">
            设置
          </p>
          <nav className="space-y-0.5">
            {SECTIONS.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs ${
                    section === item.id
                      ? "bg-surface-raised text-foreground"
                      : "text-muted hover:bg-surface-raised/60 hover:text-foreground"
                  }`}
                  onClick={() => {
                    setSection(item.id);
                  }}
                >
                  <Icon size={13} aria-hidden="true" />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-12 shrink-0 items-center justify-between border-b border-border px-4">
            <h2 className="text-sm font-semibold text-foreground">
              {SECTIONS.find((item) => item.id === section)?.label}
            </h2>
            <button
              type="button"
              aria-label="关闭设置"
              className="rounded-lg p-1.5 text-muted hover:bg-surface-raised hover:text-foreground"
              onClick={onClose}
            >
              <X size={15} aria-hidden="true" />
            </button>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            {section === "general" ? (
              <GeneralSection sessionId={sessionId} />
            ) : section === "permissions" ? (
              <PermissionsSection
                approvalPolicy={approvalPolicy}
                confirmNever={confirmNever}
                onConfirmNever={setConfirmNever}
                onChange={onApprovalPolicyChange}
              />
            ) : (
              <ProviderSettings httpOrigin={httpOrigin} onChanged={onProvidersChanged} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function GeneralSection({ sessionId }: { sessionId?: string | undefined }) {
  return (
    <div className="space-y-4 text-xs">
      <section className="rounded-xl border border-border bg-background/40 p-3">
        <h3 className="text-sm font-semibold text-foreground">Cloud Agents 工作台</h3>
        <p className="mt-1 leading-relaxed text-muted">
          云端沙箱执行 Codex 任务；关闭页面后任务仍保留，重新打开会话即可恢复线程。
        </p>
      </section>
      <section className="rounded-xl border border-border bg-background/40 p-3">
        <h3 className="mb-2 text-sm font-semibold text-foreground">当前会话</h3>
        <dl className="space-y-1.5 text-muted">
          <div className="flex justify-between gap-4">
            <dt>会话 ID</dt>
            <dd className="truncate font-mono text-foreground">{sessionId ?? "未连接"}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt>执行环境</dt>
            <dd className="text-foreground">云端沙箱（容器隔离）</dd>
          </div>
        </dl>
      </section>
    </div>
  );
}

function PermissionsSection({
  approvalPolicy,
  confirmNever,
  onConfirmNever,
  onChange,
}: {
  approvalPolicy: ApprovalPolicy;
  confirmNever: boolean;
  onConfirmNever: (value: boolean) => void;
  onChange: (policy: ApprovalPolicy) => void;
}) {
  return (
    <div className="space-y-3">
      <p className="text-[11px] leading-relaxed text-muted">
        审批策略随线程与每轮任务下发给 Codex；不会改变部署配置的沙箱权限。
      </p>
      <button
        type="button"
        aria-pressed={approvalPolicy === "on-request"}
        className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left ${
          approvalPolicy === "on-request"
            ? "border-accent/50 bg-accent/5"
            : "border-border bg-background/40 hover:border-border-strong"
        }`}
        onClick={() => {
          onConfirmNever(false);
          onChange("on-request");
        }}
      >
        <ShieldCheck size={17} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
        <span>
          <span className="block text-sm font-medium text-foreground">请求批准</span>
          <span className="mt-0.5 block text-[11px] text-muted">
            执行命令或写文件前先弹出审批卡片，由你逐次确认。
          </span>
        </span>
      </button>
      <button
        type="button"
        aria-pressed={approvalPolicy === "never"}
        className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left ${
          approvalPolicy === "never"
            ? "border-warning/50 bg-warning/5"
            : "border-border bg-background/40 hover:border-border-strong"
        }`}
        onClick={() => {
          if (approvalPolicy === "never") {
            return;
          }
          onConfirmNever(true);
        }}
      >
        <ShieldOff size={17} className="mt-0.5 shrink-0 text-warning" aria-hidden="true" />
        <span>
          <span className="block text-sm font-medium text-foreground">完全访问权限</span>
          <span className="mt-0.5 block text-[11px] text-muted">
            命令与文件改动直接执行，不再请求审批。仅在你信任任务时使用。
          </span>
        </span>
      </button>
      {confirmNever ? (
        <div className="rounded-xl border border-warning/40 bg-warning/5 p-3">
          <p className="text-xs text-warning">确认启用完全访问权限？该选择会立即生效。</p>
          <div className="mt-2 flex justify-end gap-2">
            <button
              type="button"
              className="rounded-lg border border-border px-2.5 py-1 text-xs text-foreground hover:bg-surface-raised"
              onClick={() => {
                onConfirmNever(false);
              }}
            >
              取消
            </button>
            <button
              type="button"
              className="rounded-lg bg-warning px-2.5 py-1 text-xs font-medium text-black hover:opacity-90"
              onClick={() => {
                onConfirmNever(false);
                onChange("never");
              }}
            >
              启用完全访问
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

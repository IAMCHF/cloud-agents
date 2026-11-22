/** 任务时间线：用户目标、计划账本、工具调用、审批与结果卡。 */

import {
  Brain,
  CheckCircle2,
  ChevronRight,
  Circle,
  FileText,
  Loader2,
  MessageSquare,
  Paperclip,
  Terminal,
  Wrench,
} from "lucide-react";
import type { ApprovalDecision, ApprovalRequest, ChatItem, PlanStep } from "../../state/session";
import { diffTotals, summarizeDiff } from "../diff/summary";
import { ApprovalActions, ApprovalCard } from "./ApprovalCard";
import { MarkdownText } from "./MarkdownText";

const SUGGESTIONS = [
  "修复登录接口的空指针，并补一个回归测试",
  "解释这个仓库的目录结构，指出潜在风险",
  "新增一个健康检查接口，并跑通现有测试",
];

export function Timeline({
  items,
  plan,
  approvals,
  turnId,
  diff,
  error,
  onDecide,
  onOpenChanges,
  onSuggestion,
}: {
  items: ChatItem[];
  plan: PlanStep[];
  approvals: ApprovalRequest[];
  turnId: string | null;
  diff: string;
  error: string | null;
  onDecide: (request: ApprovalRequest, decision: ApprovalDecision) => void;
  onOpenChanges: () => void;
  onSuggestion: (text: string) => void;
}) {
  const files = summarizeDiff(diff);
  const totals = diffTotals(files);
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-6 py-8">
      <div className="mx-auto w-full max-w-3xl space-y-5">
        {items.length === 0 && approvals.length === 0 ? (
          <EmptyState onSuggestion={onSuggestion} />
        ) : null}
        {plan.length > 0 ? <PlanLedger plan={plan} /> : null}
        {items.map((item) => (
          <ItemRow key={item.id} item={item} />
        ))}
        {approvals.map((request) => (
          <ApprovalRow
            key={String(request.id)}
            request={request}
            onDecide={(decision) => {
              onDecide(request, decision);
            }}
          />
        ))}
        {turnId !== null ? (
          <div className="flex items-center gap-2 text-xs text-muted">
            <Loader2 size={13} className="animate-spin" aria-hidden="true" />
            正在处理…
          </div>
        ) : null}
        {error !== null ? (
          <p
            className="rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger"
            role="alert"
          >
            {error}
          </p>
        ) : null}
        {turnId === null && files.length > 0 ? (
          <ResultCard
            files={files.length}
            additions={totals.additions}
            deletions={totals.deletions}
            onOpenChanges={onOpenChanges}
          />
        ) : null}
      </div>
    </div>
  );
}

function EmptyState({ onSuggestion }: { onSuggestion: (text: string) => void }) {
  return (
    <div className="mx-auto mt-14 max-w-xl text-center">
      <div className="mx-auto mb-5 flex size-12 items-center justify-center rounded-2xl border border-border bg-surface-raised shadow-[0_10px_30px_rgba(0,0,0,0.35)]">
        <MessageSquare size={21} className="text-accent" aria-hidden="true" />
      </div>
      <h2 className="text-xl font-semibold tracking-tight text-foreground">你想让我们构建什么？</h2>
      <p className="mt-2 text-sm text-muted">
        描述一个编码任务，云端沙箱会执行它；命令与文件改动按你选择的审批策略处理。
      </p>
      <div className="mt-6 space-y-2 text-left">
        {SUGGESTIONS.map((text) => (
          <button
            key={text}
            type="button"
            className="flex w-full items-center gap-2 rounded-xl border border-border bg-surface/50 px-3 py-2.5 text-xs text-muted transition-colors hover:border-border-strong hover:bg-surface-raised hover:text-foreground"
            onClick={() => {
              onSuggestion(text);
            }}
          >
            <ChevronRight size={13} className="shrink-0 text-accent" aria-hidden="true" />
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

function PlanLedger({ plan }: { plan: PlanStep[] }) {
  const completed = plan.filter((step) => step.status === "completed").length;
  return (
    <section className="rounded-xl border border-border bg-surface/60 p-3">
      <div className="mb-2 flex items-center justify-between text-xs">
        <span className="font-semibold text-foreground">本轮计划</span>
        <span className="text-muted">
          {completed}/{plan.length}
        </span>
      </div>
      <div className="mb-3 h-1 overflow-hidden rounded-full bg-surface-raised">
        <div
          className="h-full rounded-full bg-accent transition-all"
          style={{ width: `${plan.length === 0 ? 0 : (completed / plan.length) * 100}%` }}
        />
      </div>
      <ol className="space-y-1.5">
        {plan.map((step) => (
          <li key={`${step.status}-${step.step}`} className="flex items-start gap-2 text-xs">
            <PlanMarker status={step.status} />
            <span
              className={
                step.status === "completed" ? "text-muted line-through" : "text-foreground"
              }
            >
              {step.step}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function PlanMarker({ status }: { status: PlanStep["status"] }) {
  if (status === "completed") {
    return <CheckCircle2 size={13} className="mt-0.5 shrink-0 text-success" aria-hidden="true" />;
  }
  if (status === "inProgress") {
    return (
      <Loader2 size={13} className="mt-0.5 shrink-0 animate-spin text-accent" aria-hidden="true" />
    );
  }
  return <Circle size={13} className="mt-0.5 shrink-0 text-muted" aria-hidden="true" />;
}

function ItemRow({ item }: { item: ChatItem }) {
  if (item.type === "userMessage") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-xl rounded-br-sm border border-border bg-surface-raised px-3.5 py-2.5">
          <p className="mb-1 text-[10px] font-medium uppercase tracking-wide text-muted">你</p>
          <p className="whitespace-pre-wrap text-sm text-foreground">{item.text}</p>
          {item.attachments !== undefined && item.attachments.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1">
              {item.attachments.map((name) => (
                <span
                  key={name}
                  className="flex items-center gap-1 rounded border border-border bg-background/60 px-1.5 py-0.5 text-[10px] text-muted"
                >
                  <Paperclip size={10} aria-hidden="true" />
                  {name}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    );
  }
  if (item.type === "commandExecution") {
    return <CommandCard item={item} />;
  }
  if (item.type === "fileChange") {
    return <FileChangeCard item={item} />;
  }
  if (item.type === "reasoning") {
    const text = detailText(item.details, ["text", "content"]) ?? item.text;
    if (text === "") {
      return null;
    }
    return (
      <details className="rounded-lg border border-border/70 bg-surface/40 px-3 py-2 text-xs text-muted">
        <summary className="flex cursor-pointer items-center gap-2">
          <Brain size={13} aria-hidden="true" />
          推理过程
        </summary>
        <p className="mt-2 whitespace-pre-wrap leading-relaxed">{text}</p>
      </details>
    );
  }
  if (item.type === "mcpToolCall" || item.type === "webSearch") {
    return <GenericToolCard item={item} />;
  }
  if (item.text === "") {
    return null;
  }
  return (
    <article className="rounded-xl border border-border bg-surface px-4 py-3 text-sm">
      <div className="mb-2 flex items-center gap-2 text-[10px] font-medium uppercase tracking-wide text-muted">
        <span className="size-1.5 rounded-full bg-accent" aria-hidden="true" />
        Cloud Agents
      </div>
      <MarkdownText text={item.text} />
    </article>
  );
}

function CommandCard({ item }: { item: ChatItem }) {
  const command = detailText(item.details, ["command", "commandLine"]) ?? item.text;
  const output = detailText(item.details, ["aggregatedOutput", "output", "stdout"]);
  const cwd = detailText(item.details, ["cwd"]);
  const status = detailText(item.details, ["status"]);
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface/60">
      <div className="flex items-center gap-2 border-b border-border px-3 py-2 text-xs">
        <Terminal size={13} className="text-accent" aria-hidden="true" />
        <span className="font-medium text-foreground">执行命令</span>
        {status !== null ? <StatusPill status={status} /> : null}
        {cwd !== null ? (
          <span className="ml-auto truncate font-mono text-[10px] text-muted">{cwd}</span>
        ) : null}
      </div>
      {command !== "" ? (
        <pre className="overflow-x-auto bg-[#0b0f14] px-3 py-2 font-mono text-[12px] text-foreground">
          <code>$ {command}</code>
        </pre>
      ) : null}
      {output !== null && output !== "" ? (
        <details className="border-t border-border/70">
          <summary className="cursor-pointer px-3 py-1.5 text-[11px] text-muted hover:text-foreground">
            查看输出
          </summary>
          <pre className="max-h-64 overflow-auto bg-[#0b0f14] px-3 py-2 font-mono text-[11px] text-muted">
            <code>{output}</code>
          </pre>
        </details>
      ) : null}
    </section>
  );
}

function FileChangeCard({ item }: { item: ChatItem }) {
  const paths = changedPaths(item.details);
  return (
    <section className="rounded-xl border border-border bg-surface/60 px-3 py-2.5 text-xs">
      <div className="mb-1.5 flex items-center gap-2">
        <FileText size={13} className="text-accent" aria-hidden="true" />
        <span className="font-medium text-foreground">修改文件</span>
      </div>
      {paths.length === 0 ? (
        <p className="text-muted">{item.text || "文件变更已应用"}</p>
      ) : (
        <ul className="space-y-1 font-mono text-[11px] text-muted">
          {paths.map((path) => (
            <li key={path}>{path}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

function GenericToolCard({ item }: { item: ChatItem }) {
  return (
    <section className="rounded-xl border border-border bg-surface/60 px-3 py-2.5 text-xs">
      <div className="mb-1 flex items-center gap-2">
        <Wrench size={13} className="text-accent" aria-hidden="true" />
        <span className="font-medium text-foreground">
          {item.type === "webSearch" ? "网页搜索" : "工具调用"}
        </span>
      </div>
      <p className="whitespace-pre-wrap text-muted">{item.text || "已调用工具"}</p>
    </section>
  );
}

function StatusPill({ status }: { status: string }) {
  const normalized = status.toLowerCase();
  const tone =
    normalized.includes("fail") || normalized.includes("error")
      ? "border-danger/30 bg-danger/10 text-danger"
      : normalized.includes("run") || normalized.includes("progress")
        ? "border-accent/30 bg-accent/10 text-accent"
        : "border-border bg-surface-raised text-muted";
  return <span className={`rounded-full border px-1.5 py-0.5 text-[10px] ${tone}`}>{status}</span>;
}

function ResultCard({
  files,
  additions,
  deletions,
  onOpenChanges,
}: {
  files: number;
  additions: number;
  deletions: number;
  onOpenChanges: () => void;
}) {
  return (
    <section className="flex items-center gap-3 rounded-xl border border-success/30 bg-success/5 px-4 py-3">
      <CheckCircle2 size={18} className="shrink-0 text-success" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-foreground">任务完成</p>
        <p className="text-xs text-muted">
          {files} 个文件 · <span className="text-success">+{additions}</span>{" "}
          <span className="text-danger">−{deletions}</span>
        </p>
      </div>
      <button
        type="button"
        className="rounded-lg border border-border px-2.5 py-1.5 text-xs text-foreground hover:bg-surface-raised"
        onClick={onOpenChanges}
      >
        查看变更
      </button>
    </section>
  );
}

function ApprovalRow({
  request,
  onDecide,
}: {
  request: ApprovalRequest;
  onDecide: (decision: ApprovalDecision) => void;
}) {
  const { icon, label, question } = describeApproval(request);
  return (
    <div className="rounded-xl border border-warning/40 bg-warning/5 p-1">
      <div className="flex items-center gap-2 px-3 pt-2 text-[10px] font-medium uppercase tracking-wide text-warning">
        <span className="size-1.5 rounded-full bg-warning" aria-hidden="true" />
        等待你的确认
      </div>
      <ApprovalCard icon={icon} label={label} question={question}>
        <ApprovalActions
          onAccept={() => {
            onDecide("accept");
          }}
          onAcceptForSession={() => {
            onDecide("acceptForSession");
          }}
          onDecline={() => {
            onDecide("decline");
          }}
        />
      </ApprovalCard>
    </div>
  );
}

function detailText(details: Record<string, unknown> | undefined, keys: string[]): string | null {
  if (details === undefined) {
    return null;
  }
  for (const key of keys) {
    const value = details[key];
    if (typeof value === "string" && value !== "") {
      return value;
    }
    if (Array.isArray(value) && value.every((item) => typeof item === "string")) {
      return value.join(" ");
    }
  }
  return null;
}

function changedPaths(details: Record<string, unknown> | undefined): string[] {
  const changes = details?.changes;
  if (!Array.isArray(changes)) {
    return [];
  }
  return changes
    .map((change) => {
      if (typeof change !== "object" || change === null) {
        return null;
      }
      const record = change as Record<string, unknown>;
      const path = record.path ?? record.file ?? record.filename;
      return typeof path === "string" ? path : null;
    })
    .filter((path): path is string => path !== null);
}

function describeApproval(request: ApprovalRequest): {
  icon: typeof Terminal;
  label: string;
  question: string;
} {
  const { method, params } = request;
  if (method === "item/commandExecution/requestApproval") {
    const command = typeof params.command === "string" ? params.command : "（未提供命令）";
    return { icon: Terminal, label: "命令执行审批", question: command };
  }
  if (method === "item/fileChange/requestApproval") {
    const root = typeof params.grantRoot === "string" ? params.grantRoot : "工作区";
    return { icon: FileText, label: "文件写入审批", question: `允许在 ${root} 下写入文件？` };
  }
  const reason = typeof params.reason === "string" ? params.reason : method;
  return { icon: MessageSquare, label: "需要确认", question: reason };
}

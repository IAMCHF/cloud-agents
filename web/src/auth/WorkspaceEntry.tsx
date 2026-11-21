/** 未带会话链接时的入口：token 模式提示手工链接，OIDC 模式登录、建会话与恢复历史会话。 */

import { Clock, LogOut, Play, Plus, RefreshCw, Server, Sparkles } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  ApiError,
  type CloudSession,
  createCloudSession,
  listCloudSessions,
  resumeCloudSession,
} from "../api/sessions";
import { recallSessionToken, rememberSessionToken } from "../state/tokenStore";
import { type AuthConfig, beginLogin, clearAccessToken, getAccessToken } from "./oidc";

export function SetupHint() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-6 py-10 text-sm">
      <div className="w-full max-w-lg rounded-2xl border border-border bg-surface p-6">
        <div className="flex items-center gap-2">
          <span className="flex size-8 items-center justify-center rounded-lg bg-accent/15 text-accent">
            <Sparkles size={16} aria-hidden="true" />
          </span>
          <h1 className="text-base font-semibold text-foreground">Cloud Agents</h1>
        </div>
        <p className="mt-4 text-muted">
          尚未指定会话。通过会话创建接口拿到链接后打开即可；也可以在 OIDC 模式下登录后管理会话。
        </p>
        <div className="mt-4 rounded-lg border border-border bg-background p-3">
          <p className="mb-1 text-[10px] font-medium uppercase tracking-wide text-muted">
            会话链接格式
          </p>
          <code className="block overflow-x-auto font-mono text-xs text-foreground">
            /?session=&lt;id&gt;&amp;token=&lt;token&gt;
          </code>
        </div>
        <div className="mt-5 space-y-2 text-xs text-muted">
          <p>1. 控制面创建会话，拿到 session_id / token。</p>
          <p>2. 用上面的格式打开页面，或直接访问返回的 ws_url 对应的 Web 工作区。</p>
          <p>3. 在输入框描述任务，审批卡片会出现在对话流中。</p>
        </div>
      </div>
    </main>
  );
}

export function WorkspaceEntry({ config }: { config: AuthConfig }) {
  if (config.mode === "token") {
    return <SetupHint />;
  }
  return <OidcEntry config={config} />;
}

const STATUS_LABEL: Record<string, string> = {
  creating: "创建中",
  running: "运行中",
  idle: "已休眠",
  sleeping: "休眠中",
  ended: "已结束",
};

function OidcEntry({ config }: { config: AuthConfig }) {
  const [accessToken, setAccessToken] = useState<string | null>(() => getAccessToken());
  const [sessions, setSessions] = useState<CloudSession[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleError = useCallback((cause: unknown): void => {
    if (cause instanceof ApiError && cause.status === 401) {
      clearAccessToken();
      setAccessToken(null);
      setError("登录已失效，请重新登录");
      return;
    }
    setError(toMessage(cause));
  }, []);

  const refresh = useCallback(async (): Promise<void> => {
    if (accessToken === null) {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setSessions(await listCloudSessions(accessToken));
    } catch (cause) {
      handleError(cause);
    } finally {
      setLoading(false);
    }
  }, [accessToken, handleError]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function signIn(): Promise<void> {
    setBusy("login");
    setError(null);
    try {
      await beginLogin(config);
    } catch (cause) {
      handleError(cause);
      setBusy(null);
    }
  }

  async function createSession(): Promise<void> {
    if (accessToken === null) {
      return;
    }
    setBusy("create");
    setError(null);
    try {
      const link = await createCloudSession(accessToken);
      rememberSessionToken(link.session_id, link.session_token);
      navigate(link.session_id, link.session_token);
    } catch (cause) {
      handleError(cause);
      setBusy(null);
    }
  }

  async function openSession(session: CloudSession): Promise<void> {
    if (accessToken === null) {
      return;
    }
    if (session.status === "running") {
      const token = recallSessionToken(session.session_id);
      if (token === null) {
        setError("该会话正在运行；请使用创建时的原会话链接打开。");
        return;
      }
      navigate(session.session_id, token);
      return;
    }
    if (session.status === "idle") {
      setBusy(session.session_id);
      setError(null);
      try {
        const link = await resumeCloudSession(accessToken, session.session_id);
        rememberSessionToken(link.session_id, link.session_token);
        navigate(link.session_id, link.session_token);
      } catch (cause) {
        handleError(cause);
        setBusy(null);
      }
      return;
    }
    setError("会话已结束，无法打开。");
  }

  const runningCount = sessions.filter((session) => session.status === "running").length;
  const idleCount = sessions.filter((session) => session.status === "idle").length;

  return (
    <div className="min-h-dvh bg-background text-sm">
      <header className="flex h-14 items-center border-b border-border bg-surface/40 px-6">
        <div className="flex items-center gap-2">
          <span className="flex size-7 items-center justify-center rounded-lg bg-accent/15 text-accent">
            <Sparkles size={15} aria-hidden="true" />
          </span>
          <span className="font-semibold text-foreground">Cloud Agents</span>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <span className="hidden items-center gap-1.5 rounded-full border border-border px-2 py-1 text-[11px] text-muted sm:flex">
            <Server size={11} aria-hidden="true" />
            企业账号
          </span>
          {accessToken !== null ? (
            <>
              <button
                type="button"
                className="flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs text-foreground hover:bg-surface-raised disabled:opacity-50"
                disabled={loading}
                onClick={() => void refresh()}
              >
                <RefreshCw size={12} aria-hidden="true" />
                刷新
              </button>
              <button
                type="button"
                aria-label="退出登录"
                className="rounded-lg border border-border p-1.5 text-muted hover:bg-surface-raised hover:text-foreground"
                onClick={() => {
                  clearAccessToken();
                  setAccessToken(null);
                }}
              >
                <LogOut size={13} aria-hidden="true" />
              </button>
            </>
          ) : null}
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-6 py-8">
        {accessToken === null ? (
          <section className="mx-auto mt-16 max-w-md rounded-2xl border border-border bg-surface p-6 text-center">
            <div className="mx-auto mb-4 flex size-11 items-center justify-center rounded-xl bg-accent/15 text-accent">
              <Sparkles size={20} aria-hidden="true" />
            </div>
            <h1 className="text-lg font-semibold text-foreground">登录 Cloud Agents</h1>
            <p className="mt-1 text-muted">使用企业账号登录后即可创建或恢复云端会话。</p>
            <button
              type="button"
              className="mt-5 w-full rounded-lg bg-accent px-3 py-2 text-sm font-medium text-accent-foreground disabled:opacity-50"
              disabled={busy !== null}
              onClick={() => void signIn()}
            >
              企业账号登录
            </button>
          </section>
        ) : (
          <>
            <div className="flex items-end justify-between gap-4">
              <div>
                <p className="text-[10px] font-medium uppercase tracking-wide text-muted">
                  Workspace
                </p>
                <h1 className="mt-1 text-xl font-semibold text-foreground">云端任务</h1>
                <p className="mt-1 text-muted">仅显示当前账号的会话；休眠会话可一键恢复。</p>
              </div>
              <button
                type="button"
                className="flex shrink-0 items-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-xs font-medium text-accent-foreground disabled:opacity-50"
                disabled={busy !== null}
                onClick={() => void createSession()}
              >
                <Plus size={14} aria-hidden="true" />
                {busy === "create" ? "创建中…" : "新建会话"}
              </button>
            </div>

            <div className="mt-5 flex flex-wrap gap-2 text-xs">
              <StatChip icon={Server} label="会话总数" value={sessions.length} />
              <StatChip icon={Play} label="运行中" value={runningCount} tone="text-success" />
              <StatChip icon={Clock} label="已休眠" value={idleCount} tone="text-warning" />
            </div>

            {loading ? (
              <p className="mt-6 text-muted">正在加载会话…</p>
            ) : sessions.length === 0 ? (
              <section className="mt-6 rounded-xl border border-dashed border-border bg-surface/40 px-6 py-10 text-center">
                <p className="text-muted">暂无会话，点击「新建会话」开始。</p>
              </section>
            ) : (
              <ul className="mt-6 space-y-2">
                {sessions.map((session) => {
                  const canOpen =
                    session.status === "idle" ||
                    (session.status === "running" &&
                      recallSessionToken(session.session_id) !== null);
                  return (
                    <li
                      key={session.session_id}
                      className="flex items-center gap-3 rounded-xl border border-border bg-surface px-4 py-3 transition-colors hover:border-border-strong"
                    >
                      <span
                        className={`size-2 shrink-0 rounded-full ${statusDot(session.status)}`}
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-mono text-xs text-foreground">
                          {session.session_id}
                        </p>
                        <p className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted">
                          <SessionStatusBadge status={session.status} />
                          <span>{formatTime(session.created_at)}</span>
                          {session.archived_at !== null ? (
                            <span className="rounded border border-border px-1.5 py-0.5">
                              已归档
                            </span>
                          ) : null}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="shrink-0 rounded-lg border border-border px-3 py-1.5 text-xs text-foreground hover:bg-surface-raised disabled:opacity-40"
                        disabled={!canOpen || busy !== null}
                        onClick={() => void openSession(session)}
                      >
                        {busy === session.session_id
                          ? "恢复中…"
                          : session.status === "idle"
                            ? "恢复并打开"
                            : "打开"}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}

        {error !== null ? (
          <p
            role="alert"
            className="mt-4 rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger"
          >
            {error}
          </p>
        ) : null}
      </main>
    </div>
  );
}

function StatChip({
  icon: Icon,
  label,
  value,
  tone = "text-foreground",
}: {
  icon: typeof Server;
  label: string;
  value: number;
  tone?: string;
}) {
  return (
    <span className="flex items-center gap-2 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-muted">
      <Icon size={12} aria-hidden="true" />
      {label}
      <span className={`font-semibold ${tone}`}>{value}</span>
    </span>
  );
}

function SessionStatusBadge({ status }: { status: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={`size-1.5 rounded-full ${statusDot(status)}`} aria-hidden="true" />
      {STATUS_LABEL[status] ?? status}
    </span>
  );
}

function statusDot(status: string): string {
  if (status === "running") {
    return "bg-success";
  }
  if (status === "idle") {
    return "bg-warning";
  }
  if (status === "error") {
    return "bg-danger";
  }
  return "bg-muted";
}

function navigate(sessionId: string, token: string): void {
  const query = new URLSearchParams({ session: sessionId, token });
  window.location.assign(`/?${query.toString()}`);
}

function formatTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

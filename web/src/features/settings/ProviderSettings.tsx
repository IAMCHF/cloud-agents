/** 设置页 · 模型供应商：管理员 CRUD；密钥留空表示保持原值。 */

import { KeyRound, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  type AdminProvider,
  createProvider,
  deleteProvider,
  listProviders,
  updateProvider,
} from "../../api/providers";
import { ApiError } from "../../api/sessions";
import { getAccessToken } from "../../auth/oidc";

interface ProviderDraft {
  providerId: string | null;
  name: string;
  base_url: string;
  models: string;
  enabled: boolean;
  api_key: string;
  has_api_key: boolean;
}

function emptyDraft(): ProviderDraft {
  return {
    providerId: null,
    name: "",
    base_url: "",
    models: "",
    enabled: true,
    api_key: "",
    has_api_key: false,
  };
}

const ADMIN_TOKEN_KEY = "cloud-agents.admin.token";

function adminToken(): string | null {
  const oidc = getAccessToken();
  if (oidc !== null) {
    return oidc;
  }
  const stored = window.sessionStorage.getItem(ADMIN_TOKEN_KEY);
  return stored === null || stored === "" ? null : stored;
}

export function ProviderSettings({
  httpOrigin,
  onChanged,
}: {
  httpOrigin?: string | undefined;
  onChanged?: (() => void) | undefined;
}) {
  const [providers, setProviders] = useState<AdminProvider[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [draft, setDraft] = useState<ProviderDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [tokenInput, setTokenInput] = useState("");

  const load = useCallback(async () => {
    const token = adminToken();
    if (token === null) {
      setProviders([]);
      setError(null);
      return;
    }
    try {
      setProviders(await listProviders(token, httpOrigin));
      setError(null);
    } catch (cause) {
      setProviders([]);
      if (cause instanceof ApiError && cause.status === 401 && getAccessToken() === null) {
        window.sessionStorage.removeItem(ADMIN_TOKEN_KEY);
      }
      setError(errorText(cause));
    }
  }, [httpOrigin]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    if (draft === null) {
      return;
    }
    const token = adminToken();
    if (token === null) {
      setError("请先完成管理员登录");
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    const input = {
      name: draft.name.trim(),
      base_url: draft.base_url.trim(),
      models: parseModels(draft.models),
      enabled: draft.enabled,
      ...(draft.api_key.trim() === "" ? {} : { api_key: draft.api_key.trim() }),
    };
    try {
      if (draft.providerId === null) {
        await createProvider(token, input, httpOrigin);
      } else {
        await updateProvider(token, draft.providerId, input, httpOrigin);
      }
      setDraft(null);
      setNotice("供应商已保存");
      await load();
      onChanged?.();
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (providerId: string) => {
    const token = adminToken();
    if (token === null) {
      setError("请先完成管理员登录");
      return;
    }
    try {
      await deleteProvider(token, providerId, httpOrigin);
      setConfirmDelete(null);
      setNotice("供应商已删除");
      await load();
      onChanged?.();
    } catch (cause) {
      setError(errorText(cause));
    }
  };

  return (
    <section className="space-y-3">
      <header className="flex items-center justify-between gap-3">
        <p className="text-[11px] leading-relaxed text-muted">
          供应商密钥只加密存放在控制面，浏览器与沙箱不可见；模型 ID 供输入区选择。
        </p>
        <div className="flex shrink-0 gap-1.5">
          <button
            type="button"
            aria-label="刷新供应商"
            className="rounded-lg border border-border p-1.5 text-muted hover:bg-surface-raised hover:text-foreground"
            onClick={() => {
              void load();
            }}
          >
            <RefreshCw size={13} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="flex items-center gap-1.5 rounded-lg bg-accent px-2.5 py-1.5 text-xs font-medium text-accent-foreground"
            onClick={() => {
              setDraft(emptyDraft());
              setNotice(null);
              setError(null);
            }}
          >
            <Plus size={13} aria-hidden="true" />
            新建供应商
          </button>
        </div>
      </header>

      {error !== null ? (
        <p
          role="alert"
          className="rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-xs text-danger"
        >
          {error}
        </p>
      ) : null}
      {notice !== null ? (
        <p className="rounded-lg border border-success/30 bg-success/5 px-3 py-2 text-xs text-success">
          {notice}
        </p>
      ) : null}

      {adminToken() === null ? (
        <form
          aria-label="管理员登录"
          className="space-y-2 rounded-xl border border-border bg-background/50 p-3"
          onSubmit={(event) => {
            event.preventDefault();
            const value = tokenInput.trim();
            if (value === "") {
              return;
            }
            window.sessionStorage.setItem(ADMIN_TOKEN_KEY, value);
            setTokenInput("");
            setNotice(null);
            setError(null);
            void load();
          }}
        >
          <p className="text-[11px] leading-relaxed text-muted">
            未检测到企业登录。开发环境可输入 P1_AUTH_TOKEN 管理供应商；令牌只保存在本标签页。
          </p>
          <div className="flex gap-2">
            <input
              aria-label="管理员访问令牌"
              type="password"
              autoComplete="off"
              className="min-w-0 flex-1 rounded-lg border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground outline-none focus:border-border-strong"
              placeholder="管理员访问令牌"
              value={tokenInput}
              onChange={(event) => {
                setTokenInput(event.target.value);
              }}
            />
            <button
              type="submit"
              className="rounded-lg border border-border px-2.5 py-1.5 text-xs text-foreground hover:bg-surface-raised disabled:opacity-40"
              disabled={tokenInput.trim() === ""}
            >
              使用令牌
            </button>
          </div>
        </form>
      ) : null}

      {draft !== null ? (
        <form
          aria-label="供应商表单"
          className="space-y-3 rounded-xl border border-border bg-background/50 p-3"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs text-muted">
              名称
              <input
                className="mt-1 w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm text-foreground outline-none focus:border-border-strong"
                required
                value={draft.name}
                onChange={(event) => {
                  setDraft({ ...draft, name: event.target.value });
                }}
              />
            </label>
            <label className="block text-xs text-muted">
              Base URL
              <input
                className="mt-1 w-full rounded-lg border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground outline-none focus:border-border-strong"
                placeholder="https://provider.example/v1"
                required
                value={draft.base_url}
                onChange={(event) => {
                  setDraft({ ...draft, base_url: event.target.value });
                }}
              />
            </label>
          </div>
          <label className="block text-xs text-muted">
            模型 ID（每行一个）
            <textarea
              className="mt-1 min-h-[76px] w-full resize-y rounded-lg border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground outline-none focus:border-border-strong"
              placeholder={"deepseek-flash\ngpt-5-codex"}
              value={draft.models}
              onChange={(event) => {
                setDraft({ ...draft, models: event.target.value });
              }}
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs text-muted">
              API Key
              <input
                type="password"
                autoComplete="new-password"
                className="mt-1 w-full rounded-lg border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground outline-none focus:border-border-strong"
                placeholder={draft.has_api_key ? "留空保持现有密钥" : "可留空（无鉴权上游）"}
                value={draft.api_key}
                onChange={(event) => {
                  setDraft({ ...draft, api_key: event.target.value });
                }}
              />
            </label>
            <label className="mt-5 flex items-center gap-2 text-xs text-foreground">
              <input
                type="checkbox"
                checked={draft.enabled}
                onChange={(event) => {
                  setDraft({ ...draft, enabled: event.target.checked });
                }}
              />
              启用该供应商
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              className="rounded-lg border border-border px-3 py-1.5 text-xs text-foreground hover:bg-surface-raised"
              onClick={() => {
                setDraft(null);
              }}
            >
              取消
            </button>
            <button
              type="submit"
              className="rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-accent-foreground disabled:opacity-40"
              disabled={saving || draft.name.trim() === "" || draft.base_url.trim() === ""}
            >
              {saving ? "保存中…" : "保存"}
            </button>
          </div>
        </form>
      ) : null}

      {providers === null ? <p className="text-xs text-muted">正在加载供应商…</p> : null}
      {providers !== null && providers.length === 0 && error === null ? (
        <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-xs text-muted">
          还没有供应商。新建后，模型会出现在输入区的模型菜单中。
        </p>
      ) : null}

      <ul className="space-y-2">
        {(providers ?? []).map((provider) => (
          <li
            key={provider.provider_id}
            className="rounded-xl border border-border bg-background/40 px-3 py-2.5"
          >
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-foreground">{provider.name}</span>
                  <span
                    className={`rounded-full border px-1.5 py-0.5 text-[10px] ${
                      provider.enabled
                        ? "border-success/30 bg-success/10 text-success"
                        : "border-border bg-surface-raised text-muted"
                    }`}
                  >
                    {provider.enabled ? "已启用" : "已停用"}
                  </span>
                  {provider.has_api_key ? (
                    <span className="flex items-center gap-1 rounded-full border border-border px-1.5 py-0.5 text-[10px] text-muted">
                      <KeyRound size={9} aria-hidden="true" />
                      已配置密钥
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 truncate font-mono text-[11px] text-muted">
                  {provider.base_url}
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {provider.models.length === 0 ? (
                    <span className="text-[10px] text-muted">未配置模型</span>
                  ) : (
                    provider.models.map((model) => (
                      <span
                        key={model}
                        className="rounded border border-border bg-surface-raised px-1.5 py-0.5 font-mono text-[10px] text-muted"
                      >
                        {model}
                      </span>
                    ))
                  )}
                </div>
              </div>
              <div className="flex shrink-0 gap-1">
                <button
                  type="button"
                  aria-label={`编辑 ${provider.name}`}
                  className="rounded p-1.5 text-muted hover:bg-surface-raised hover:text-foreground"
                  onClick={() => {
                    setDraft({
                      providerId: provider.provider_id,
                      name: provider.name,
                      base_url: provider.base_url,
                      models: provider.models.join("\n"),
                      enabled: provider.enabled,
                      api_key: "",
                      has_api_key: provider.has_api_key,
                    });
                    setNotice(null);
                    setError(null);
                  }}
                >
                  <Pencil size={13} aria-hidden="true" />
                </button>
                {confirmDelete === provider.provider_id ? (
                  <button
                    type="button"
                    aria-label={`确认删除 ${provider.name}`}
                    className="rounded bg-danger/15 px-2 py-1 text-[10px] text-danger hover:bg-danger/25"
                    onClick={() => {
                      void remove(provider.provider_id);
                    }}
                  >
                    确认删除
                  </button>
                ) : (
                  <button
                    type="button"
                    aria-label={`删除 ${provider.name}`}
                    className="rounded p-1.5 text-muted hover:bg-danger/10 hover:text-danger"
                    onClick={() => {
                      setConfirmDelete(provider.provider_id);
                    }}
                  >
                    <Trash2 size={13} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function parseModels(value: string): string[] {
  return value
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter((item, index, all) => item !== "" && all.indexOf(item) === index);
}

function errorText(cause: unknown): string {
  if (cause instanceof ApiError) {
    if (cause.status === 403) {
      return "当前账号没有管理员权限";
    }
    if (cause.status === 401) {
      return "登录已失效，请重新登录";
    }
    return cause.message;
  }
  return cause instanceof Error ? cause.message : String(cause);
}

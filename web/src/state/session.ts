/** 会话状态：把 Codex JSON-RPC 通知归约成对话项、线程/计划与审批请求。 */

import { createStore, type StoreApi } from "zustand/vanilla";
import type { CodexRpcClient, JsonRpcId, JsonRpcMessage } from "../rpc/client";

export type ApprovalDecision = "accept" | "acceptForSession" | "decline" | "cancel";

/** Web 只暴露两种原生审批策略：逐次请求与完全访问（不改变部署的沙箱模式）。 */
export type ApprovalPolicy = "on-request" | "never";

export interface ModelOption {
  model: string;
  displayName: string;
  description: string;
  isDefault: boolean;
}

/** 输入区附件：图片走 localImage，其他文件走 mention，路径由管理面上传返回。 */
export interface ComposerAttachment {
  kind: "image" | "file";
  name: string;
  path: string;
}

export interface ChatItem {
  id: string;
  type: string;
  text: string;
  /** 用户消息携带的附件名，仅用于展示。 */
  attachments?: string[];
  /** 原始 Codex item 字段（命令、输出、文件变更等），仅用于展示。 */
  details?: Record<string, unknown>;
}

export interface ThreadSummary {
  id: string;
  name: string | null;
  preview: string;
  updatedAt: number;
}

export interface PlanStep {
  status: "pending" | "inProgress" | "completed";
  step: string;
}

export interface ApprovalRequest {
  id: JsonRpcId;
  method: string;
  params: Record<string, unknown>;
}

export type SessionStatus = "connecting" | "open" | "error" | "closed";

export interface SessionState {
  status: SessionStatus;
  threadId: string | null;
  turnId: string | null;
  items: ChatItem[];
  threads: ThreadSummary[];
  plan: PlanStep[];
  diff: string;
  approvals: ApprovalRequest[];
  error: string | null;
  approvalPolicy: ApprovalPolicy;
  model: string;
  models: ModelOption[];
  modelsLoading: boolean;
  modelsError: string | null;
  connect: () => Promise<void>;
  send: (text: string, attachments?: ComposerAttachment[]) => Promise<void>;
  setApprovalPolicy: (policy: ApprovalPolicy) => void;
  setModel: (model: string) => void;
  loadModels: (force?: boolean) => Promise<void>;
  decide: (request: ApprovalRequest, decision: ApprovalDecision) => void;
  resumeThread: (threadId: string, clearApprovals?: boolean) => Promise<void>;
  newThread: (clearApprovals?: boolean) => Promise<void>;
  handleMessage: (message: JsonRpcMessage) => void;
}

export type SessionStore = StoreApi<SessionState>;

interface ThreadPayload {
  id?: string;
  turns?: Array<{ items?: Array<Record<string, unknown>> }>;
}

const PREFERENCES_KEY = "cloud-agents.composer.preferences";

interface ComposerPreferences {
  approvalPolicy: ApprovalPolicy;
  model: string;
}

function loadPreferences(): ComposerPreferences {
  const fallback: ComposerPreferences = { approvalPolicy: "on-request", model: "" };
  if (typeof window === "undefined") {
    return fallback;
  }
  try {
    const raw = window.localStorage.getItem(PREFERENCES_KEY);
    if (raw === null) {
      return fallback;
    }
    const parsed = JSON.parse(raw) as Partial<ComposerPreferences>;
    return {
      approvalPolicy: parsed.approvalPolicy === "never" ? "never" : "on-request",
      model: typeof parsed.model === "string" ? parsed.model : "",
    };
  } catch {
    return fallback;
  }
}

function savePreferences(preferences: ComposerPreferences): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify(preferences));
  } catch {
    // 隐私模式等场景写失败不影响会话。
  }
}

/** 线程/轮次共用覆盖参数：模型为空时交给服务端默认。 */
function threadOverrides(state: SessionState): Record<string, unknown> {
  const model = state.model.trim();
  return {
    approvalPolicy: state.approvalPolicy,
    ...(model === "" ? {} : { model }),
  };
}

function buildInputs(
  text: string,
  attachments: ComposerAttachment[],
): Array<Record<string, unknown>> {
  const summary = attachments
    .map((item) => (item.kind === "image" ? `[图片] ${item.name}` : `[文件] ${item.name}`))
    .join("\n");
  const message = [text.trim(), summary].filter((part) => part !== "").join("\n\n");
  const inputs: Array<Record<string, unknown>> = [];
  if (message !== "") {
    inputs.push({ type: "text", text: message });
  }
  for (const attachment of attachments) {
    inputs.push(
      attachment.kind === "image"
        ? { type: "localImage", path: attachment.path, detail: "auto" }
        : { type: "mention", name: attachment.name, path: attachment.path },
    );
  }
  return inputs;
}

function toModelOptions(value: unknown): ModelOption[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set<string>();
  const options: ModelOption[] = [];
  for (const entry of value) {
    const record = asRecord(entry);
    if (record.hidden === true) {
      continue;
    }
    const model = asString(record.model) ?? asString(record.id);
    if (model === null || seen.has(model)) {
      continue;
    }
    seen.add(model);
    options.push({
      model,
      displayName: asString(record.displayName) ?? model,
      description: asString(record.description) ?? "",
      isDefault: record.isDefault === true,
    });
  }
  return options;
}

export function createSessionStore(client: CodexRpcClient): SessionStore {
  const preferences = loadPreferences();
  const store = createStore<SessionState>()((set, get) => ({
    status: "connecting",
    threadId: null,
    turnId: null,
    items: [],
    threads: [],
    plan: [],
    diff: "",
    approvals: [],
    error: null,
    approvalPolicy: preferences.approvalPolicy,
    model: preferences.model,
    models: [],
    modelsLoading: false,
    modelsError: null,

    async connect(): Promise<void> {
      set({ status: "connecting", error: null });
      try {
        await client.request("initialize", {
          clientInfo: { name: "cloud-agents-web", version: "0.1.0" },
        });
        const listed = await client.request<{ data?: ThreadSummary[] }>("thread/list", {
          limit: 50,
        });
        const threads = listed.data ?? [];
        set({ threads });
        const latest = threads[0];
        if (latest === undefined) {
          await get().newThread();
        } else {
          await get().resumeThread(latest.id);
        }
      } catch (error) {
        set({ status: "error", error: toMessage(error) });
      }
    },

    async send(text: string, attachments: ComposerAttachment[] = []): Promise<void> {
      const { threadId, turnId, items } = get();
      if (threadId === null) {
        throw new Error("会话未就绪");
      }
      if (turnId !== null) {
        throw new Error("上一轮尚未完成");
      }
      const input = buildInputs(text, attachments);
      if (input.length === 0) {
        throw new Error("消息为空");
      }
      const displayText = asString(input[0]?.text) ?? text;
      const localItem: ChatItem = {
        id: `local-${Date.now()}`,
        type: "userMessage",
        text: displayText,
        ...(attachments.length === 0
          ? {}
          : { attachments: attachments.map((attachment) => attachment.name) }),
      };
      set({ items: [...items, localItem], error: null, diff: "", plan: [] });
      const threads = get().threads.map((thread) =>
        thread.id === threadId
          ? { ...thread, preview: displayText.slice(0, 80), updatedAt: nowSeconds() }
          : thread,
      );
      set({ threads });
      try {
        const started = await client.request<{ turn?: { id?: string } }>("turn/start", {
          threadId,
          input,
          ...threadOverrides(get()),
        });
        set({ turnId: started.turn?.id ?? null });
      } catch (error) {
        set({ error: toMessage(error) });
        throw error;
      }
    },

    setApprovalPolicy(policy: ApprovalPolicy): void {
      set({ approvalPolicy: policy });
      savePreferences({ approvalPolicy: policy, model: get().model });
    },

    setModel(model: string): void {
      set({ model });
      savePreferences({ approvalPolicy: get().approvalPolicy, model });
    },

    async loadModels(force = false): Promise<void> {
      const { modelsLoading, models } = get();
      if (modelsLoading || (!force && models.length > 0)) {
        return;
      }
      set({ modelsLoading: true, modelsError: null });
      try {
        const result = await client.request<{ data?: unknown[] }>(
          "model/list",
          { includeHidden: false, limit: 100 },
          15_000,
        );
        set({ models: toModelOptions(result.data), modelsLoading: false });
      } catch (error) {
        set({ modelsLoading: false, modelsError: toMessage(error) });
      }
    },

    decide(request: ApprovalRequest, decision: ApprovalDecision): void {
      client.respond(request.id, { decision });
      set({ approvals: get().approvals.filter((item) => item.id !== request.id) });
    },

    async resumeThread(threadId: string, clearApprovals = false): Promise<void> {
      set({ status: "connecting", error: null });
      try {
        const result = await client.request<{ thread?: ThreadPayload }>("thread/resume", {
          threadId,
          ...threadOverrides(get()),
        });
        const thread = result.thread ?? {};
        const items = (thread.turns ?? []).flatMap((turn) =>
          (turn.items ?? []).map(toChatItem).filter((item): item is ChatItem => item !== null),
        );
        set({
          status: "open",
          threadId: thread.id ?? threadId,
          turnId: null,
          items,
          approvals: clearApprovals ? [] : get().approvals,
          diff: "",
          plan: [],
          threads: touchThread(get().threads, thread.id ?? threadId),
        });
      } catch (error) {
        set({ status: "error", error: toMessage(error) });
        throw error;
      }
    },

    async newThread(clearApprovals = false): Promise<void> {
      const result = await client.request<{ thread?: { id?: string } }>(
        "thread/start",
        threadOverrides(get()),
      );
      const id = result.thread?.id;
      set({
        status: "open",
        threadId: id ?? null,
        turnId: null,
        items: [],
        approvals: clearApprovals ? [] : get().approvals,
        diff: "",
        plan: [],
        threads:
          id === undefined
            ? get().threads
            : upsertThread(get().threads, {
                id,
                name: null,
                preview: "新线程",
                updatedAt: nowSeconds(),
              }),
      });
    },

    handleMessage(message: JsonRpcMessage): void {
      const method = message.method;
      if (method === undefined) {
        return;
      }
      const params = asRecord(message.params);
      if (message.id !== undefined) {
        // 服务端发起的请求：审批 / 工具调用 / 追问。
        set({ approvals: [...get().approvals, { id: message.id, method, params }] });
        return;
      }
      switch (method) {
        case "thread/started": {
          const threadId = asString(params.threadId);
          if (threadId !== null) {
            set({
              threadId,
              threads: upsertThread(get().threads, {
                id: threadId,
                name: null,
                preview: "新线程",
                updatedAt: nowSeconds(),
              }),
            });
          }
          break;
        }
        case "turn/started": {
          const turn = asRecord(params.turn);
          set({ turnId: asString(turn.id), status: "open", diff: "", plan: [] });
          break;
        }
        case "turn/diff/updated": {
          set({ diff: asString(params.diff) ?? "" });
          break;
        }
        case "turn/plan/updated": {
          set({ plan: toPlan(params.plan) });
          break;
        }
        case "turn/completed": {
          set({ turnId: null });
          break;
        }
        case "item/started":
        case "item/completed": {
          const item = toChatItem(asRecord(params.item));
          if (item !== null) {
            set({ items: upsertItem(get().items, item) });
          }
          break;
        }
        case "item/agentMessage/delta": {
          const itemId = asString(params.itemId);
          const delta = asString(params.delta);
          if (itemId !== null && delta !== null) {
            set({ items: appendDelta(get().items, itemId, delta) });
          }
          break;
        }
        case "error": {
          set({ error: asString(params.message) ?? "未知错误" });
          break;
        }
        default:
          break;
      }
    },
  }));

  client.subscribe((message) => {
    store.getState().handleMessage(message);
  });
  return store;
}

function upsertItem(items: ChatItem[], item: ChatItem): ChatItem[] {
  const index = items.findIndex((existing) => existing.id === item.id);
  if (index === -1) {
    // 服务端会回显用户消息；用它替换发送时的本地乐观项，避免同一条消息出现两次。
    if (item.type === "userMessage") {
      const optimistic = items.findIndex(
        (existing) =>
          existing.type === "userMessage" &&
          existing.id.startsWith("local-") &&
          existing.text === item.text,
      );
      if (optimistic !== -1) {
        const next = [...items];
        next[optimistic] = item;
        return next;
      }
    }
    return [...items, item];
  }
  const next = [...items];
  const previous = next[index];
  next[index] = { ...item, text: item.text === "" ? (previous?.text ?? "") : item.text };
  return next;
}

function appendDelta(items: ChatItem[], itemId: string, delta: string): ChatItem[] {
  const index = items.findIndex((item) => item.id === itemId);
  if (index === -1) {
    return [...items, { id: itemId, type: "agentMessage", text: delta }];
  }
  const next = [...items];
  const current = next[index];
  if (current === undefined) {
    return next;
  }
  next[index] = { ...current, text: current.text + delta };
  return next;
}

function upsertThread(threads: ThreadSummary[], thread: ThreadSummary): ThreadSummary[] {
  const index = threads.findIndex((item) => item.id === thread.id);
  if (index === -1) {
    return [thread, ...threads];
  }
  const next = [...threads];
  next[index] = { ...next[index], ...thread };
  return next;
}

function touchThread(threads: ThreadSummary[], threadId: string): ThreadSummary[] {
  return threads.map((thread) =>
    thread.id === threadId ? { ...thread, updatedAt: nowSeconds() } : thread,
  );
}

function toChatItem(value: Record<string, unknown>): ChatItem | null {
  const id = asString(value.id);
  const type = asString(value.type);
  if (id === null || type === null) {
    return null;
  }
  return { id, type, text: itemText(value), details: value };
}

function itemText(value: Record<string, unknown>): string {
  const text = asString(value.text);
  if (text !== null) {
    return text;
  }
  const content = value.content;
  if (!Array.isArray(content)) {
    return "";
  }
  return content
    .map((part) => {
      const record = asRecord(part);
      return asString(record.text) ?? "";
    })
    .join("");
}

function toPlan(value: unknown): PlanStep[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .map((step) => {
      const record = asRecord(step);
      const label = asString(record.step);
      if (label === null) {
        return null;
      }
      const rawStatus = asString(record.status);
      const status: PlanStep["status"] =
        rawStatus === "completed"
          ? "completed"
          : rawStatus === "inProgress"
            ? "inProgress"
            : "pending";
      return { status, step: label };
    })
    .filter((step): step is PlanStep => step !== null);
}

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

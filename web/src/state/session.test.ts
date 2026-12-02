import { beforeEach, describe, expect, it, vi } from "vitest";
import { CodexRpcClient } from "../rpc/client";
import { FakeTransport } from "../test/fakeTransport";
import { createSessionStore } from "./session";

beforeEach(() => {
  window.localStorage.clear();
});

function setup() {
  const transport = new FakeTransport((message) => {
    if (message.method === "initialize") {
      return { id: message.id, result: { userAgent: "fake-codex/0.167.0" } };
    }
    if (message.method === "thread/list") {
      return { id: message.id, result: { data: [] } };
    }
    if (message.method === "thread/start") {
      return { id: message.id, result: { thread: { id: "thr_1" } } };
    }
    if (message.method === "thread/resume") {
      return { id: message.id, result: { thread: { id: "thr_old", turns: [] } } };
    }
    if (message.method === "turn/start") {
      return { id: message.id, result: { turn: { id: "turn_1" } } };
    }
    return undefined;
  });
  const client = new CodexRpcClient(transport);
  const store = createSessionStore(client);
  return { transport, client, store };
}

describe("session store", () => {
  it("initializes and starts a thread", async () => {
    const { store } = setup();

    await store.getState().connect();

    expect(store.getState().status).toBe("open");
    expect(store.getState().threadId).toBe("thr_1");
  });

  it("sends a turn and accumulates streaming deltas", async () => {
    const { transport, store } = setup();
    await store.getState().connect();

    await store.getState().send("修一下登录");
    expect(store.getState().turnId).toBe("turn_1");
    expect(store.getState().items.at(-1)).toMatchObject({
      type: "userMessage",
      text: "修一下登录",
    });

    transport.emit({
      method: "item/agentMessage/delta",
      params: { threadId: "thr_1", turnId: "turn_1", itemId: "item_1", delta: "Hel" },
    });
    transport.emit({
      method: "item/agentMessage/delta",
      params: { threadId: "thr_1", turnId: "turn_1", itemId: "item_1", delta: "lo" },
    });

    const item = store.getState().items.find((entry) => entry.id === "item_1");
    expect(item?.text).toBe("Hello");
  });

  it("deduplicates the server echo of the optimistic user message", async () => {
    const { transport, store } = setup();
    await store.getState().connect();
    await store.getState().send("补一个回归测试");

    transport.emit({
      method: "item/completed",
      params: {
        item: { id: "server-user-1", type: "userMessage", text: "补一个回归测试" },
      },
    });

    const echoed = store
      .getState()
      .items.filter((entry) => entry.type === "userMessage" && entry.text === "补一个回归测试");
    expect(echoed).toHaveLength(1);
    expect(echoed[0]?.id).toBe("server-user-1");
  });

  it("tracks approvals and responds with the chosen decision", async () => {
    const { transport, store } = setup();
    await store.getState().connect();

    transport.emit({
      id: "approval-1",
      method: "item/commandExecution/requestApproval",
      params: { command: "ls", threadId: "thr_1" },
    });
    const request = store.getState().approvals[0];
    expect(request?.id).toBe("approval-1");

    if (request === undefined) {
      throw new Error("未收到审批请求");
    }
    store.getState().decide(request, "acceptForSession");

    expect(JSON.parse(transport.sent.at(-1) ?? "{}")).toEqual({
      id: "approval-1",
      result: { decision: "acceptForSession" },
    });
    expect(store.getState().approvals).toHaveLength(0);
  });

  it("clears the active turn when it completes", async () => {
    const { transport, store } = setup();
    await store.getState().connect();
    await store.getState().send("hi");
    expect(store.getState().turnId).toBe("turn_1");

    transport.emit({
      method: "turn/completed",
      params: { threadId: "thr_1", turn: { id: "turn_1", status: "completed" } },
    });

    expect(store.getState().turnId).toBeNull();
  });
});

describe("session store composer options", () => {
  it("sends approval policy and model with thread and turn requests", async () => {
    const { transport, store } = setup();
    store.getState().setApprovalPolicy("never");
    store.getState().setModel("deepseek-flash");

    await store.getState().connect();
    await store.getState().send("hi");

    const sent = transport.sent.map((payload) => JSON.parse(payload) as Record<string, unknown>);
    const start = sent.find((message) => message.method === "thread/start");
    expect(start?.params).toMatchObject({ approvalPolicy: "never", model: "deepseek-flash" });
    const turn = sent.find((message) => message.method === "turn/start");
    expect(turn?.params).toMatchObject({ approvalPolicy: "never", model: "deepseek-flash" });
  });

  it("passes approval policy and model when resuming a thread", async () => {
    const { transport, store } = setup();
    store.getState().setModel("custom-model");

    await store.getState().resumeThread("thr_old");

    const sent = transport.sent.map((payload) => JSON.parse(payload) as Record<string, unknown>);
    const resume = sent.find((message) => message.method === "thread/resume");
    expect(resume?.params).toMatchObject({
      threadId: "thr_old",
      approvalPolicy: "on-request",
      model: "custom-model",
    });
  });

  it("sends attachments as native localImage and mention inputs", async () => {
    const { transport, store } = setup();
    await store.getState().connect();

    await store.getState().send("看看这些", [
      { kind: "image", name: "screen.png", path: "/workspace/.cloud-agents/uploads/u/screen.png" },
      { kind: "file", name: "notes.txt", path: "/workspace/.cloud-agents/uploads/u/notes.txt" },
    ]);

    const sent = transport.sent.map((payload) => JSON.parse(payload) as Record<string, unknown>);
    const turn = sent.find((message) => message.method === "turn/start");
    const input = ((turn?.params ?? {}) as { input?: Array<Record<string, unknown>> }).input ?? [];
    expect(input[0]).toEqual({
      type: "text",
      text: "看看这些\n\n[图片] screen.png\n[文件] notes.txt",
    });
    expect(input[1]).toEqual({
      type: "localImage",
      path: "/workspace/.cloud-agents/uploads/u/screen.png",
      detail: "auto",
    });
    expect(input[2]).toEqual({
      type: "mention",
      name: "notes.txt",
      path: "/workspace/.cloud-agents/uploads/u/notes.txt",
    });
    expect(store.getState().items.at(-1)?.attachments).toEqual(["screen.png", "notes.txt"]);
  });

  it("loads and filters the native model list", async () => {
    const transport = new FakeTransport((message) => {
      if (message.method === "model/list") {
        return {
          id: message.id,
          result: {
            data: [
              { model: "default-model", displayName: "Default", isDefault: true },
              { model: "hidden-model", displayName: "Hidden", hidden: true, isDefault: false },
              { model: "default-model", displayName: "Duplicate", isDefault: false },
            ],
          },
        };
      }
      return undefined;
    });
    const store = createSessionStore(new CodexRpcClient(transport));

    await store.getState().loadModels();

    expect(store.getState().models).toEqual([
      {
        model: "default-model",
        displayName: "Default",
        description: "",
        isDefault: true,
      },
    ]);
  });

  it("persists and restores composer preferences", () => {
    window.localStorage.setItem(
      "cloud-agents.composer.preferences",
      JSON.stringify({ approvalPolicy: "never", model: "saved-model" }),
    );
    const { store } = setup();

    expect(store.getState().approvalPolicy).toBe("never");
    expect(store.getState().model).toBe("saved-model");

    store.getState().setApprovalPolicy("on-request");
    store.getState().setModel("next-model");

    expect(
      JSON.parse(window.localStorage.getItem("cloud-agents.composer.preferences") ?? "{}"),
    ).toEqual({ approvalPolicy: "on-request", model: "next-model" });
  });

  it("rejects an empty message when no attachments are provided", async () => {
    const { store } = setup();
    await store.getState().connect();

    await expect(store.getState().send("   ")).rejects.toThrow("消息为空");
  });
});

describe("session store edge cases", () => {
  it("refuses to send before the thread exists", async () => {
    const { store } = setup();

    await expect(store.getState().send("hi")).rejects.toThrow("会话未就绪");
  });

  it("surfaces protocol error notifications", async () => {
    const { transport, store } = setup();

    transport.emit({ method: "error", params: { message: "sandbox exited" } });

    expect(store.getState().error).toBe("sandbox exited");
  });

  it("updates the thread id from thread/started notifications", async () => {
    const { transport, store } = setup();

    transport.emit({ method: "thread/started", params: { threadId: "thr_2" } });

    expect(store.getState().threadId).toBe("thr_2");
  });

  it("keeps streamed text when item/completed carries an empty payload", async () => {
    const { transport, store } = setup();
    transport.emit({
      method: "item/started",
      params: { item: { id: "item_9", type: "agentMessage", text: "" } },
    });
    transport.emit({
      method: "item/agentMessage/delta",
      params: { itemId: "item_9", delta: "done" },
    });
    transport.emit({
      method: "item/completed",
      params: { item: { id: "item_9", type: "agentMessage", text: "" } },
    });

    const item = store.getState().items.find((entry) => entry.id === "item_9");
    expect(item?.text).toBe("done");
  });
});

describe("session store threads and diff", () => {
  it("resumes the latest thread and hydrates history", async () => {
    const transport = new FakeTransport((message) => {
      if (message.method === "initialize") {
        return { id: message.id, result: { userAgent: "fake" } };
      }
      if (message.method === "thread/list") {
        return {
          id: message.id,
          result: {
            data: [{ id: "thr_old", name: "旧任务", preview: "历史", updatedAt: 1 }],
          },
        };
      }
      if (message.method === "thread/resume") {
        return {
          id: message.id,
          result: {
            thread: {
              id: "thr_old",
              turns: [
                {
                  items: [
                    {
                      id: "hist_1",
                      type: "userMessage",
                      content: [{ type: "text", text: "旧问题" }],
                    },
                    { id: "hist_2", type: "agentMessage", text: "历史回复" },
                  ],
                },
              ],
            },
          },
        };
      }
      return undefined;
    });
    const store = createSessionStore(new CodexRpcClient(transport));

    await store.getState().connect();

    expect(store.getState().threadId).toBe("thr_old");
    expect(store.getState().items.map((item) => item.text)).toEqual(["旧问题", "历史回复"]);
  });

  it("reduces diff and plan notifications", () => {
    const { transport, store } = setup();

    transport.emit({
      method: "turn/diff/updated",
      params: { threadId: "thr_1", turnId: "turn_1", diff: "--- a\n+++ b\n+hello" },
    });
    transport.emit({
      method: "turn/plan/updated",
      params: {
        threadId: "thr_1",
        turnId: "turn_1",
        plan: [
          { status: "completed", step: "定位" },
          { status: "inProgress", step: "修复" },
        ],
      },
    });

    expect(store.getState().diff).toContain("+hello");
    expect(store.getState().plan).toEqual([
      { status: "completed", step: "定位" },
      { status: "inProgress", step: "修复" },
    ]);
  });

  it("starts a new thread and clears the diff", async () => {
    const { transport, store } = setup();
    await store.getState().connect();
    transport.emit({
      method: "turn/diff/updated",
      params: { threadId: "thr_1", turnId: "turn_1", diff: "+x" },
    });

    await store.getState().newThread();

    expect(store.getState().diff).toBe("");
    expect(store.getState().threadId).toBe("thr_1");
  });
});

describe("session store robustness", () => {
  it("marks the session as failed when initialization fails", async () => {
    const transport = new FakeTransport((message) => ({
      id: message.id,
      error: { code: -32000, message: "初始化失败" },
    }));
    const store = createSessionStore(new CodexRpcClient(transport));

    await store.getState().connect();

    expect(store.getState().status).toBe("error");
    expect(store.getState().error).toBe("初始化失败");
  });

  it("ignores notifications with missing fields", () => {
    const { transport, store } = setup();

    transport.emit({ method: "thread/started", params: {} });
    transport.emit({ method: "item/started", params: {} });
    transport.emit({ method: "item/agentMessage/delta", params: {} });
    transport.emit({ method: "error", params: {} });

    expect(store.getState().threadId).toBeNull();
    expect(store.getState().items).toHaveLength(0);
    expect(store.getState().error).toBe("未知错误");
  });

  it("rejects a second turn while one is running", async () => {
    const { store } = setup();
    await store.getState().connect();
    await store.getState().send("first");

    await expect(store.getState().send("second")).rejects.toThrow("上一轮尚未完成");
  });
});

describe("session store hidden branches", () => {
  it("starts a fresh thread when the server has no history", async () => {
    const transport = new FakeTransport((message) => {
      if (message.method === "initialize") {
        return { id: message.id, result: {} };
      }
      if (message.method === "thread/list") {
        return { id: message.id, result: {} };
      }
      if (message.method === "thread/start") {
        return { id: message.id, result: { thread: {} } };
      }
      return undefined;
    });
    const store = createSessionStore(new CodexRpcClient(transport));

    await store.getState().connect();

    expect(store.getState().status).toBe("open");
    expect(store.getState().threadId).toBeNull();
    expect(transport.sent.some((payload) => payload.includes("thread/start"))).toBe(true);
  });

  it("keeps or clears approvals when resuming and starting threads", async () => {
    const { transport, store } = setup();
    transport.emit({
      id: "approval-1",
      method: "item/commandExecution/requestApproval",
      params: { command: "ls" },
    });
    expect(store.getState().approvals).toHaveLength(1);

    await store.getState().resumeThread("thr_old");
    expect(store.getState().approvals).toHaveLength(1);

    await store.getState().newThread(true);
    expect(store.getState().approvals).toHaveLength(0);
  });

  it("reports turn start failures", async () => {
    const transport = new FakeTransport((message) => {
      if (message.method === "initialize") {
        return { id: message.id, result: {} };
      }
      if (message.method === "thread/list") {
        return { id: message.id, result: { data: [{ id: "thr_1" }] } };
      }
      if (message.method === "thread/resume") {
        return { id: message.id, result: { thread: { id: "thr_1" } } };
      }
      if (message.method === "turn/start") {
        return { id: message.id, error: { code: -32000, message: "模型不可用" } };
      }
      return undefined;
    });
    const store = createSessionStore(new CodexRpcClient(transport));
    await store.getState().connect();

    await expect(store.getState().send("hi")).rejects.toThrow("模型不可用");
    expect(store.getState().error).toBe("模型不可用");
  });

  it("caches the model catalogue and reloads on demand", async () => {
    const transport = new FakeTransport((message) => {
      if (message.method === "model/list") {
        return { id: message.id, result: { data: [{ model: "m1" }] } };
      }
      return undefined;
    });
    const store = createSessionStore(new CodexRpcClient(transport));

    await store.getState().loadModels();
    await store.getState().loadModels();
    expect(transport.sent.filter((payload) => payload.includes("model/list"))).toHaveLength(1);

    await store.getState().loadModels(true);
    expect(transport.sent.filter((payload) => payload.includes("model/list"))).toHaveLength(2);
  });

  it("records model catalogue failures and tolerates odd payloads", async () => {
    const failing = new FakeTransport((message) => {
      if (message.method === "model/list") {
        return { id: message.id, error: { code: -32000, message: "模型列表不可用" } };
      }
      return undefined;
    });
    const failingStore = createSessionStore(new CodexRpcClient(failing));
    await failingStore.getState().loadModels();
    expect(failingStore.getState().modelsError).toBe("模型列表不可用");

    const odd = new FakeTransport((message) => {
      if (message.method === "model/list") {
        return { id: message.id, result: { data: { nope: true } } };
      }
      return undefined;
    });
    const oddStore = createSessionStore(new CodexRpcClient(odd));
    await oddStore.getState().loadModels();
    expect(oddStore.getState().models).toEqual([]);

    const fallback = new FakeTransport((message) => {
      if (message.method === "model/list") {
        return {
          id: message.id,
          result: { data: [{ id: "by-id", description: "说明" }] },
        };
      }
      return undefined;
    });
    const fallbackStore = createSessionStore(new CodexRpcClient(fallback));
    await fallbackStore.getState().loadModels();
    expect(fallbackStore.getState().models).toEqual([
      { model: "by-id", displayName: "by-id", description: "说明", isDefault: false },
    ]);
  });

  it("reduces turn/started notifications and ignores malformed payloads", async () => {
    const { transport, store } = setup();
    await store.getState().connect();

    transport.emit({ method: "turn/started", params: { turn: { id: "turn_2" } } });
    expect(store.getState().turnId).toBe("turn_2");
    expect(store.getState().status).toBe("open");

    transport.emit({ method: "turn/diff/updated", params: { diff: 42 } });
    expect(store.getState().diff).toBe("");

    transport.emit({
      method: "turn/plan/updated",
      params: { plan: [{ status: "weird" }, "invalid", { step: "测试", status: "pending" }] },
    });
    expect(store.getState().plan).toEqual([{ status: "pending", step: "测试" }]);
  });

  it("joins content parts and skips non-string text", () => {
    const { transport, store } = setup();

    transport.emit({
      method: "item/completed",
      params: {
        item: {
          id: "item_content",
          type: "agentMessage",
          content: [{ text: "第一段" }, { text: 2 }, { note: "无文本" }],
        },
      },
    });

    const item = store.getState().items.find((entry) => entry.id === "item_content");
    expect(item?.text).toBe("第一段");
  });

  it("creates items for unknown deltas and ignores deltas without ids", () => {
    const { transport, store } = setup();

    transport.emit({
      method: "item/agentMessage/delta",
      params: { itemId: "item_new", delta: "hello" },
    });
    expect(store.getState().items.map((item) => item.text)).toEqual(["hello"]);

    transport.emit({ method: "item/agentMessage/delta", params: { delta: "ignored" } });
    expect(store.getState().items).toHaveLength(1);
  });

  it("updates instead of duplicating repeated thread notifications", () => {
    const { transport, store } = setup();

    transport.emit({ method: "thread/started", params: { threadId: "thr_2" } });
    transport.emit({ method: "thread/started", params: { threadId: "thr_2" } });

    expect(store.getState().threads.filter((thread) => thread.id === "thr_2")).toHaveLength(1);
  });

  it("falls back to default preferences when storage is corrupted", () => {
    window.localStorage.setItem("cloud-agents.composer.preferences", "{broken");
    const { store } = setup();

    expect(store.getState().approvalPolicy).toBe("on-request");
    expect(store.getState().model).toBe("");
  });

  it("ignores preference write failures", () => {
    const { store } = setup();
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota exceeded");
    });

    store.getState().setModel("next-model");

    expect(store.getState().model).toBe("next-model");
    spy.mockRestore();
  });
});

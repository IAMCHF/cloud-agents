import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsDialog } from "./SettingsDialog";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function storeAccessToken(): void {
  window.sessionStorage.setItem(
    "cloud-agents.oidc.tokens",
    JSON.stringify({ accessToken: "access-1", expiresAt: Date.now() + 60_000 }),
  );
}

describe("SettingsDialog permissions", () => {
  it("confirms before enabling full access", async () => {
    const onApprovalPolicyChange = vi.fn();
    render(
      <SettingsDialog
        open
        approvalPolicy="on-request"
        onClose={vi.fn()}
        onApprovalPolicyChange={onApprovalPolicyChange}
      />,
    );

    await userEvent.click(screen.getByRole("button", { name: "权限" }));
    await userEvent.click(screen.getByRole("button", { name: /完全访问权限/ }));
    expect(screen.getByText("确认启用完全访问权限？该选择会立即生效。")).toBeInTheDocument();
    expect(onApprovalPolicyChange).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "启用完全访问" }));
    expect(onApprovalPolicyChange).toHaveBeenCalledWith("never");
  });

  it("switches back to request approval immediately", async () => {
    const onApprovalPolicyChange = vi.fn();
    render(
      <SettingsDialog
        open
        approvalPolicy="never"
        onClose={vi.fn()}
        onApprovalPolicyChange={onApprovalPolicyChange}
      />,
    );

    await userEvent.click(screen.getByRole("button", { name: "权限" }));
    await userEvent.click(screen.getByRole("button", { name: /请求批准/ }));

    expect(onApprovalPolicyChange).toHaveBeenCalledWith("on-request");
  });
});

describe("SettingsDialog providers", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    storeAccessToken();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
  });

  it("creates a provider with encrypted key payload", async () => {
    const created = {
      provider_id: "prov-1",
      name: "Provider A",
      base_url: "https://provider.example/v1",
      models: ["model-a", "model-b"],
      enabled: true,
      has_api_key: true,
      created_at: "2026-11-22T00:00:00Z",
      updated_at: "2026-11-22T00:00:00Z",
    };
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "POST") {
        return jsonResponse(created, 201);
      }
      return jsonResponse([]);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <SettingsDialog
        open
        approvalPolicy="on-request"
        onClose={vi.fn()}
        onApprovalPolicyChange={vi.fn()}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "模型供应商" }));
    expect(await screen.findByText(/还没有供应商/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "新建供应商" }));
    await userEvent.type(screen.getByLabelText("名称"), "Provider A");
    await userEvent.type(screen.getByLabelText("Base URL"), "https://provider.example/v1");
    await userEvent.type(screen.getByLabelText("模型 ID（每行一个）"), "model-a{enter}model-b");
    await userEvent.type(screen.getByLabelText("API Key"), "sk-secret");
    await userEvent.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/admin/providers",
        expect.objectContaining({ method: "POST" }),
      );
    });
    const call = fetchMock.mock.calls.find(([, init]) => init?.method === "POST");
    const body = JSON.parse(String(call?.[1]?.body)) as Record<string, unknown>;
    expect(body).toEqual({
      name: "Provider A",
      base_url: "https://provider.example/v1",
      models: ["model-a", "model-b"],
      enabled: true,
      api_key: "sk-secret",
    });
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toEqual({
      authorization: "Bearer access-1",
    });
  });

  it("explains missing administrator permission", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ detail: "需要管理员权限" }, 403)),
    );

    render(
      <SettingsDialog
        open
        approvalPolicy="on-request"
        onClose={vi.fn()}
        onApprovalPolicyChange={vi.fn()}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "模型供应商" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("当前账号没有管理员权限");
  });
});

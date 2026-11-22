import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProviderSettings } from "./ProviderSettings";

const PROVIDER = {
  provider_id: "prov-1",
  name: "Provider A",
  base_url: "https://provider.example/v1",
  models: ["model-a"],
  enabled: true,
  has_api_key: true,
  created_at: "2026-11-22T00:00:00Z",
  updated_at: "2026-11-22T00:00:00Z",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function signIn(): void {
  window.sessionStorage.setItem(
    "cloud-agents.oidc.tokens",
    JSON.stringify({ accessToken: "access-1", expiresAt: Date.now() + 60_000 }),
  );
}

describe("ProviderSettings", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    signIn();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
  });

  it("edits a provider and keeps the key when the field is blank", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "PUT") {
        return jsonResponse({ ...PROVIDER, name: "Provider A+", models: ["model-a", "model-b"] });
      }
      return jsonResponse([PROVIDER]);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<ProviderSettings />);

    expect(await screen.findByText("Provider A")).toBeInTheDocument();
    expect(screen.getByText("已配置密钥")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "编辑 Provider A" }));
    const name = screen.getByLabelText("名称");
    await userEvent.clear(name);
    await userEvent.type(name, "Provider A+");
    await userEvent.type(screen.getByLabelText("模型 ID（每行一个）"), "{enter}model-b");
    await userEvent.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/admin/providers/prov-1",
        expect.objectContaining({ method: "PUT" }),
      );
    });
    const call = fetchMock.mock.calls.find(([, init]) => init?.method === "PUT");
    const body = JSON.parse(String(call?.[1]?.body)) as Record<string, unknown>;
    expect(body).toEqual({
      name: "Provider A+",
      base_url: "https://provider.example/v1",
      models: ["model-a", "model-b"],
      enabled: true,
    });
    expect(body).not.toHaveProperty("api_key");
  });

  it("deletes a provider after an inline confirmation", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "DELETE") {
        return new Response(null, { status: 204 });
      }
      return jsonResponse([PROVIDER]);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<ProviderSettings />);

    await userEvent.click(await screen.findByRole("button", { name: "删除 Provider A" }));
    await userEvent.click(screen.getByRole("button", { name: "确认删除 Provider A" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/admin/providers/prov-1",
        expect.objectContaining({ method: "DELETE" }),
      );
    });
    expect(await screen.findByText("供应商已删除")).toBeInTheDocument();
  });

  it("surfaces validation errors from the server", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === "POST") {
          return jsonResponse({ detail: "模型 model-a 已被供应商 A 使用" }, 400);
        }
        return jsonResponse([]);
      }),
    );
    render(<ProviderSettings />);

    await userEvent.click(await screen.findByRole("button", { name: "新建供应商" }));
    await userEvent.type(screen.getByLabelText("名称"), "Provider B");
    await userEvent.type(screen.getByLabelText("Base URL"), "https://provider-b/v1");
    await userEvent.type(screen.getByLabelText("模型 ID（每行一个）"), "model-a");
    fireEvent.submit(screen.getByRole("form", { name: "供应商表单" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("model-a 已被供应商 A 使用");
  });

  it("accepts a development admin token when no OIDC session exists", async () => {
    window.sessionStorage.clear();
    const fetchMock = vi.fn(async () => jsonResponse([]));
    vi.stubGlobal("fetch", fetchMock);
    render(<ProviderSettings />);

    expect(await screen.findByLabelText("管理员访问令牌")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("管理员访问令牌"), "p1-token");
    await userEvent.click(screen.getByRole("button", { name: "使用令牌" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/api/admin/providers", {
        headers: { authorization: "Bearer p1-token" },
      });
    });
  });
});

import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { FakeWebSocket } from "./test/fakeWebSocket";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function stubApi(config: unknown, sessions: unknown = []): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/api/auth/config")) {
        return jsonResponse(config);
      }
      if (url.includes("/api/sessions")) {
        return jsonResponse(sessions);
      }
      return jsonResponse({}, 404);
    }),
  );
}

const originalLocation = window.location;

function stubLocation(): { reload: ReturnType<typeof vi.fn> } {
  const reload = vi.fn();
  Object.defineProperty(window, "location", {
    configurable: true,
    writable: true,
    value: {
      assign: vi.fn(),
      replace: vi.fn(),
      reload,
      origin: "http://localhost:3000",
      pathname: "/",
      search: window.location.search,
      hash: "",
      href: "http://localhost:3000/",
      protocol: "http:",
      host: "localhost:3000",
      hostname: "localhost",
      port: "3000",
    },
  });
  return { reload };
}

describe("App", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    window.history.replaceState({}, "", "/");
    Object.defineProperty(window, "location", {
      configurable: true,
      writable: true,
      value: originalLocation,
    });
  });

  it("explains how to open a session when token auth is active and the URL has no token", async () => {
    window.history.replaceState({}, "", "/");
    stubApi({ mode: "token" });

    render(<App />);

    expect(await screen.findByText(/尚未指定会话/)).toBeInTheDocument();
  });

  it("offers OIDC login when no access token is stored", async () => {
    window.history.replaceState({}, "", "/");
    stubApi({ mode: "oidc", issuer: "https://idp.test", client_id: "web" });

    render(<App />);

    expect(await screen.findByRole("button", { name: "企业账号登录" })).toBeInTheDocument();
  });

  it("offers session creation after login", async () => {
    window.history.replaceState({}, "", "/");
    window.sessionStorage.setItem(
      "cloud-agents.oidc.tokens",
      JSON.stringify({ accessToken: "access-1", expiresAt: Date.now() + 60_000 }),
    );
    stubApi({ mode: "oidc", issuer: "https://idp.test", client_id: "web" });

    render(<App />);

    expect(await screen.findByRole("button", { name: "新建会话" })).toBeInTheDocument();
  });

  it("surfaces auth config failures and retries through a reload", async () => {
    window.history.replaceState({}, "", "/");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({}, 503)),
    );

    render(<App />);

    expect(await screen.findByRole("alert")).toHaveTextContent("认证配置获取失败：503");
    const { reload } = stubLocation();
    screen.getByRole("button", { name: "重试" }).click();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("ignores incomplete session links", async () => {
    window.history.replaceState({}, "", "/?session=s1");
    stubApi({ mode: "token" });

    render(<App />);

    expect(await screen.findByText(/尚未指定会话/)).toBeInTheDocument();
  });

  it("completes the OIDC callback before rendering the workspace", async () => {
    window.history.replaceState({}, "", "/?code=code-1&state=state-1");
    window.sessionStorage.setItem(
      "cloud-agents.oidc.pkce",
      JSON.stringify({ verifier: "verifier-1", state: "state-1" }),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url.includes("/api/auth/config")) {
          return jsonResponse({
            mode: "oidc",
            client_id: "web",
            token_endpoint: "https://idp.test/token",
          });
        }
        if (url === "https://idp.test/token") {
          return jsonResponse({ access_token: "access-cb", expires_in: 60 });
        }
        if (url.includes("/api/sessions")) {
          return jsonResponse([]);
        }
        return jsonResponse({}, 404);
      }),
    );

    render(<App />);

    expect(await screen.findByRole("button", { name: "新建会话" })).toBeInTheDocument();
    expect(window.sessionStorage.getItem("cloud-agents.oidc.tokens")).toContain("access-cb");
  });

  describe("with session parameters", () => {
    beforeEach(() => {
      FakeWebSocket.reset();
      vi.stubGlobal("WebSocket", FakeWebSocket);
    });

    it("opens the session websocket and renders the chat shell", () => {
      window.history.replaceState({}, "", "/?session=s1&token=t1&ws=ws://cp:8000");

      render(<App />);

      expect(screen.getByText("Cloud Agents")).toBeInTheDocument();
      expect(screen.getByText("连接中")).toBeInTheDocument();
      expect(FakeWebSocket.instances[0]?.url).toBe("ws://cp:8000/ws/session/s1?token=t1");
    });

    it("appends the OIDC access token to the websocket url", async () => {
      window.sessionStorage.setItem(
        "cloud-agents.oidc.tokens",
        JSON.stringify({ accessToken: "access-1", expiresAt: Date.now() + 60_000 }),
      );
      window.history.replaceState({}, "", "/?session=s1&token=t1&ws=ws://cp:8000");

      render(<App />);

      await waitFor(() => {
        expect(FakeWebSocket.instances[0]?.url).toContain("access_token=access-1");
      });
    });

    it("shows the connecting placeholder and closes the socket on unmount", () => {
      window.history.replaceState({}, "", "/?session=s1&token=t1&ws=ws://cp:8000");

      const view = render(<App />);

      expect(screen.getByText("正在连接云端会话…")).toBeInTheDocument();
      view.unmount();
      expect(FakeWebSocket.instances[0]?.readyState).toBe(FakeWebSocket.CLOSED);
    });
  });
});

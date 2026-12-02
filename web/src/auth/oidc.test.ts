import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  base64Url,
  beginLogin,
  clearAccessToken,
  completeLogin,
  getAccessToken,
  loadAuthConfig,
  pkceChallenge,
  redirectUri,
} from "./oidc";

const CONFIG = {
  mode: "oidc" as const,
  client_id: "web",
  authorization_endpoint: "https://idp.test/authorize",
  token_endpoint: "https://idp.test/token",
};

const originalLocation = window.location;

function stubLocation(): { assign: ReturnType<typeof vi.fn> } {
  const assign = vi.fn();
  Object.defineProperty(window, "location", {
    configurable: true,
    writable: true,
    value: {
      assign,
      replace: vi.fn(),
      reload: vi.fn(),
      origin: "http://localhost:3000",
      pathname: "/workspace",
      search: "",
      hash: "",
      href: "http://localhost:3000/workspace",
      protocol: "http:",
      host: "localhost:3000",
      hostname: "localhost",
      port: "3000",
    },
  });
  return { assign };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("oidc", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  afterEach(() => {
    Object.defineProperty(window, "location", {
      configurable: true,
      writable: true,
      value: originalLocation,
    });
    vi.unstubAllGlobals();
  });

  it("loads the auth config from the control plane", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ mode: "oidc", client_id: "web" })),
    );

    await expect(loadAuthConfig()).resolves.toMatchObject({ mode: "oidc", client_id: "web" });
  });

  it("rejects when the auth config endpoint fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({}, 503)),
    );

    await expect(loadAuthConfig()).rejects.toThrow("认证配置获取失败：503");
  });

  it("reads only unexpired access tokens", () => {
    expect(getAccessToken()).toBeNull();

    window.sessionStorage.setItem(
      "cloud-agents.oidc.tokens",
      JSON.stringify({ accessToken: "old", expiresAt: Date.now() - 1 }),
    );
    expect(getAccessToken()).toBeNull();

    window.sessionStorage.setItem("cloud-agents.oidc.tokens", "{broken");
    expect(getAccessToken()).toBeNull();
  });

  it("clears the stored access token", () => {
    window.sessionStorage.setItem(
      "cloud-agents.oidc.tokens",
      JSON.stringify({ accessToken: "access-1", expiresAt: Date.now() + 60_000 }),
    );

    clearAccessToken();

    expect(getAccessToken()).toBeNull();
  });

  it("derives the redirect uri from the current page", () => {
    stubLocation();

    expect(redirectUri()).toBe("http://localhost:3000/workspace");
  });

  it("rejects an incomplete login config", async () => {
    await expect(beginLogin({ mode: "oidc" })).rejects.toThrow("OIDC 配置不完整");
  });

  it("stores the PKCE state and redirects to the authorization endpoint", async () => {
    const { assign } = stubLocation();

    await beginLogin({ ...CONFIG, scope: "openid" });

    const target = new URL(String(assign.mock.calls[0]?.[0]));
    expect(target.origin).toBe("https://idp.test");
    expect(target.searchParams.get("response_type")).toBe("code");
    expect(target.searchParams.get("client_id")).toBe("web");
    expect(target.searchParams.get("scope")).toBe("openid");
    expect(target.searchParams.get("redirect_uri")).toBe("http://localhost:3000/workspace");
    expect(target.searchParams.get("code_challenge_method")).toBe("S256");
    expect(target.searchParams.get("code_challenge")).not.toBeNull();
    const pending = JSON.parse(window.sessionStorage.getItem("cloud-agents.oidc.pkce") ?? "{}");
    expect(pending.state).toBe(target.searchParams.get("state"));
    expect(typeof pending.verifier).toBe("string");
  });

  it("rejects an incomplete token exchange config", async () => {
    await expect(completeLogin({ mode: "oidc" }, "?code=code-1&state=state-1")).rejects.toThrow(
      "OIDC 配置不完整",
    );
  });

  it("rejects a callback without stored PKCE state", async () => {
    await expect(completeLogin(CONFIG, "?code=code-1&state=state-1")).rejects.toThrow("state");

    window.sessionStorage.setItem("cloud-agents.oidc.pkce", "{broken");
    await expect(completeLogin(CONFIG, "?code=code-1&state=state-1")).rejects.toThrow("state");
  });

  it("rejects a failed token response", async () => {
    window.sessionStorage.setItem(
      "cloud-agents.oidc.pkce",
      JSON.stringify({ verifier: "verifier-1", state: "state-1" }),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({}, 400)),
    );

    await expect(completeLogin(CONFIG, "?code=code-1&state=state-1")).rejects.toThrow(
      "登录失败：400",
    );
  });

  it("rejects a token response without an access token", async () => {
    window.sessionStorage.setItem(
      "cloud-agents.oidc.pkce",
      JSON.stringify({ verifier: "verifier-1", state: "state-1" }),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ expires_in: 60 })),
    );

    await expect(completeLogin(CONFIG, "?code=code-1&state=state-1")).rejects.toThrow(
      "access_token",
    );
  });

  it("falls back to the default lifetime when expires_in is missing", async () => {
    const { assign } = stubLocation();
    window.sessionStorage.setItem(
      "cloud-agents.oidc.pkce",
      JSON.stringify({ verifier: "verifier-1", state: "state-1" }),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ access_token: "access-2" })),
    );

    await expect(completeLogin(CONFIG, "?code=code-1&state=state-1")).resolves.toBe(true);

    expect(getAccessToken()).toBe("access-2");
    expect(window.sessionStorage.getItem("cloud-agents.oidc.pkce")).toBeNull();
    expect(assign).not.toHaveBeenCalled();
  });

  it("derives the RFC 7636 S256 challenge", async () => {
    const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
    expect(await pkceChallenge(verifier)).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });

  it("base64url encodes without padding", () => {
    expect(base64Url(new Uint8Array([251, 255, 190]))).toBe("-_--");
  });

  it("exchanges the code and stores the access token", async () => {
    window.sessionStorage.setItem(
      "cloud-agents.oidc.pkce",
      JSON.stringify({ verifier: "verifier-1", state: "state-1" }),
    );
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ access_token: "access-1", expires_in: 300 }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const handled = await completeLogin(CONFIG, "?code=code-1&state=state-1");

    expect(handled).toBe(true);
    expect(getAccessToken()).toBe("access-1");
    const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(call[0]).toBe("https://idp.test/token");
    const body = String(call[1].body);
    expect(body).toContain("code_verifier=verifier-1");
    expect(body).toContain("code=code-1");
  });

  it("returns false when there is no callback code", async () => {
    expect(await completeLogin(CONFIG, "?session=s1&token=t1")).toBe(false);
  });

  it("rejects a mismatched state", async () => {
    window.sessionStorage.setItem(
      "cloud-agents.oidc.pkce",
      JSON.stringify({ verifier: "verifier-1", state: "state-1" }),
    );
    await expect(completeLogin(CONFIG, "?code=code-1&state=other")).rejects.toThrow("state");
  });
});

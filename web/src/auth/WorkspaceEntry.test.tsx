import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  type CloudSession,
  createCloudSession,
  listCloudSessions,
  resumeCloudSession,
} from "../api/sessions";
import { rememberSessionToken } from "../state/tokenStore";
import { beginLogin, clearAccessToken, getAccessToken } from "./oidc";
import { WorkspaceEntry } from "./WorkspaceEntry";

vi.mock("./oidc", () => ({
  getAccessToken: vi.fn(),
  beginLogin: vi.fn(),
  clearAccessToken: vi.fn(),
}));

vi.mock("../api/sessions", () => {
  class MockApiError extends Error {
    readonly status: number;

    constructor(status: number, message: string) {
      super(message);
      this.name = "ApiError";
      this.status = status;
    }
  }
  return {
    ApiError: MockApiError,
    listCloudSessions: vi.fn(),
    createCloudSession: vi.fn(),
    resumeCloudSession: vi.fn(),
  };
});

const CONFIG = { mode: "oidc" as const, issuer: "https://idp.test", client_id: "web" };

const mockedGetAccessToken = vi.mocked(getAccessToken);
const mockedBeginLogin = vi.mocked(beginLogin);
const mockedClearAccessToken = vi.mocked(clearAccessToken);
const mockedList = vi.mocked(listCloudSessions);
const mockedCreate = vi.mocked(createCloudSession);
const mockedResume = vi.mocked(resumeCloudSession);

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
      pathname: "/",
      search: "",
      hash: "",
      href: "http://localhost:3000/",
      protocol: "http:",
      host: "localhost:3000",
      hostname: "localhost",
      port: "3000",
    },
  });
  return { assign };
}

function session(overrides: Partial<CloudSession> = {}): CloudSession {
  return {
    session_id: "s1",
    status: "running",
    created_at: "2026-11-20T10:00:00Z",
    ended_at: null,
    archived_at: null,
    ...overrides,
  };
}

describe("WorkspaceEntry", () => {
  let assign: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
    mockedGetAccessToken.mockReturnValue("access-1");
    mockedList.mockResolvedValue([]);
    ({ assign } = stubLocation());
  });

  afterEach(() => {
    Object.defineProperty(window, "location", {
      configurable: true,
      writable: true,
      value: originalLocation,
    });
  });

  it("explains how to open a session in token mode", () => {
    render(<WorkspaceEntry config={{ mode: "token" }} />);

    expect(screen.getByText(/尚未指定会话/)).toBeInTheDocument();
  });

  it("offers OIDC login and starts the authorization flow", async () => {
    mockedGetAccessToken.mockReturnValue(null);
    mockedBeginLogin.mockResolvedValue();
    render(<WorkspaceEntry config={CONFIG} />);

    fireEvent.click(screen.getByRole("button", { name: "企业账号登录" }));

    await waitFor(() => {
      expect(mockedBeginLogin).toHaveBeenCalledWith(CONFIG);
    });
  });

  it("reports login failures", async () => {
    mockedGetAccessToken.mockReturnValue(null);
    mockedBeginLogin.mockRejectedValue(new Error("OIDC 配置不完整"));
    render(<WorkspaceEntry config={CONFIG} />);

    fireEvent.click(screen.getByRole("button", { name: "企业账号登录" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("OIDC 配置不完整");
  });

  it("stringifies non-error login failures", async () => {
    mockedGetAccessToken.mockReturnValue(null);
    mockedBeginLogin.mockRejectedValue("boom");
    render(<WorkspaceEntry config={CONFIG} />);

    fireEvent.click(screen.getByRole("button", { name: "企业账号登录" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("boom");
  });

  it("renders the session list with status badges and stats", async () => {
    mockedList.mockResolvedValue([
      session({ session_id: "s-run", status: "running" }),
      session({ session_id: "s-idle", status: "idle" }),
      session({ session_id: "s-done", status: "ended" }),
      session({
        session_id: "s-archived",
        status: "idle",
        archived_at: "2026-11-21T00:00:00Z",
      }),
      session({ session_id: "s-created", status: "creating" }),
    ]);

    render(<WorkspaceEntry config={CONFIG} />);

    expect(await screen.findByText("云端任务")).toBeInTheDocument();
    expect(screen.getByText("s-archived")).toBeInTheDocument();
    expect(screen.getByText("已归档")).toBeInTheDocument();
    expect(screen.getAllByText("已休眠").length).toBeGreaterThan(1);
    expect(screen.getByText("创建中")).toBeInTheDocument();
  });

  it("shows a loading state while sessions are fetched", async () => {
    let resolveList: (value: CloudSession[]) => void = () => undefined;
    mockedList.mockReturnValue(
      new Promise<CloudSession[]>((resolve) => {
        resolveList = resolve;
      }),
    );

    render(<WorkspaceEntry config={CONFIG} />);

    expect(screen.getByText("正在加载会话…")).toBeInTheDocument();
    resolveList([]);
    expect(await screen.findByText(/暂无会话/)).toBeInTheDocument();
  });

  it("shows an empty state without sessions", async () => {
    render(<WorkspaceEntry config={CONFIG} />);

    expect(await screen.findByText(/暂无会话/)).toBeInTheDocument();
  });

  it("clears the access token when the session list returns 401", async () => {
    mockedList.mockRejectedValue(new ApiError(401, "unauthorized"));

    render(<WorkspaceEntry config={CONFIG} />);

    expect(await screen.findByText("登录已失效，请重新登录")).toBeInTheDocument();
    expect(mockedClearAccessToken).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "企业账号登录" })).toBeInTheDocument();
  });

  it("renders API error details and string errors", async () => {
    mockedList.mockRejectedValue(new ApiError(500, "服务器错误"));
    const first = render(<WorkspaceEntry config={CONFIG} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("服务器错误");
    first.unmount();

    mockedList.mockRejectedValue("boom");
    render(<WorkspaceEntry config={CONFIG} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("boom");
  });

  it("keeps raw timestamps that cannot be parsed", async () => {
    mockedList.mockResolvedValue([session({ session_id: "s-bad", created_at: "not-a-date" })]);

    render(<WorkspaceEntry config={CONFIG} />);

    expect(await screen.findByText("not-a-date")).toBeInTheDocument();
  });

  it("creates a session and navigates to it", async () => {
    mockedCreate.mockResolvedValue({ session_id: "s9", session_token: "tok9" });

    render(<WorkspaceEntry config={CONFIG} />);
    fireEvent.click(await screen.findByRole("button", { name: "新建会话" }));

    await waitFor(() => {
      expect(assign).toHaveBeenCalledWith("/?session=s9&token=tok9");
    });
  });

  it("reports session creation failures and re-enables the button", async () => {
    mockedCreate.mockRejectedValue(new Error("创建会话失败：500"));

    render(<WorkspaceEntry config={CONFIG} />);
    fireEvent.click(await screen.findByRole("button", { name: "新建会话" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("创建会话失败：500");
    expect(screen.getByRole("button", { name: "新建会话" })).toBeEnabled();
  });

  it("opens a running session with the remembered token", async () => {
    rememberSessionToken("s-run", "tok-run");
    mockedList.mockResolvedValue([session({ session_id: "s-run", status: "running" })]);

    render(<WorkspaceEntry config={CONFIG} />);
    fireEvent.click(await screen.findByRole("button", { name: "打开" }));

    expect(assign).toHaveBeenCalledWith("/?session=s-run&token=tok-run");
  });

  it("resumes an idle session and navigates with the new token", async () => {
    mockedList.mockResolvedValue([session({ session_id: "s-idle", status: "idle" })]);
    mockedResume.mockResolvedValue({ session_id: "s-idle", session_token: "tok-new" });

    render(<WorkspaceEntry config={CONFIG} />);
    fireEvent.click(await screen.findByRole("button", { name: "恢复并打开" }));

    await waitFor(() => {
      expect(assign).toHaveBeenCalledWith("/?session=s-idle&token=tok-new");
    });
    expect(mockedResume).toHaveBeenCalledWith("access-1", "s-idle");
  });

  it("reports resume failures", async () => {
    mockedList.mockResolvedValue([session({ session_id: "s-idle", status: "idle" })]);
    mockedResume.mockRejectedValue(new Error("恢复会话失败：409"));

    render(<WorkspaceEntry config={CONFIG} />);
    fireEvent.click(await screen.findByRole("button", { name: "恢复并打开" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("恢复会话失败：409");
    expect(screen.getByRole("button", { name: "恢复并打开" })).toBeEnabled();
  });

  it("disables opening ended sessions", async () => {
    mockedList.mockResolvedValue([session({ session_id: "s-done", status: "ended" })]);

    render(<WorkspaceEntry config={CONFIG} />);

    expect(await screen.findByRole("button", { name: "打开" })).toBeDisabled();
  });

  it("refreshes the list and supports logging out", async () => {
    render(<WorkspaceEntry config={CONFIG} />);
    expect(await screen.findByText("云端任务")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "刷新" }));
    await waitFor(() => {
      expect(mockedList).toHaveBeenCalledTimes(2);
    });

    fireEvent.click(screen.getByRole("button", { name: "退出登录" }));
    expect(mockedClearAccessToken).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "企业账号登录" })).toBeInTheDocument();
  });
});

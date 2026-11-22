import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Composer } from "./Composer";

type ComposerProps = ComponentProps<typeof Composer>;

function makeProps(overrides: Partial<ComposerProps> = {}): ComposerProps {
  return {
    draft: "",
    status: "open",
    turnId: null,
    sessionId: "s1",
    token: "t1",
    httpOrigin: "http://cp:8000",
    approvalPolicy: "on-request",
    model: "",
    models: [],
    modelsLoading: false,
    modelsError: null,
    onDraftChange: vi.fn(),
    onSend: vi.fn(async () => undefined),
    onApprovalPolicyChange: vi.fn(),
    onModelChange: vi.fn(),
    onLoadModels: vi.fn(),
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function addFile(container: HTMLElement, name: string, type: string): void {
  const input = container.querySelector<HTMLInputElement>('input[type="file"]');
  if (input === null) {
    throw new Error("未找到附件输入");
  }
  fireEvent.change(input, {
    target: { files: [new File(["content"], name, { type })] },
  });
}

describe("Composer approval policy", () => {
  it("asks for confirmation before enabling full access", async () => {
    const props = makeProps();
    render(<Composer {...props} />);

    await userEvent.click(screen.getByRole("button", { name: "审批策略" }));
    await userEvent.click(screen.getByRole("menuitem", { name: /完全访问权限/ }));
    expect(screen.getByRole("dialog", { name: "确认完全访问" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(props.onApprovalPolicyChange).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "审批策略" }));
    await userEvent.click(screen.getByRole("menuitem", { name: /完全访问权限/ }));
    await userEvent.click(screen.getByRole("button", { name: "启用完全访问" }));

    expect(props.onApprovalPolicyChange).toHaveBeenCalledWith("never");
  });

  it("switches back to request approval without confirmation", async () => {
    const props = makeProps({ approvalPolicy: "never" });
    render(<Composer {...props} />);

    await userEvent.click(screen.getByRole("button", { name: "审批策略" }));
    await userEvent.click(screen.getByRole("menuitem", { name: /请求批准/ }));

    expect(props.onApprovalPolicyChange).toHaveBeenCalledWith("on-request");
  });
});

describe("Composer model selection", () => {
  it("lists native models and supports a custom model id", async () => {
    const props = makeProps({
      models: [
        {
          model: "model-a",
          displayName: "Model A",
          description: "fast",
          isDefault: true,
        },
      ],
    });
    render(<Composer {...props} />);

    await userEvent.click(screen.getByRole("button", { name: "选择模型" }));
    expect(props.onLoadModels).toHaveBeenCalled();
    await userEvent.click(screen.getByRole("menuitem", { name: /Model A/ }));
    expect(props.onModelChange).toHaveBeenCalledWith("model-a");

    await userEvent.click(screen.getByRole("button", { name: "选择模型" }));
    await userEvent.type(screen.getByLabelText("自定义模型 ID"), "my/custom-model");
    await userEvent.click(screen.getByRole("button", { name: "使用" }));

    expect(props.onModelChange).toHaveBeenLastCalledWith("my/custom-model");
  });
});

describe("Composer attachments", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("uploads attachments and passes them to send", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        path: "/workspace/.cloud-agents/uploads/u/notes.txt",
        name: "notes.txt",
        size: 7,
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const props = makeProps({ draft: "看一下附件" });
    const { container } = render(<Composer {...props} />);

    addFile(container, "notes.txt", "text/plain");
    expect(screen.getByText("notes.txt")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "发送" }));

    await waitFor(() => {
      expect(props.onSend).toHaveBeenCalledWith("看一下附件", [
        {
          kind: "file",
          name: "notes.txt",
          path: "/workspace/.cloud-agents/uploads/u/notes.txt",
        },
      ]);
    });
    const [url] = fetchMock.mock.calls[0] as unknown as [string];
    expect(url).toContain("/api/sessions/s1/uploads?token=t1");
  });

  it("keeps the attachment and reports upload failures", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ detail: "文件超过上传上限" }, 413)),
    );
    const props = makeProps({ draft: "发送这个" });
    const { container } = render(<Composer {...props} />);

    addFile(container, "big.bin", "application/octet-stream");
    await userEvent.click(screen.getByRole("button", { name: "发送" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("文件超过上传上限");
    expect(screen.getByText("big.bin")).toBeInTheDocument();
    expect(props.onSend).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: /移除附件 big.bin/ }));
    expect(screen.queryByText("big.bin")).not.toBeInTheDocument();
  });

  it("does not show the keyboard shortcut hint", () => {
    render(<Composer {...makeProps()} />);

    expect(screen.queryByText(/Shift\+Enter/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "发送" })).toBeDisabled();
  });
});

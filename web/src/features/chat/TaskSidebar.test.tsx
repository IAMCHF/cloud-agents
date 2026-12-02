import { fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import type { ThreadSummary } from "../../state/session";
import { TaskSidebar } from "./TaskSidebar";

const THREADS: ThreadSummary[] = [
  { id: "thr_alpha", name: "登录修复", preview: "修复登录失败", updatedAt: 1_700_000_000 },
  { id: "thr_beta", name: null, preview: "无标题预览", updatedAt: 0 },
  { id: "thr_gamma", name: null, preview: "", updatedAt: Number.NaN },
];

function renderSidebar(overrides: Partial<ComponentProps<typeof TaskSidebar>> = {}) {
  const props: ComponentProps<typeof TaskSidebar> = {
    threads: THREADS,
    activeThreadId: "thr_alpha",
    status: "open",
    sessionShort: "abcd1234",
    onSelect: vi.fn(),
    onNewTask: vi.fn(),
    ...overrides,
  };
  const view = render(<TaskSidebar {...props} />);
  return { props, view };
}

describe("TaskSidebar", () => {
  it("labels threads by name, preview or id and shows the session suffix", () => {
    renderSidebar();

    expect(screen.getByText("登录修复")).toBeInTheDocument();
    expect(screen.getByText("无标题预览")).toBeInTheDocument();
    expect(screen.getByText("thr_gamma")).toBeInTheDocument();
    expect(screen.getByText("会话 abcd1234")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
  });

  it("falls back to the unconnected label without a session", () => {
    renderSidebar({ sessionShort: null });

    expect(screen.getByText("未连接会话")).toBeInTheDocument();
  });

  it("filters threads by keyword and reports no matches", () => {
    renderSidebar();
    const search = screen.getByLabelText("搜索任务");

    fireEvent.change(search, { target: { value: "登录" } });
    expect(screen.getByText("登录修复")).toBeInTheDocument();
    expect(screen.queryByText("无标题预览")).not.toBeInTheDocument();

    fireEvent.change(search, { target: { value: "zzz" } });
    expect(screen.getByText("没有匹配的任务")).toBeInTheDocument();

    fireEvent.change(search, { target: { value: "  " } });
    expect(screen.getByText("无标题预览")).toBeInTheDocument();
  });

  it("shows the empty state before any thread exists", () => {
    renderSidebar({ threads: [] });

    expect(screen.getByText("暂无历史任务")).toBeInTheDocument();
  });

  it("forwards clicks on new task and thread rows", () => {
    const { props } = renderSidebar();

    fireEvent.click(screen.getByRole("button", { name: "新建线程" }));
    expect(props.onNewTask).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText("无标题预览"));
    expect(props.onSelect).toHaveBeenCalledWith("thr_beta");
  });

  it("marks the active thread by connection status", () => {
    const open = renderSidebar({ activeThreadId: "thr_alpha", status: "open" });
    expect(open.view.container.querySelector(".bg-success")).not.toBeNull();

    open.view.unmount();
    const closed = renderSidebar({ activeThreadId: "thr_alpha", status: "closed" });
    expect(closed.view.container.querySelector(".bg-warning")).not.toBeNull();
  });
});

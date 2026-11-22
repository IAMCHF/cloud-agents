/** 左侧图标栏：品牌、新建任务、任务列表开关与设置。 */

import { MessageSquarePlus, PanelLeft, PanelRight, Settings, Sparkles } from "lucide-react";
import type { ReactNode } from "react";

export function NavRail({
  sidebarVisible,
  inspectorVisible,
  onNewTask,
  onToggleSidebar,
  onToggleInspector,
  onOpenSettings,
}: {
  sidebarVisible: boolean;
  inspectorVisible: boolean;
  onNewTask: () => void;
  onToggleSidebar: () => void;
  onToggleInspector: () => void;
  onOpenSettings: () => void;
}) {
  return (
    <nav
      aria-label="工作台导航"
      className="hidden w-14 shrink-0 flex-col items-center gap-1 border-r border-border bg-background py-3 lg:flex"
    >
      <span
        className="mb-2 flex size-9 items-center justify-center rounded-xl bg-accent/15 text-accent"
        title="Cloud Agents"
      >
        <Sparkles size={17} aria-hidden="true" />
      </span>
      <RailButton label="切换任务列表" active={sidebarVisible} onClick={onToggleSidebar}>
        <PanelLeft size={16} aria-hidden="true" />
      </RailButton>
      <RailButton label="新建任务" onClick={onNewTask}>
        <MessageSquarePlus size={16} aria-hidden="true" />
      </RailButton>
      <RailButton label="切换检查器" active={inspectorVisible} onClick={onToggleInspector}>
        <PanelRight size={16} aria-hidden="true" />
      </RailButton>
      <div className="mt-auto">
        <RailButton label="打开设置面板" onClick={onOpenSettings}>
          <Settings size={16} aria-hidden="true" />
        </RailButton>
      </div>
    </nav>
  );
}

function RailButton({
  label,
  active = false,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`flex size-9 items-center justify-center rounded-xl ${
        active
          ? "bg-surface-raised text-foreground"
          : "text-muted hover:bg-surface-raised/60 hover:text-foreground"
      }`}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/** 右侧检查器：变更 / 终端 / 文件 / 预览。 */

import { FileCode2, MonitorPlay, TerminalSquare } from "lucide-react";
import { PreviewPanel } from "../preview/PreviewPanel";
import { FilePanel } from "../terminal/FilePanel";
import { TerminalPanel } from "../terminal/TerminalPanel";
import { ChangesPanel } from "./ChangesPanel";

export type InspectorPanel = "diff" | "terminal" | "files" | "preview";

const TABS: Array<{ id: InspectorPanel; label: string; icon: typeof FileCode2 }> = [
  { id: "diff", label: "Diff", icon: FileCode2 },
  { id: "terminal", label: "终端", icon: TerminalSquare },
  { id: "preview", label: "预览", icon: MonitorPlay },
];

export function Inspector({
  panel,
  turnId,
  diff,
  sessionId,
  token,
  wsOrigin,
  httpOrigin,
  onPanelChange,
}: {
  panel: InspectorPanel;
  turnId: string | null;
  diff: string;
  sessionId?: string | undefined;
  token?: string | undefined;
  wsOrigin?: string | undefined;
  httpOrigin?: string | undefined;
  onPanelChange: (panel: InspectorPanel) => void;
}) {
  return (
    <aside className="hidden w-[42%] min-w-[360px] max-w-[640px] shrink-0 flex-col border-l border-border bg-surface/20 lg:flex">
      <div className="flex items-center gap-1 border-b border-border px-3 py-2 text-xs">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              className={`flex items-center gap-1.5 rounded-md px-2 py-1 ${
                panel === tab.id
                  ? "bg-surface-raised text-foreground"
                  : "text-muted hover:bg-surface-raised/60 hover:text-foreground"
              }`}
              onClick={() => {
                onPanelChange(tab.id);
              }}
            >
              <Icon size={12} aria-hidden="true" />
              {tab.label}
            </button>
          );
        })}
        <button
          type="button"
          className={`flex items-center gap-1.5 rounded-md px-2 py-1 ${
            panel === "files"
              ? "bg-surface-raised text-foreground"
              : "text-muted hover:bg-surface-raised/60 hover:text-foreground"
          }`}
          onClick={() => {
            onPanelChange("files");
          }}
        >
          文件
        </button>
        <span className="ml-auto text-[10px] text-muted">
          {turnId === null ? "上一轮" : "本轮"}
        </span>
      </div>
      <div className="min-h-0 flex-1">
        {panel === "diff" ? (
          <ChangesPanel diff={diff} />
        ) : panel === "terminal" ? (
          sessionId !== undefined && token !== undefined && wsOrigin !== undefined ? (
            <TerminalPanel sessionId={sessionId} token={token} wsOrigin={wsOrigin} />
          ) : (
            <p className="p-4 text-xs text-muted">会话未连接，终端不可用。</p>
          )
        ) : panel === "files" ? (
          sessionId !== undefined && token !== undefined && httpOrigin !== undefined ? (
            <FilePanel sessionId={sessionId} token={token} httpOrigin={httpOrigin} />
          ) : (
            <p className="p-4 text-xs text-muted">会话未连接，文件树不可用。</p>
          )
        ) : sessionId !== undefined && token !== undefined && httpOrigin !== undefined ? (
          <PreviewPanel sessionId={sessionId} token={token} httpOrigin={httpOrigin} />
        ) : (
          <p className="p-4 text-xs text-muted">会话未连接，预览不可用。</p>
        )}
      </div>
    </aside>
  );
}

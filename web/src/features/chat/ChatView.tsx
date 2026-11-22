import type { PointerEvent as ReactPointerEvent } from "react";
import { useEffect, useMemo, useState } from "react";
import { useStore } from "zustand";
import { listSessionModels } from "../../api/providers";
import type { ComposerAttachment, ModelOption, SessionStore } from "../../state/session";
import { SettingsDialog } from "../settings/SettingsDialog";
import { Composer } from "./Composer";
import { Inspector, type InspectorPanel } from "./Inspector";
import { NavRail } from "./NavRail";
import { TaskHeader } from "./TaskHeader";
import { TaskSidebar } from "./TaskSidebar";
import { Timeline } from "./Timeline";

const MIN_INSPECTOR_WIDTH = 360;
const MAX_INSPECTOR_WIDTH = 760;

export function ChatView({
  store,
  sessionId,
  token,
  wsOrigin,
  httpOrigin,
}: {
  store: SessionStore;
  sessionId?: string;
  token?: string;
  wsOrigin?: string;
  httpOrigin?: string;
}) {
  const status = useStore(store, (state) => state.status);
  const items = useStore(store, (state) => state.items);
  const approvals = useStore(store, (state) => state.approvals);
  const error = useStore(store, (state) => state.error);
  const turnId = useStore(store, (state) => state.turnId);
  const threads = useStore(store, (state) => state.threads);
  const threadId = useStore(store, (state) => state.threadId);
  const plan = useStore(store, (state) => state.plan);
  const diff = useStore(store, (state) => state.diff);
  const approvalPolicy = useStore(store, (state) => state.approvalPolicy);
  const model = useStore(store, (state) => state.model);
  const models = useStore(store, (state) => state.models);
  const modelsLoading = useStore(store, (state) => state.modelsLoading);
  const modelsError = useStore(store, (state) => state.modelsError);
  const [draft, setDraft] = useState("");
  const [panel, setPanel] = useState<InspectorPanel>("diff");
  const [sidebarVisible, setSidebarVisible] = useState(true);
  const [mobileSidebar, setMobileSidebar] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [inspectorWidth, setInspectorWidth] = useState(480);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [providerModels, setProviderModels] = useState<ModelOption[]>([]);
  const [modelsVersion, setModelsVersion] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: 供应商保存后通过 modelsVersion 主动刷新目录
  useEffect(() => {
    if (sessionId === undefined || token === undefined || httpOrigin === undefined) {
      return;
    }
    let cancelled = false;
    void listSessionModels({ token, httpOrigin })
      .then((entries) => {
        if (cancelled) {
          return;
        }
        setProviderModels(
          entries.map((entry) => ({
            model: entry.model,
            displayName: entry.model,
            description: entry.provider_name,
            isDefault: false,
          })),
        );
      })
      .catch(() => {
        if (!cancelled) {
          setProviderModels([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [sessionId, token, httpOrigin, modelsVersion]);

  const mergedModels = useMemo(() => mergeModels(models, providerModels), [models, providerModels]);

  const submit = async (text: string, attachments: ComposerAttachment[]): Promise<void> => {
    await store.getState().send(text, attachments);
    setDraft("");
  };

  const selectThread = (id: string) => {
    setMobileSidebar(false);
    void store
      .getState()
      .resumeThread(id, true)
      .catch(() => undefined);
  };

  const newTask = () => {
    setMobileSidebar(false);
    void store
      .getState()
      .newThread(true)
      .catch(() => undefined);
  };

  const resizeStart = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = inspectorWidth;
    const onMove = (moveEvent: PointerEvent) => {
      const next = startWidth + (startX - moveEvent.clientX);
      setInspectorWidth(Math.min(MAX_INSPECTOR_WIDTH, Math.max(MIN_INSPECTOR_WIDTH, next)));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const activeThread = threads.find((thread) => thread.id === threadId);
  const threadLabel =
    activeThread === undefined ? "新任务" : (activeThread.name ?? activeThread.preview ?? "新任务");
  const sessionShort = sessionId === undefined ? null : sessionId.slice(0, 8);

  return (
    <div className="flex h-dvh bg-background text-foreground">
      <NavRail
        sidebarVisible={sidebarVisible}
        inspectorVisible={inspectorOpen}
        onNewTask={newTask}
        onToggleSidebar={() => {
          setSidebarVisible((visible) => !visible);
        }}
        onToggleInspector={() => {
          setInspectorOpen((visible) => !visible);
        }}
        onOpenSettings={() => {
          setSettingsOpen(true);
        }}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <TaskHeader
          status={status}
          turnId={turnId}
          threadLabel={threadLabel}
          sessionShort={sessionShort}
          onOpenSidebar={() => {
            setMobileSidebar(true);
          }}
          onNewTask={newTask}
          onOpenSettings={() => {
            setSettingsOpen(true);
          }}
        />
        <div className="flex min-h-0 flex-1">
          {sidebarVisible ? (
            <div className="hidden min-h-0 lg:flex">
              <TaskSidebar
                threads={threads}
                activeThreadId={threadId}
                status={status}
                sessionShort={sessionShort}
                onSelect={selectThread}
                onNewTask={newTask}
              />
            </div>
          ) : null}
          {mobileSidebar ? (
            <div className="fixed inset-0 z-40 flex lg:hidden">
              <button
                type="button"
                aria-label="关闭任务列表"
                className="absolute inset-0 bg-black/60"
                onClick={() => {
                  setMobileSidebar(false);
                }}
              />
              <div className="relative z-10 h-full">
                <TaskSidebar
                  threads={threads}
                  activeThreadId={threadId}
                  status={status}
                  sessionShort={sessionShort}
                  onSelect={selectThread}
                  onNewTask={newTask}
                />
              </div>
            </div>
          ) : null}
          <main className="flex min-w-0 flex-1 flex-col">
            <Timeline
              items={items}
              plan={plan}
              approvals={approvals}
              turnId={turnId}
              diff={diff}
              error={error}
              onDecide={(request, decision) => {
                store.getState().decide(request, decision);
              }}
              onOpenChanges={() => {
                setPanel("diff");
                setInspectorOpen(true);
              }}
              onSuggestion={(text) => {
                setDraft(text);
              }}
            />
            <Composer
              draft={draft}
              status={status}
              turnId={turnId}
              sessionId={sessionId}
              token={token}
              httpOrigin={httpOrigin}
              approvalPolicy={approvalPolicy}
              model={model}
              models={mergedModels}
              modelsLoading={modelsLoading}
              modelsError={modelsError}
              onDraftChange={setDraft}
              onSend={submit}
              onApprovalPolicyChange={(policy) => {
                store.getState().setApprovalPolicy(policy);
              }}
              onModelChange={(value) => {
                store.getState().setModel(value);
              }}
              onLoadModels={() => {
                void store.getState().loadModels();
              }}
            />
          </main>
          {inspectorOpen ? (
            <Inspector
              panel={panel}
              turnId={turnId}
              diff={diff}
              sessionId={sessionId}
              token={token}
              wsOrigin={wsOrigin}
              httpOrigin={httpOrigin}
              width={inspectorWidth}
              onPanelChange={setPanel}
              onClose={() => {
                setInspectorOpen(false);
              }}
              onResizeStart={resizeStart}
            />
          ) : null}
        </div>
      </div>
      <SettingsDialog
        open={settingsOpen}
        approvalPolicy={approvalPolicy}
        sessionId={sessionId}
        httpOrigin={httpOrigin}
        onClose={() => {
          setSettingsOpen(false);
        }}
        onApprovalPolicyChange={(policy) => {
          store.getState().setApprovalPolicy(policy);
        }}
        onProvidersChanged={() => {
          setModelsVersion((version) => version + 1);
        }}
      />
    </div>
  );
}

function mergeModels(native: ModelOption[], provided: ModelOption[]): ModelOption[] {
  const seen = new Set(native.map((option) => option.model));
  return [...native, ...provided.filter((option) => !seen.has(option.model))];
}

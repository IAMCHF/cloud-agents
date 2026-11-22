import { useState } from "react";
import { useStore } from "zustand";
import type { ComposerAttachment, SessionStore } from "../../state/session";
import { Composer } from "./Composer";
import { Inspector, type InspectorPanel } from "./Inspector";
import { TaskHeader } from "./TaskHeader";
import { TaskSidebar } from "./TaskSidebar";
import { Timeline } from "./Timeline";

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
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const submit = async (text: string, attachments: ComposerAttachment[]): Promise<void> => {
    await store.getState().send(text, attachments);
    setDraft("");
  };

  const selectThread = (id: string) => {
    setSidebarOpen(false);
    void store
      .getState()
      .resumeThread(id, true)
      .catch(() => undefined);
  };

  const newTask = () => {
    setSidebarOpen(false);
    void store
      .getState()
      .newThread(true)
      .catch(() => undefined);
  };

  const activeThread = threads.find((thread) => thread.id === threadId);
  const threadLabel =
    activeThread === undefined ? "新任务" : (activeThread.name ?? activeThread.preview ?? "新任务");
  const sessionShort = sessionId === undefined ? null : sessionId.slice(0, 8);

  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      <TaskHeader
        status={status}
        turnId={turnId}
        threadLabel={threadLabel}
        sessionShort={sessionShort}
        onOpenSidebar={() => {
          setSidebarOpen(true);
        }}
        onNewTask={newTask}
      />
      <div className="flex min-h-0 flex-1">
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
        {sidebarOpen ? (
          <div className="fixed inset-0 z-40 flex lg:hidden">
            <button
              type="button"
              aria-label="关闭任务列表"
              className="absolute inset-0 bg-black/60"
              onClick={() => {
                setSidebarOpen(false);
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
            models={models}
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
        <Inspector
          panel={panel}
          turnId={turnId}
          diff={diff}
          sessionId={sessionId}
          token={token}
          wsOrigin={wsOrigin}
          httpOrigin={httpOrigin}
          onPanelChange={setPanel}
        />
      </div>
    </div>
  );
}

/** 任务输入区：附件上传、审批策略、模型选择与发送。 */

import {
  ArrowUp,
  Check,
  ChevronDown,
  FileText,
  Image as ImageIcon,
  Loader2,
  Paperclip,
  ShieldCheck,
  ShieldOff,
  X,
} from "lucide-react";
import {
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  useRef,
  useState,
} from "react";
import { type UploadedAttachment, uploadAttachment } from "../../api/uploads";
import type { ApprovalPolicy, ComposerAttachment, ModelOption } from "../../state/session";

const MAX_ATTACHMENTS = 8;
const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;

interface AttachmentDraft {
  id: string;
  file: File;
  kind: "image" | "file";
  status: "pending" | "uploading" | "uploaded" | "error";
  uploaded?: UploadedAttachment | undefined;
  error?: string | undefined;
}

const APPROVAL_LABEL: Record<ApprovalPolicy, string> = {
  "on-request": "请求批准",
  never: "完全访问",
};

export function Composer({
  draft,
  status,
  turnId,
  sessionId,
  token,
  httpOrigin,
  approvalPolicy,
  model,
  models,
  modelsLoading,
  modelsError,
  onDraftChange,
  onSend,
  onApprovalPolicyChange,
  onModelChange,
  onLoadModels,
}: {
  draft: string;
  status: string;
  turnId: string | null;
  sessionId?: string | undefined;
  token?: string | undefined;
  httpOrigin?: string | undefined;
  approvalPolicy: ApprovalPolicy;
  model: string;
  models: ModelOption[];
  modelsLoading: boolean;
  modelsError: string | null;
  onDraftChange: (value: string) => void;
  onSend: (text: string, attachments: ComposerAttachment[]) => Promise<void>;
  onApprovalPolicyChange: (policy: ApprovalPolicy) => void;
  onModelChange: (model: string) => void;
  onLoadModels: () => void;
}) {
  const [attachments, setAttachments] = useState<AttachmentDraft[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [approvalOpen, setApprovalOpen] = useState(false);
  const [confirmNever, setConfirmNever] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [customModel, setCustomModel] = useState(model);
  const fileInput = useRef<HTMLInputElement>(null);

  const disabled =
    status !== "open" ||
    turnId !== null ||
    sending ||
    (draft.trim() === "" && attachments.length === 0);

  const addFiles = (files: FileList | File[]) => {
    const incoming = Array.from(files);
    setError(null);
    setAttachments((current) => {
      const next = [...current];
      for (const file of incoming) {
        if (next.length >= MAX_ATTACHMENTS) {
          setError(`最多添加 ${MAX_ATTACHMENTS} 个附件`);
          break;
        }
        if (file.size > MAX_ATTACHMENT_BYTES) {
          setError(`附件 ${file.name} 超过 20MiB 上限`);
          continue;
        }
        next.push({
          id: `${Date.now()}-${next.length}-${file.name}`,
          file,
          kind: file.type.startsWith("image/") ? "image" : "file",
          status: "pending",
        });
      }
      return next;
    });
  };

  const onFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    if (event.target.files !== null) {
      addFiles(event.target.files);
    }
    event.target.value = "";
  };

  const onDrop = (event: DragEvent<HTMLFieldSetElement>) => {
    event.preventDefault();
    setDragging(false);
    if (event.dataTransfer.files.length > 0) {
      addFiles(event.dataTransfer.files);
    }
  };

  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    if (event.clipboardData.files.length > 0) {
      event.preventDefault();
      addFiles(event.clipboardData.files);
    }
  };

  const removeAttachment = (id: string) => {
    setAttachments((current) => current.filter((item) => item.id !== id));
  };

  const uploadPending = async (): Promise<ComposerAttachment[]> => {
    if (attachments.length === 0) {
      return [];
    }
    if (sessionId === undefined || token === undefined) {
      throw new Error("会话未连接，无法上传附件");
    }
    let current = attachments;
    const uploaded: ComposerAttachment[] = [];
    for (let index = 0; index < current.length; index += 1) {
      const entry = current[index];
      if (entry === undefined) {
        continue;
      }
      if (entry.status === "uploaded" && entry.uploaded !== undefined) {
        uploaded.push(toComposerAttachment(entry));
        continue;
      }
      current = replaceAttachment(current, index, {
        ...entry,
        status: "uploading",
        error: undefined,
      });
      setAttachments(current);
      try {
        const result = await uploadAttachment({
          sessionId,
          token,
          httpOrigin,
          file: entry.file,
        });
        current = replaceAttachment(current, index, {
          ...entry,
          status: "uploaded",
          uploaded: result,
        });
        setAttachments(current);
        uploaded.push({
          kind: entry.kind,
          name: result.name,
          path: result.path,
        });
      } catch (cause) {
        current = replaceAttachment(current, index, {
          ...entry,
          status: "error",
          error: toMessage(cause),
        });
        setAttachments(current);
        throw cause;
      }
    }
    return uploaded;
  };

  const submit = async () => {
    if (disabled) {
      return;
    }
    setSending(true);
    setError(null);
    try {
      const uploaded = attachments.length === 0 ? [] : await uploadPending();
      await onSend(draft, uploaded);
      setAttachments([]);
    } catch (cause) {
      setError(toMessage(cause));
    } finally {
      setSending(false);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void submit();
    }
  };

  const choosePolicy = (policy: ApprovalPolicy) => {
    setApprovalOpen(false);
    if (policy === "never") {
      setConfirmNever(true);
      return;
    }
    onApprovalPolicyChange(policy);
  };

  const defaultModel = models.find((option) => option.isDefault)?.displayName ?? "默认模型";
  const modelLabel =
    model === ""
      ? defaultModel
      : (models.find((option) => option.model === model)?.displayName ?? model);

  return (
    <footer className="shrink-0 px-4 pb-4 pt-1 sm:px-6">
      <div className="mx-auto w-full max-w-3xl">
        <fieldset
          aria-label="任务输入区"
          className={`rounded-2xl border bg-surface shadow-[0_12px_36px_rgba(0,0,0,0.28)] transition-colors ${
            dragging ? "border-accent" : "border-border focus-within:border-border-strong"
          }`}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => {
            setDragging(false);
          }}
          onDrop={onDrop}
        >
          {attachments.length > 0 ? (
            <div className="flex flex-wrap gap-1.5 px-2.5 pt-2.5">
              {attachments.map((attachment) => (
                <AttachmentChip
                  key={attachment.id}
                  attachment={attachment}
                  onRemove={() => {
                    removeAttachment(attachment.id);
                  }}
                />
              ))}
            </div>
          ) : null}
          <textarea
            aria-label="任务描述"
            className="min-h-[64px] w-full resize-none bg-transparent px-3.5 pt-3 text-sm text-foreground outline-none placeholder:text-muted"
            placeholder="随心输入，描述一个编码任务…"
            value={draft}
            onChange={(event) => {
              onDraftChange(event.target.value);
            }}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
          />
          <div className="flex items-center gap-1 px-2 pb-2">
            <input
              ref={fileInput}
              aria-hidden="true"
              className="hidden"
              multiple
              tabIndex={-1}
              type="file"
              onChange={onFileChange}
            />
            <button
              type="button"
              aria-label="添加附件"
              title="添加文件或图片"
              className="rounded-lg p-1.5 text-muted hover:bg-surface-raised hover:text-foreground"
              onClick={() => {
                fileInput.current?.click();
              }}
            >
              <Paperclip size={15} aria-hidden="true" />
            </button>
            <div className="relative">
              <button
                type="button"
                aria-label="审批策略"
                aria-haspopup="menu"
                aria-expanded={approvalOpen}
                className={`flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs ${
                  approvalPolicy === "never"
                    ? "text-warning hover:bg-warning/10"
                    : "text-muted hover:bg-surface-raised hover:text-foreground"
                }`}
                onClick={() => {
                  setApprovalOpen((open) => !open);
                }}
              >
                {approvalPolicy === "never" ? (
                  <ShieldOff size={13} aria-hidden="true" />
                ) : (
                  <ShieldCheck size={13} aria-hidden="true" />
                )}
                {APPROVAL_LABEL[approvalPolicy]}
                <ChevronDown size={11} aria-hidden="true" />
              </button>
              {approvalOpen ? (
                <Menu onClose={() => setApprovalOpen(false)}>
                  <MenuOption
                    icon={ShieldCheck}
                    label="请求批准"
                    description="执行命令或写文件前先征求你的确认"
                    active={approvalPolicy === "on-request"}
                    onClick={() => choosePolicy("on-request")}
                  />
                  <MenuOption
                    icon={ShieldOff}
                    label="完全访问权限"
                    description="不再请求审批，命令与文件改动直接执行"
                    active={approvalPolicy === "never"}
                    tone="warning"
                    onClick={() => choosePolicy("never")}
                  />
                </Menu>
              ) : null}
            </div>
            <div className="ml-auto flex items-center gap-1.5">
              <div className="relative">
                <button
                  type="button"
                  aria-label="选择模型"
                  aria-haspopup="menu"
                  aria-expanded={modelOpen}
                  className="flex max-w-[180px] items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-muted hover:bg-surface-raised hover:text-foreground"
                  onClick={() => {
                    setModelOpen((open) => !open);
                    if (!modelOpen) {
                      setCustomModel(model);
                      onLoadModels();
                    }
                  }}
                >
                  <span className="truncate">{modelLabel}</span>
                  <ChevronDown size={11} aria-hidden="true" />
                </button>
                {modelOpen ? (
                  <Menu align="right" onClose={() => setModelOpen(false)}>
                    <div className="max-h-64 overflow-y-auto">
                      <MenuOption
                        label="默认模型"
                        description="使用服务端配置的默认模型"
                        active={model === ""}
                        onClick={() => {
                          onModelChange("");
                          setModelOpen(false);
                        }}
                      />
                      {modelsLoading ? (
                        <p className="flex items-center gap-2 px-2.5 py-2 text-xs text-muted">
                          <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                          正在加载模型…
                        </p>
                      ) : (
                        models.map((option) => (
                          <MenuOption
                            key={option.model}
                            label={option.displayName}
                            description={option.description || option.model}
                            active={model === option.model}
                            onClick={() => {
                              onModelChange(option.model);
                              setModelOpen(false);
                            }}
                          />
                        ))
                      )}
                      {modelsError !== null ? (
                        <div className="px-2.5 py-2 text-[11px] text-warning">
                          <p>模型列表不可用：{modelsError}</p>
                          <button
                            type="button"
                            className="mt-1 rounded border border-border px-1.5 py-0.5 text-foreground hover:bg-surface-raised"
                            onClick={onLoadModels}
                          >
                            重试
                          </button>
                        </div>
                      ) : null}
                    </div>
                    <form
                      className="mt-1 flex gap-1.5 border-t border-border p-2"
                      onSubmit={(event: FormEvent) => {
                        event.preventDefault();
                        onModelChange(customModel.trim());
                        setModelOpen(false);
                      }}
                    >
                      <input
                        aria-label="自定义模型 ID"
                        className="min-w-0 flex-1 rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground outline-none placeholder:text-muted focus:border-border-strong"
                        placeholder="自定义模型 ID"
                        value={customModel}
                        onChange={(event) => {
                          setCustomModel(event.target.value);
                        }}
                      />
                      <button
                        type="submit"
                        className="rounded-md bg-accent px-2 py-1 text-xs text-accent-foreground disabled:opacity-40"
                        disabled={customModel.trim() === ""}
                      >
                        使用
                      </button>
                    </form>
                  </Menu>
                ) : null}
              </div>
              <button
                type="button"
                aria-label="发送"
                title="发送"
                className="flex size-8 items-center justify-center rounded-full bg-accent text-accent-foreground transition-opacity hover:opacity-90 disabled:opacity-30"
                disabled={disabled}
                onClick={() => {
                  void submit();
                }}
              >
                {sending ? (
                  <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                ) : (
                  <ArrowUp size={16} aria-hidden="true" />
                )}
              </button>
            </div>
          </div>
        </fieldset>
        {error !== null ? (
          <p role="alert" className="mt-2 text-xs text-danger">
            {error}
          </p>
        ) : status !== "open" ? (
          <p className="mt-2 text-center text-[10px] text-muted">正在连接云端会话…</p>
        ) : null}
      </div>
      {confirmNever ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="确认完全访问"
            className="w-full max-w-md rounded-2xl border border-warning/40 bg-surface p-5"
          >
            <div className="flex items-center gap-2 text-warning">
              <ShieldOff size={17} aria-hidden="true" />
              <h2 className="text-sm font-semibold">启用完全访问权限？</h2>
            </div>
            <p className="mt-3 text-sm text-muted">
              开启后，Codex 执行命令与修改文件不再请求你的确认。仅在你信任当前任务与工作区时使用。
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                className="rounded-lg border border-border px-3 py-1.5 text-xs text-foreground hover:bg-surface-raised"
                onClick={() => {
                  setConfirmNever(false);
                }}
              >
                取消
              </button>
              <button
                type="button"
                className="rounded-lg bg-warning px-3 py-1.5 text-xs font-medium text-black hover:opacity-90"
                onClick={() => {
                  onApprovalPolicyChange("never");
                  setConfirmNever(false);
                }}
              >
                启用完全访问
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </footer>
  );
}

function AttachmentChip({
  attachment,
  onRemove,
}: {
  attachment: AttachmentDraft;
  onRemove: () => void;
}) {
  const Icon = attachment.kind === "image" ? ImageIcon : FileText;
  const tone =
    attachment.status === "error"
      ? "border-danger/40 text-danger"
      : "border-border text-muted hover:border-border-strong";
  return (
    <span
      className={`flex max-w-[240px] items-center gap-1.5 rounded-lg border bg-background/60 py-1 pl-2 pr-1 text-[11px] ${tone}`}
      title={attachment.error ?? attachment.file.name}
    >
      <Icon size={12} className="shrink-0" aria-hidden="true" />
      <span className="truncate text-foreground">{attachment.file.name}</span>
      {attachment.status === "uploading" ? (
        <Loader2 size={11} className="shrink-0 animate-spin" aria-hidden="true" />
      ) : null}
      {attachment.status === "uploaded" ? (
        <Check size={11} className="shrink-0 text-success" aria-hidden="true" />
      ) : null}
      <button
        type="button"
        aria-label={`移除附件 ${attachment.file.name}`}
        className="shrink-0 rounded p-0.5 hover:bg-surface-raised"
        onClick={onRemove}
      >
        <X size={11} aria-hidden="true" />
      </button>
    </span>
  );
}

function Menu({
  children,
  align = "left",
  onClose,
}: {
  children: ReactNode;
  align?: "left" | "right";
  onClose: () => void;
}) {
  return (
    <>
      <button
        type="button"
        aria-label="关闭菜单"
        className="fixed inset-0 z-40 cursor-default"
        onClick={onClose}
      />
      <div
        role="menu"
        className={`absolute bottom-full z-50 mb-2 w-64 rounded-xl border border-border bg-surface p-1 shadow-[0_16px_40px_rgba(0,0,0,0.45)] ${
          align === "right" ? "right-0" : "left-0"
        }`}
      >
        {children}
      </div>
    </>
  );
}

function MenuOption({
  icon: Icon,
  label,
  description,
  active,
  tone,
  onClick,
}: {
  icon?: typeof ShieldCheck;
  label: string;
  description: string;
  active: boolean;
  tone?: "warning";
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      className={`flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-surface-raised ${
        active ? "bg-surface-raised text-foreground" : "text-foreground"
      }`}
      onClick={onClick}
    >
      {Icon !== undefined ? (
        <Icon
          size={14}
          className={`mt-0.5 shrink-0 ${tone === "warning" ? "text-warning" : "text-muted"}`}
          aria-hidden="true"
        />
      ) : null}
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{label}</span>
        <span className="mt-0.5 block text-[10px] leading-relaxed text-muted">{description}</span>
      </span>
      {active ? <Check size={12} className="mt-1 shrink-0 text-accent" aria-hidden="true" /> : null}
    </button>
  );
}

function replaceAttachment(
  attachments: AttachmentDraft[],
  index: number,
  next: AttachmentDraft,
): AttachmentDraft[] {
  return attachments.map((item, current) => (current === index ? next : item));
}

function toComposerAttachment(attachment: AttachmentDraft): ComposerAttachment {
  if (attachment.uploaded === undefined) {
    throw new Error("附件尚未上传");
  }
  return {
    kind: attachment.kind,
    name: attachment.uploaded.name,
    path: attachment.uploaded.path,
  };
}

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

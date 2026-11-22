/** 会话附件上传：管理面 execd 代理，返回沙箱内路径供 turn/start 引用。 */

import { ApiError } from "./sessions";

export interface UploadedAttachment {
  path: string;
  name: string;
  size: number;
}

export async function uploadAttachment({
  sessionId,
  token,
  httpOrigin,
  file,
}: {
  sessionId: string;
  token: string;
  httpOrigin?: string | undefined;
  file: File;
}): Promise<UploadedAttachment> {
  const base = (httpOrigin ?? "").replace(/\/$/, "");
  const query = new URLSearchParams({ token });
  const form = new FormData();
  form.append("file", file);
  const response = await fetch(
    `${base}/api/sessions/${encodeURIComponent(sessionId)}/uploads?${query.toString()}`,
    { method: "POST", body: form },
  );
  if (!response.ok) {
    let detail = `上传文件失败：${response.status}`;
    try {
      const body = (await response.json()) as { detail?: string };
      if (typeof body.detail === "string" && body.detail !== "") {
        detail = body.detail;
      }
    } catch {
      // 非 JSON 错误体沿用状态码提示。
    }
    throw new ApiError(response.status, detail);
  }
  return (await response.json()) as UploadedAttachment;
}

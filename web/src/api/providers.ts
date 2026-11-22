/** LLM 供应商管理面与会话模型目录（管理面 REST，不属于执行协议）。 */

import { ApiError } from "./sessions";

export interface AdminProvider {
  provider_id: string;
  name: string;
  base_url: string;
  models: string[];
  enabled: boolean;
  has_api_key: boolean;
  created_at: string;
  updated_at: string;
}

export interface ProviderInput {
  name: string;
  base_url: string;
  models: string[];
  enabled: boolean;
  api_key?: string;
}

export interface SessionModel {
  model: string;
  provider_id: string;
  provider_name: string;
}

function baseUrl(httpOrigin?: string): string {
  return (httpOrigin ?? "").replace(/\/$/, "");
}

async function request<T>(url: string, init: RequestInit, fallback: string): Promise<T> {
  const response = await fetch(url, init);
  if (!response.ok) {
    throw await toApiError(response, fallback);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

export async function listProviders(
  accessToken: string,
  httpOrigin?: string,
): Promise<AdminProvider[]> {
  return request<AdminProvider[]>(
    `${baseUrl(httpOrigin)}/api/admin/providers`,
    { headers: { authorization: `Bearer ${accessToken}` } },
    "获取供应商失败",
  );
}

export async function createProvider(
  accessToken: string,
  input: ProviderInput,
  httpOrigin?: string,
): Promise<AdminProvider> {
  return request<AdminProvider>(
    `${baseUrl(httpOrigin)}/api/admin/providers`,
    {
      method: "POST",
      headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
      body: JSON.stringify(input),
    },
    "创建供应商失败",
  );
}

export async function updateProvider(
  accessToken: string,
  providerId: string,
  input: ProviderInput,
  httpOrigin?: string,
): Promise<AdminProvider> {
  return request<AdminProvider>(
    `${baseUrl(httpOrigin)}/api/admin/providers/${encodeURIComponent(providerId)}`,
    {
      method: "PUT",
      headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
      body: JSON.stringify(input),
    },
    "保存供应商失败",
  );
}

export async function deleteProvider(
  accessToken: string,
  providerId: string,
  httpOrigin?: string,
): Promise<void> {
  await request<void>(
    `${baseUrl(httpOrigin)}/api/admin/providers/${encodeURIComponent(providerId)}`,
    { method: "DELETE", headers: { authorization: `Bearer ${accessToken}` } },
    "删除供应商失败",
  );
}

export async function listSessionModels({
  token,
  httpOrigin,
}: {
  token: string;
  httpOrigin?: string;
}): Promise<SessionModel[]> {
  const query = new URLSearchParams({ token });
  const body = await request<{ models?: SessionModel[] }>(
    `${baseUrl(httpOrigin)}/api/models?${query.toString()}`,
    {},
    "获取模型目录失败",
  );
  return body.models ?? [];
}

async function toApiError(response: Response, fallback: string): Promise<ApiError> {
  try {
    const body = (await response.json()) as { detail?: string };
    return new ApiError(response.status, body.detail ?? `${fallback}：${response.status}`);
  } catch {
    return new ApiError(response.status, `${fallback}：${response.status}`);
  }
}

import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, createCloudSession, listCloudSessions, resumeCloudSession } from "./sessions";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("cloud sessions API", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("lists, creates and resumes sessions with the bearer token", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/resume")) {
        return jsonResponse({ session_id: "s1", session_token: "next" });
      }
      if (init?.method === "POST") {
        return jsonResponse({ session_id: "s1", session_token: "fresh" });
      }
      return jsonResponse([
        {
          session_id: "s1",
          status: "idle",
          created_at: "2026-11-22T00:00:00Z",
          ended_at: null,
          archived_at: null,
        },
      ]);
    });
    vi.stubGlobal("fetch", fetchMock);

    const listed = await listCloudSessions("access-1");
    expect(listed[0]?.session_id).toBe("s1");
    expect(await createCloudSession("access-1")).toEqual({
      session_id: "s1",
      session_token: "fresh",
    });
    expect(await resumeCloudSession("access-1", "s1")).toEqual({
      session_id: "s1",
      session_token: "next",
    });
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toEqual({
      authorization: "Bearer access-1",
    });
    expect(fetchMock.mock.calls[2]?.[0]).toBe("/api/sessions/s1/resume");
  });

  it("maps JSON and non-JSON failures to ApiError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).includes("/broken")
          ? new Response("boom", { status: 502 })
          : jsonResponse({ detail: "会话已结束" }, 409),
      ),
    );

    await expect(listCloudSessions("access-1")).rejects.toMatchObject({
      name: "ApiError",
      status: 409,
      message: "会话已结束",
    });
    await expect(resumeCloudSession("access-1", "broken")).rejects.toMatchObject({
      status: 502,
    });
    await expect(createCloudSession("access-1")).rejects.toBeInstanceOf(ApiError);
  });
});

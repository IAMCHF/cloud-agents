import { beforeEach, describe, expect, it } from "vitest";
import { recallSessionToken, rememberSessionToken } from "./tokenStore";

const KEY = "cloud-agents.session-tokens";

beforeEach(() => {
  window.localStorage.clear();
});

describe("tokenStore", () => {
  it("remembers and recalls a session token", () => {
    rememberSessionToken("s1", "t1");

    expect(recallSessionToken("s1")).toBe("t1");
    expect(recallSessionToken("missing")).toBeNull();
  });

  it("keeps tokens for multiple sessions", () => {
    rememberSessionToken("s1", "t1");
    rememberSessionToken("s2", "t2");

    expect(recallSessionToken("s1")).toBe("t1");
    expect(recallSessionToken("s2")).toBe("t2");
  });

  it("ignores corrupted storage payloads", () => {
    window.localStorage.setItem(KEY, "{not json");

    expect(recallSessionToken("s1")).toBeNull();

    rememberSessionToken("s1", "t1");
    expect(recallSessionToken("s1")).toBe("t1");
  });

  it("ignores non-object payloads", () => {
    window.localStorage.setItem(KEY, "42");
    expect(recallSessionToken("s1")).toBeNull();

    window.localStorage.setItem(KEY, "null");
    expect(recallSessionToken("s1")).toBeNull();
  });
});

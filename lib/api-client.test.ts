import { describe, expect, it, vi } from "vitest";
import { ApiError, apiRequest, parseApiBody, userMessageForHttpStatus } from "./api-client";

describe("parseApiBody", () => {
  it("maps HTML error pages to a friendly message", () => {
    const result = parseApiBody("<html><head><title>502</title></head><body>Bad Gateway</body></html>", "text/html");
    expect(result.error).toBe("non_json");
    expect(result.message).toContain("temporarily unavailable");
  });

  it("parses JSON bodies", () => {
    expect(parseApiBody('{"message":"No","error":"forbidden"}', "application/json")).toMatchObject({
      message: "No",
      error: "forbidden",
    });
  });
});

describe("userMessageForHttpStatus", () => {
  it("covers auth and gateway failures", () => {
    expect(userMessageForHttpStatus(401)).toMatch(/sign in/i);
    expect(userMessageForHttpStatus(502)).toMatch(/unavailable/i);
    expect(userMessageForHttpStatus(504)).toMatch(/too long/i);
  });
});

describe("apiRequest", () => {
  it("throws ApiError on 502 HTML", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 502,
        headers: { get: () => "text/html" },
        text: async () => "<html><h1>502</h1></html>",
      }),
    );
    await expect(apiRequest("/api/calls/1", { method: "PATCH" })).rejects.toSatisfy(
      (error: unknown) => error instanceof ApiError && error.status === 502 && /unavailable/i.test(error.message),
    );
    vi.unstubAllGlobals();
  });

  it("keeps the signed-out-elsewhere message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        headers: { get: () => "application/json" },
        text: async () =>
          JSON.stringify({
            message: "You were signed out because this account signed in on another device.",
            error: "signed_out_elsewhere",
          }),
      }),
    );
    await expect(apiRequest("/api/me")).rejects.toMatchObject({
      status: 401,
      code: "signed_out_elsewhere",
      message: "You were signed out because this account signed in on another device.",
    });
    vi.unstubAllGlobals();
  });

  it("throws ApiError on 401 JSON", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        headers: { get: () => "application/json" },
        text: async () => JSON.stringify({ message: "Sign in again.", error: "unauthorized" }),
      }),
    );
    await expect(apiRequest("/api/me")).rejects.toMatchObject({ status: 401, code: "unauthorized" });
    vi.unstubAllGlobals();
  });

  it("throws timeout ApiError on abort", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
        });
      }),
    );
    await expect(apiRequest("/api/calls", { timeoutMs: 5 })).rejects.toMatchObject({ code: "timeout" });
    vi.unstubAllGlobals();
  });

  it("returns parsed JSON on success", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: { get: () => "application/json" },
        text: async () => JSON.stringify({ calls: [] }),
      }),
    );
    await expect(apiRequest<{ calls: unknown[] }>("/api/calls")).resolves.toEqual({ calls: [] });
    vi.unstubAllGlobals();
  });
});
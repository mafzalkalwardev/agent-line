import { SIGNED_OUT_ELSEWHERE } from "./session-message";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
  }
}

export type ApiRequestInit = RequestInit & { timeoutMs?: number };

const DEFAULT_TIMEOUT_MS = 30_000;

export function userMessageForHttpStatus(status: number): string {
  if (status === 401) return "Sign in again to continue.";
  if (status === 502) return "The desk server is temporarily unavailable. Try again in a moment.";
  if (status === 503) return "The phone system is busy. Try again.";
  if (status === 504) return "The desk took too long to respond. Try again.";
  if (status >= 500) return "Something went wrong on the server. Try again.";
  if (status === 404) return "That item was not found.";
  if (status === 403) return "You do not have permission for that.";
  return "That request did not succeed. Try again.";
}

export function parseApiBody(text: string, contentType: string | null): { message?: string; error?: string; raw: unknown } {
  const trimmed = text.trim();
  if (!trimmed) return { raw: null };
  const jsonLike = contentType?.includes("application/json") || trimmed.startsWith("{") || trimmed.startsWith("[");
  if (!jsonLike) {
    return { message: userMessageForHttpStatus(502), error: "non_json", raw: null };
  }
  try {
    const raw = JSON.parse(trimmed) as { message?: string; error?: string };
    return { ...raw, raw };
  } catch {
    return { message: userMessageForHttpStatus(502), error: "invalid_json", raw: null };
  }
}

export async function apiRequest<T>(path: string, init?: ApiRequestInit): Promise<T> {
  const timeoutMs = init?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
    });
  } catch (error) {
    clearTimeout(timer);
    if (error instanceof Error && error.name === "AbortError") {
      throw new ApiError("The request timed out. Check your connection and try again.", 0, "timeout");
    }
    throw new ApiError("Could not reach the desk. Check your connection.", 0, "network");
  } finally {
    clearTimeout(timer);
  }

  const text = await response.text();
  const parsed = parseApiBody(text, response.headers.get("content-type"));
  if (!response.ok) {
    const message = parsed.message || userMessageForHttpStatus(response.status);
    const code = parsed.error || "error";
    if (code === "signed_out_elsewhere" && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("agent-line-signed-out", { detail: message || SIGNED_OUT_ELSEWHERE }));
    }
    throw new ApiError(message, response.status, code);
  }
  if (parsed.error === "non_json" || parsed.error === "invalid_json") {
    throw new ApiError(parsed.message || userMessageForHttpStatus(response.status), response.status, parsed.error);
  }
  return parsed.raw as T;
}
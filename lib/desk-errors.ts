import { ApiError } from "./api-client";

/** User-facing hang-up errors — never raw JSON or parser text. */
export function hangupFailureMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "hangup_pending") {
      return "The call may still be active. Check the phone.";
    }
    if (error.status === 401) return error.message;
    if (error.status === 0 || error.status === 502 || error.status === 503 || error.status === 504) {
      return "The call may still be active. Check the phone.";
    }
    return error.message;
  }
  return "The call may still be active. Check the phone.";
}
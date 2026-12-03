import { describe, expect, it } from "vitest";
import { ApiError } from "./api-client";
import { hangupFailureMessage } from "./desk-errors";

describe("hangupFailureMessage", () => {
  it("never surfaces JSON parser errors", () => {
    expect(hangupFailureMessage(new SyntaxError("Unexpected token '<'"))).toBe(
      "The call may still be active. Check the phone.",
    );
  });

  it("maps gateway failures", () => {
    expect(hangupFailureMessage(new ApiError("x", 502, "error"))).toMatch(/may still be active/i);
  });

  it("keeps hangup_pending wording", () => {
    expect(hangupFailureMessage(new ApiError("retry", 503, "hangup_pending"))).toMatch(/may still be active/i);
  });
});
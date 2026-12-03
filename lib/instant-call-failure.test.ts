import { describe, expect, it } from "vitest";
import { isInstantFailedOutbound } from "./instant-call-failure";
import { infinixRegistered } from "./infinix-registration";

describe("isInstantFailedOutbound", () => {
  it("flags a sub-three-second no_answer outbound call", () => {
    expect(
      isInstantFailedOutbound({
        direction: "outbound",
        startedAt: "2026-12-03T02:16:28.742Z",
        endedAt: "2026-12-03T02:16:28.748Z",
        disposition: "no_answer",
      }),
    ).toBe(true);
  });

  it("ignores answered calls", () => {
    expect(
      isInstantFailedOutbound({
        direction: "outbound",
        startedAt: "2026-12-03T02:16:28.742Z",
        endedAt: "2026-12-03T02:16:48.742Z",
        disposition: "answered",
      }),
    ).toBe(false);
  });
});

describe("infinixRegistered", () => {
  it("is false when contacts are empty", () => {
    expect(infinixRegistered("No objects found.\n")).toBe(false);
  });

  it("is true when an infinix sip contact is listed", () => {
    expect(
      infinixRegistered(
        "Contact:  infinix/sip:1001@192.168.1.5:5060  Expires: 355\n",
      ),
    ).toBe(true);
  });
});
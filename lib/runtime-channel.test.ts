import { describe, expect, it, vi } from "vitest";
import { asteriskHasChannel, isLineChannel, matchingLineChannels } from "./runtime-channel";

describe("Asterisk channel selection", () => {
  it("accepts only known Agent Line channels", () => {
    expect(isLineChannel("PJSIP/infinix-00000001")).toBe(true);
    expect(isLineChannel("Local/01-03001234567@infinix-out-00000002;1")).toBe(true);
    expect(isLineChannel("PJSIP/alice-00000003")).toBe(false);
    expect(isLineChannel("Local/100@default-00000004;1")).toBe(false);
  });

  it("checks whether the exact selected channel remains", async () => {
    const execute = vi.fn().mockResolvedValue(
      "PJSIP/infinix-00000001!from-infinix!1!Up!App!Args\nPJSIP/infinix-00000002!from-infinix!1!Up!App!Args\n",
    );
    await expect(asteriskHasChannel(execute, "PJSIP/infinix-00000001")).resolves.toBe(true);
    await expect(asteriskHasChannel(execute, "PJSIP/infinix-00000099")).resolves.toBe(false);
  });

  it("only falls back to one channel from the matching call context", () => {
    const listed = [
      "Local/01-03001234567@infinix-out-00000002;1!line-hold!s!1!Up!Playback!",
      "Local/01-03001234567@infinix-out-00000002;2!infinix-out!0103001234567!1!Up!Dial!",
      "Local/02-03007654321@infinix-out-00000003;2!infinix-out!0103007654321!1!Up!Dial!",
      "PJSIP/alice-00000004!from-internal!100!1!Up!Dial!",
    ].join("\n");
    expect(matchingLineChannels(listed, "outbound", "infinix", ["03001234567"])).toEqual([
      "Local/01-03001234567@infinix-out-00000002;1",
    ]);
  });

  it("refuses an ambiguous inbound handset fallback", () => {
    const listed = [
      "PJSIP/infinix-00000001!from-infinix!infinix!1!Up!Dial!!03001234567!1!account!peer!bridge1",
      "PJSIP/infinix-00000002!from-infinix!infinix!1!Up!Dial!!03007654321!1!account!peer!bridge2",
      "PJSIP/alice-00000003!from-internal!100!1!Up!Dial!!03001234567!1!account!peer!bridge3",
    ].join("\n");
    expect(matchingLineChannels(listed, "inbound", "infinix", ["03001234567"])).toEqual([
      "PJSIP/infinix-00000001",
    ]);
    expect(matchingLineChannels(listed, "inbound", "infinix", ["03000000000"])).toEqual([]);
  });

  it("does not treat an Asterisk query failure as a cleared channel", async () => {
    const execute = vi.fn().mockResolvedValue(null);
    await expect(asteriskHasChannel(execute, "PJSIP/infinix-00000001")).resolves.toBe(null);
    await expect(asteriskHasChannel(vi.fn().mockResolvedValue(""), "PJSIP/infinix-00000001")).resolves.toBe(null);
    await expect(asteriskHasChannel(vi.fn().mockResolvedValue("No such command 'core show channels concise'"), "PJSIP/infinix-00000001")).resolves.toBe(null);
  });
});

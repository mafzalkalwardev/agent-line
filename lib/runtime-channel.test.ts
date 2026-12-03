import { describe, expect, it, vi } from "vitest";
import {
  asteriskHasChannel,
  hangupChannelsForCall,
  isLineChannel,
  matchOpenCallChannels,
  matchingLineChannels,
} from "./runtime-channel";

describe("Asterisk channel selection", () => {
  it("accepts only known Agent Line channels", () => {
    expect(isLineChannel("PJSIP/infinix-00000001")).toBe(true);
    expect(isLineChannel("Local/01-03001234567@infinix-out-00000002;1")).toBe(true);
    expect(isLineChannel("PJSIP/gw03-00000005")).toBe(true);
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

  it("hangs up only the gateway phone for that number", () => {
    const listed = [
      "Local/03-03001234567@gw-out-00000002;2!gw-out!03001234567!1!Up!Dial!",
      "PJSIP/gw03-00000005!gw-media!s!1!Up!AudioSocket!!",
      "PJSIP/infinix-00000009!infinix-media!s!1!Up!AudioSocket!!",
      "Local/01-03009998877@infinix-out-00000008;2!infinix-out!0103009998877!1!Up!Dial!",
    ].join("\n");
    const hangup = hangupChannelsForCall(listed, "outbound", "infinix", ["03001234567"]);
    expect(hangup).toEqual(["Local/03-03001234567@gw-out-00000002;2", "PJSIP/gw03-00000005"]);
    expect(matchingLineChannels(listed, "inbound", "infinix", ["03001112222"])).toEqual([]);
    const inbound = "PJSIP/gw04-00000001!gw-in!s!1!Up!Wait!!03001112222";
    expect(matchingLineChannels(inbound, "inbound", "infinix", ["03001112222"])).toEqual(["PJSIP/gw04-00000001"]);
  });

  it("hangs up infinix-media-only leg after Local legs are gone", () => {
    const listed = "PJSIP/infinix-00000005!infinix-media!s!1!Up!AudioSocket!!";
    expect(hangupChannelsForCall(listed, "outbound", "infinix", ["03001234567"])).toEqual(["PJSIP/infinix-00000005"]);
  });

  it("hangs up every infinix outbound leg including unmatched PJSIP caller ID", () => {
    const listed = [
      "Local/01-923033172969@infinix-out-00000002;1!line-hold!s!1!Up!Playback!",
      "Local/01-923033172969@infinix-out-00000002;2!infinix-out!010923033172969!1!Up!Dial!",
      "PJSIP/infinix-00000005!infinix-media!s!1!Up!AudioSocket!!",
    ].join("\n");
    const hangup = hangupChannelsForCall(listed, "outbound", "infinix", ["923033172969", "03033172969"]);
    expect(hangup).toEqual(
      expect.arrayContaining([
        "Local/01-923033172969@infinix-out-00000002;1",
        "Local/01-923033172969@infinix-out-00000002;2",
        "PJSIP/infinix-00000005",
      ]),
    );
  });

  it("matches outbound Infinix GSM leg on PJSIP/infinix-media", () => {
    const listed = [
      "Local/01-03030060658@infinix-out-00000002;1!line-hold!s!1!Up!Playback!",
      "Local/01-03030060658@infinix-out-00000002;2!infinix-out!01030060658!1!Up!Dial!",
      "PJSIP/infinix-00000005!infinix-media!s!1!Up!AudioSocket!!03030060658",
    ].join("\n");
    expect(matchingLineChannels(listed, "outbound", "infinix", ["03030060658"])).toContain(
      "PJSIP/infinix-00000005",
    );
    expect(hangupChannelsForCall(listed, "outbound", "infinix", ["03030060658"])).toEqual(
      expect.arrayContaining([
        "Local/01-03030060658@infinix-out-00000002;1",
        "PJSIP/infinix-00000005",
      ]),
    );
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
      "Local/01-03001234567@infinix-out-00000002;2",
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
    await expect(
      asteriskHasChannel(vi.fn().mockResolvedValue("No such command 'core show channels concise'"), "PJSIP/infinix-00000001"),
    ).resolves.toBe(null);
  });

  it("treats an empty channel list as no active channels", async () => {
    await expect(asteriskHasChannel(vi.fn().mockResolvedValue(""), "PJSIP/infinix-00000001")).resolves.toBe(false);
    await expect(asteriskHasChannel(vi.fn().mockResolvedValue("  \n  "), "PJSIP/infinix-00000001")).resolves.toBe(false);
  });

  it("reconciles only unique live call channels and identifies confirmed orphans", () => {
    const listed = "Local/01-03001234567@infinix-out-00000002;1!line-hold!s!1!Up!Playback!";
    const result = matchOpenCallChannels(listed, [
      { id: 1, direction: "outbound", remoteNumber: "+923001234567" },
      { id: 2, direction: "outbound", remoteNumber: "+923009876543" },
    ], "infinix");
    expect(result.matched.get(1)).toBe("Local/01-03001234567@infinix-out-00000002;1");
    expect(result.orphaned).toEqual([2]);
    expect(result.ambiguous).toEqual([]);
  });

  it("keeps ambiguous call matches unresolved", () => {
    const listed = [
      "Local/01-03001234567@infinix-out-00000002;1!line-hold!s!1!Up!Playback!",
      "Local/01-03001234567@infinix-out-00000003;1!line-hold!s!1!Up!Playback!",
    ].join("\n");
    const result = matchOpenCallChannels(listed, [
      { id: 1, direction: "outbound", remoteNumber: "+923001234567" },
    ], "infinix");
    expect(result.ambiguous).toEqual([1]);
    expect(result.orphaned).toEqual([]);
  });

  it("does not assign one live channel to duplicate open call records", () => {
    const listed = "Local/01-03001234567@infinix-out-00000002;1!line-hold!s!1!Up!Playback!";
    const result = matchOpenCallChannels(listed, [
      { id: 1, direction: "outbound", remoteNumber: "+923001234567" },
      { id: 2, direction: "outbound", remoteNumber: "+923001234567" },
    ], "infinix");
    expect(result.matched.size).toBe(0);
    expect(result.ambiguous).toEqual([1, 2]);
    expect(result.orphaned).toEqual([]);
  });
});

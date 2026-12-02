import { describe, expect, it } from "vitest";
import { audioExten, audioUuid, callIdFromUuid, formatUuid } from "./audio-id";
import { decodePackets, encodePacket, silenceFrame } from "./audio-packet";

describe("audio id", () => {
  it("round-trips a call id through the uuid asterisk sends back", () => {
    const uuid = audioUuid(19);
    expect(uuid).toBe("00000000-0000-4000-8000-000000000013");
    expect(audioExten(19)).toBe("00000000000040008000000000000013");
    expect(callIdFromUuid(uuid)).toBe(19);
    const bytes = Buffer.from(uuid.replace(/-/g, ""), "hex");
    expect(formatUuid(bytes)).toBe(uuid);
  });
});

describe("audio packets", () => {
  it("decodes a split audiosocket frame", () => {
    const packet = encodePacket(0x10, Buffer.from([1, 2, 3, 4]));
    const split = Buffer.concat([packet.subarray(0, 2), packet.subarray(2)]);
    const first = decodePackets(split.subarray(0, 2));
    expect(first.packets).toHaveLength(0);
    const second = decodePackets(Buffer.concat([first.rest, split.subarray(2)]));
    expect(second.packets).toEqual([{ type: 0x10, payload: Buffer.from([1, 2, 3, 4]) }]);
    expect(second.rest).toHaveLength(0);
  });

  it("keeps comfort audio loud enough for the handset", () => {
    const frame = silenceFrame();
    let peak = 0;
    for (let i = 0; i + 1 < frame.length; i += 2) peak = Math.max(peak, Math.abs(frame.readInt16LE(i)));
    expect(peak).toBeGreaterThan(4000);
  });
});

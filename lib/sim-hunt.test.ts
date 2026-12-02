import { describe, expect, it } from "vitest";
import { huntSim, type HuntChannel } from "./sim-hunt";

function channel(partial: Partial<HuntChannel> & Pick<HuntChannel, "slot">): HuntChannel {
  return {
    e164: `+9230000000${String(partial.slot).padStart(2, "0")}`,
    dialPrefix: `${partial.slot}*`,
    isPrimary: false,
    busy: false,
    ...partial,
  };
}

describe("huntSim", () => {
  const channels = [
    channel({ slot: 1, isPrimary: true, e164: "+923001111111" }),
    channel({ slot: 2, e164: "+923002222222" }),
    channel({ slot: 4, e164: "+923004444444" }),
  ];

  it("uses the primary SIM when it is free", () => {
    const picked = huntSim(channels);
    expect(picked?.slot).toBe(1);
    expect(picked?.e164).toBe("+923001111111");
  });

  it("uses the lowest other free SIM when the primary is busy", () => {
    const picked = huntSim(channels.map((item) => (item.slot === 1 ? { ...item, busy: true } : item)));
    expect(picked?.slot).toBe(2);
    expect(picked?.e164).toBe("+923002222222");
  });

  it("skips a busy alternate and keeps going", () => {
    const picked = huntSim(
      channels.map((item) => (item.slot === 1 || item.slot === 2 ? { ...item, busy: true } : item)),
    );
    expect(picked?.e164).toBe("+923004444444");
  });

  it("selects nothing when every channel is busy", () => {
    expect(huntSim(channels.map((item) => ({ ...item, busy: true })))).toBeNull();
  });
});

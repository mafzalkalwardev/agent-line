import { describe, expect, it } from "vitest";
import { originateFields, planOutbound } from "./outbound";
import type { HuntChannel } from "./sim-hunt";

function channels(): HuntChannel[] {
  return [
    { slot: 1, e164: "+923001111111", dialPrefix: "1*", isPrimary: true, busy: false },
    { slot: 2, e164: "+923002222222", dialPrefix: "2*", isPrimary: false, busy: false },
  ];
}

describe("planOutbound", () => {
  it("dials a +92 customer with a leading 0 on the primary SIM", () => {
    const plan = planOutbound({
      rawNumber: "+923009998877",
      confirmInternational: false,
      channels: channels(),
      mode: "gateway",
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.sim.e164).toBe("+923001111111");
    expect(plan.dial.target).toBe("PJSIP/1*03009998877@gateway");
    expect(plan.dial.callerId).toBe("03001111111");
    expect(plan.dial.callerId).not.toBe(plan.parsed.gateway);
  });

  it("selects the next SIM and shows that number when the primary is busy", () => {
    const plan = planOutbound({
      rawNumber: "03009998877",
      confirmInternational: false,
      channels: channels().map((channel) => (channel.slot === 1 ? { ...channel, busy: true } : channel)),
      mode: "gateway",
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.sim.slot).toBe(2);
    expect(plan.sim.e164).toBe("+923002222222");
    expect(plan.dial.target).toBe("PJSIP/2*03009998877@gateway");
    expect(plan.dial.callerId).toBe("03002222222");
  });

  it("keeps a short code unchanged on the simulate trunk", () => {
    const plan = planOutbound({
      rawNumber: "121",
      confirmInternational: false,
      channels: channels(),
      mode: "simulate",
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.parsed.gateway).toBe("121");
    expect(plan.dial.target).toBe("Local/s@simulate-trunk");
  });

  it("asks before an international 00 number and dials after confirm", () => {
    const waiting = planOutbound({
      rawNumber: "00441234567890",
      confirmInternational: false,
      channels: channels(),
      mode: "gateway",
    });
    expect(waiting.ok).toBe(false);
    if (waiting.ok) return;
    expect(waiting.reason).toBe("confirm_international");

    const confirmed = planOutbound({
      rawNumber: "00441234567890",
      confirmInternational: true,
      channels: channels(),
      mode: "gateway",
    });
    expect(confirmed.ok).toBe(true);
    if (!confirmed.ok) return;
    expect(confirmed.dial.target).toBe("PJSIP/1*00441234567890@gateway");
  });

  it("sends an Infinix call to the phone SIM that matches the desk slot", () => {
    const plan = planOutbound({
      rawNumber: "+923009998877",
      confirmInternational: false,
      channels: channels(),
      mode: "infinix",
      ownSlot: 2,
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.sim.slot).toBe(2);
    expect(plan.dial.target).toBe("Local/02-03009998877@infinix-out");
    expect(plan.dial.callerId).toBe("03002222222");
    expect(originateFields("infinix", "shop", plan.dial.target, plan.dial.callerId)).toMatchObject({
      Channel: "Local/02-03009998877@infinix-out/n",
      Context: "line-hold",
      EarlyMedia: "true",
      CallerID: "03002222222",
    });
    expect(originateFields("gateway", "shop", "PJSIP/1*03009998877@gateway", "03001111111").Channel).toBe("PJSIP/shop");
  });

  it("dials a redeemed gateway phone on its own line and leaves the laptop path for the others", () => {
    const plan = planOutbound({
      rawNumber: "+923009998877",
      confirmInternational: false,
      channels: [
        ...channels(),
        { slot: 3, e164: "+923003333333", dialPrefix: "", isPrimary: false, busy: false },
      ],
      mode: "infinix",
      ownSlot: 3,
      gatewayPhoneSlots: [3],
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.dial.target).toBe("Local/03-03009998877@gw-out");
    expect(originateFields("infinix", "shop", plan.dial.target, plan.dial.callerId).Channel).toBe(
      "Local/03-03009998877@gw-out/n",
    );
    const laptop = planOutbound({
      rawNumber: "+923009998877",
      confirmInternational: false,
      channels: channels(),
      mode: "infinix",
      ownSlot: 2,
      gatewayPhoneSlots: [3],
    });
    expect(laptop.ok).toBe(true);
    if (!laptop.ok) return;
    expect(laptop.dial.target).toBe("Local/02-03009998877@infinix-out");
  });

  it("keeps the second Infinix SIM idle while the phone is already bridging", () => {
    const plan = planOutbound({
      rawNumber: "03009998877",
      confirmInternational: false,
      channels: channels().map((channel) => (channel.slot === 1 ? { ...channel, busy: true } : channel)),
      mode: "infinix",
      ownSlot: 2,
    });
    expect(plan.ok).toBe(false);
    if (plan.ok) return;
    expect(plan.message).toBe("The Infinix is already on a call.");
  });

  it("uses the agent's own SIM and waits when that line is busy", () => {
    const own = planOutbound({
      rawNumber: "+923009998877",
      confirmInternational: false,
      channels: channels().map((channel) => (channel.slot === 1 ? { ...channel, busy: true } : channel)),
      mode: "gateway",
      ownSlot: 2,
    });
    expect(own.ok).toBe(true);
    if (!own.ok) return;
    expect(own.sim.slot).toBe(2);
    expect(own.dial.callerId).toBe("03002222222");

    const busy = planOutbound({
      rawNumber: "+923009998877",
      confirmInternational: false,
      channels: channels().map((channel) => (channel.slot === 2 ? { ...channel, busy: true } : channel)),
      mode: "gateway",
      ownSlot: 2,
    });
    expect(busy.ok).toBe(false);
    if (busy.ok) return;
    expect(busy.message).toBe("Your line is busy.");
  });

  it("waits when all lines are full", () => {
    const plan = planOutbound({
      rawNumber: "+923009998877",
      confirmInternational: false,
      channels: channels().map((channel) => ({ ...channel, busy: true })),
      mode: "simulate",
    });
    expect(plan.ok).toBe(false);
    if (plan.ok) return;
    expect(plan.reason).toBe("lines_full");
    expect(plan.message).toBe("All lines are full.");
  });
});

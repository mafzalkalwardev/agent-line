import { describe, expect, it } from "vitest";
import { formatAmiAction, parseAmiFrames } from "./ami";

describe("AMI frames", () => {
  it("parses a success response and a following event", () => {
    const raw = [
      "Response: Success",
      "ActionID: a1",
      "Message: Originate successfully queued",
      "",
      "Event: AgentConnect",
      "Interface: PJSIP/agent1",
      "CallerIDNum: 03001234567",
      "",
      "Event: Que",
    ].join("\r\n");
    const parsed = parseAmiFrames(raw);
    expect(parsed.frames).toHaveLength(2);
    expect(parsed.frames[0]).toMatchObject({ Response: "Success", ActionID: "a1" });
    expect(parsed.frames[1]).toMatchObject({ Event: "AgentConnect", Interface: "PJSIP/agent1" });
    expect(parsed.rest).toContain("Event: Que");
  });

  it("repeats Variable lines so a dial string can carry the SIM", () => {
    const packet = formatAmiAction(
      { Action: "Originate", Channel: "PJSIP/agent1" },
      { DIALTARGET: "Local/s@simulate-trunk", SIM_NUMBER: "+923001111111" },
    );
    expect(packet).toContain("Variable: DIALTARGET=Local/s@simulate-trunk\r\n");
    expect(packet).toContain("Variable: SIM_NUMBER=+923001111111\r\n");
  });
});

import { describe, expect, it } from "vitest";
import { renderGateway, renderSimRoutes } from "./asterisk-files";

describe("renderGateway", () => {
  it("does not invent a caller id and omits the password when the host is empty", () => {
    const empty = renderGateway({ host: "", port: "5060", username: "pbx", password: "super-secret" });
    expect(empty).not.toContain("super-secret");
    expect(empty).not.toContain("callerid");

    const live = renderGateway({ host: "192.168.1.50", port: "5060", username: "pbx", password: "super-secret" });
    expect(live).toContain("contact=sip:192.168.1.50:5060");
    expect(live).toContain("password=super-secret");
    expect(live.toLowerCase()).not.toContain("callerid=");
  });
});

describe("renderSimRoutes", () => {
  it("rings the SIM user first and matches the national number", () => {
    const body = renderSimRoutes([
      { slot: 1, sipUsername: "line1", dids: ["03000000001", "923000000001"] },
    ]);
    expect(body).toContain("exten => 01,1,Dial(PJSIP/line1,25)");
    expect(body).toContain("exten => 03000000001,1,Goto(sim-owner,01,1)");
    expect(body.toLowerCase()).not.toContain("password");
  });
});

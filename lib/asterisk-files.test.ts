import os from "node:os";
import path from "node:path";
import { mkdtempSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { asteriskConfigRoot, renderGateway, renderInfinix, renderSimRoutes, writeAsteriskGenerated } from "./asterisk-files";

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

describe("renderInfinix", () => {
  it("registers the phone without writing a blank password", () => {
    expect(renderInfinix("")).not.toContain("password=");
    const live = renderInfinix("phone-secret");
    expect(live).toContain("username=infinix");
    expect(live).toContain("password=phone-secret");
    expect(live).toContain("context=from-infinix");
    expect(live).toContain("rtp_keepalive=1");
    expect(live).toContain("timers=no");
    expect(live).toContain("media_address=192.168.1.3");
    expect(renderInfinix("bad password")).not.toContain("bad password");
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

describe("writeAsteriskGenerated", () => {
  it("reports a change only when the generated config bytes change", () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "asterisk-gen-"));
    const gateway = { host: "192.0.2.10", port: "5060", username: "pbx", password: "box" };
    const agents = [{ sipUsername: "agent1", sipPassword: "secret-secret" }];
    expect(writeAsteriskGenerated(root, agents, gateway, [], "", "; no phones\n")).toBe(true);
    expect(writeAsteriskGenerated(root, agents, gateway, [], "", "; no phones\n")).toBe(false);
    expect(
      writeAsteriskGenerated(root, [{ sipUsername: "agent2", sipPassword: "other-secret" }], gateway, [], "", "; no phones\n"),
    ).toBe(true);
    expect(asteriskConfigRoot({ AGENT_LINE_ASTERISK_ROOT: root, NODE_ENV: "test" })).toBe(root);
    expect(asteriskConfigRoot({ NODE_ENV: "test" }, "/opt/agent-line")).toBe("/opt/agent-line");
  });
});

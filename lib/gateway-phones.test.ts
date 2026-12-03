import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { renderGateway, renderInfinix } from "./asterisk-files";
import { GatewayPhoneBook, buildProvisionUri, renderGatewayPhones } from "./gateway-phones";

describe("renderGatewayPhones", () => {
  it("keeps the laptop endpoint and adds NAT-friendly phone accounts", () => {
    const phones = renderGatewayPhones([
      { slot: 1, username: "gw01", password: "phone-secret", transport: "udp" },
      { slot: 10, username: "gw10", password: "other-secret", transport: "tcp" },
    ]);
    expect(phones).toContain("username=gw01");
    expect(phones).toContain("username=gw10");
    expect(phones).toContain("rewrite_contact=yes");
    expect(phones).toContain("force_rport=yes");
    expect(phones).toContain("rtp_symmetric=yes");
    expect(phones).toContain("direct_media=no");
    expect(phones).toContain("qualify_frequency=30");
    expect(phones).toContain("transport=transport-tcp");
    expect(phones).toContain("context=from-gw");
    expect(phones).not.toContain("media_address=");
    expect(renderGatewayPhones([])).not.toContain("password=");
    expect(renderGatewayPhones([{ slot: 2, username: "gw02", password: "bad password", transport: "udp" }])).not.toContain("bad password");

    const laptop = renderInfinix("laptop-secret");
    expect(laptop).toContain("username=infinix");
    expect(laptop).toContain("context=from-infinix");
    expect(renderGateway({ host: "192.168.1.50", port: "5060", username: "pbx", password: "box" })).toContain("contact=sip:192.168.1.50:5060");
  });
});

describe("gateway phone provisioning", () => {
  it("issues a token QR and redeems the SIP password once", () => {
    const db = new Database(path.join(os.tmpdir(), `gw-${process.pid}-${Date.now()}.db`));
    const book = new GatewayPhoneBook(db, () => new Date("2026-12-03T12:00:00.000Z"));
    const ticket = book.issue({ slot: 4, transport: "udp", host: "agentline.example", port: 5060 });
    expect(ticket.username).toBe("gw04");
    expect(ticket.uri).toBe(ticket.qrPayload);
    expect(ticket.uri).toContain("token=");
    expect(ticket.uri).not.toContain("password");
    expect(ticket.uri.startsWith("agentline://provision?")).toBe(true);
    expect(JSON.stringify(ticket)).not.toMatch(/phone|secret/i);
    const first = book.redeem(ticket.token, "agentline.example", 5060, "+923001112233", false);
    expect(first.password.length).toBeGreaterThan(8);
    expect(first.slot).toBe(4);
    expect(first.lineLabel).toBe("Line 4");
    expect(first.simNumber).toBe("+923001112233");
    expect(book.activeSlots()).toEqual([4]);
    expect(() => book.redeem(ticket.token, "agentline.example", 5060)).toThrow(/not valid/);
    const again = book.issue({ slot: 4, transport: "tcp", host: "agentline.example", port: 5060 });
    expect(again.uri).not.toContain(first.password);
    const second = book.redeem(again.token, "agentline.example", 5060);
    expect(second.password).toBe(first.password);
    expect(second.transport).toBe("tcp");
    expect(book.list()[0]?.passwordSet).toBe(true);
    expect(book.list()[0]?.activated).toBe(true);
  });

  it("builds a link the phone parser can read", () => {
    const uri = buildProvisionUri({
      host: "agentline.example",
      port: 5060,
      username: "gw01",
      transport: "udp",
      token: "abcdefghijklmnopqrstuvwxyz12",
    });
    expect(uri).toBe(
      "agentline://provision?host=agentline.example&port=5060&username=gw01&transport=udp&token=abcdefghijklmnopqrstuvwxyz12",
    );
  });
});

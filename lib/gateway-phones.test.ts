import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { renderGateway, renderInfinix } from "./asterisk-files";
import {
  GatewayPhoneBook,
  buildProvisionUri,
  gatewaySipCandidates,
  gatewaySipHost,
  gatewaySipPort,
  parseGatewayContacts,
  renderGatewayOutboundSlots,
  renderGatewayPhones,
} from "./gateway-phones";
import { renderInvitePage } from "./gateway-invite-page";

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
    expect(phones).not.toContain("media_encryption=");
    const tls = renderGatewayPhones([{ slot: 3, username: "gw03", password: "phone-secret", transport: "tls" }]);
    expect(tls).toContain("transport=transport-tls");
    expect(tls).toContain("media_encryption=sdes");
    expect(tls).toContain("media_encryption_optimistic=yes");
    expect(phones).toContain("context=from-gw");
    expect(phones).toContain("trust_id_inbound=yes");
    expect(phones).not.toContain("media_address=");
    expect(renderGatewayPhones([])).not.toContain("password=");
    expect(renderGatewayPhones([{ slot: 2, username: "gw02", password: "bad password", transport: "udp" }])).not.toContain("bad password");

    const laptop = renderInfinix("laptop-secret");
    expect(laptop).toContain("username=infinix");
    expect(laptop).toContain("context=from-infinix");
    expect(renderGateway({ host: "192.168.1.50", port: "5060", username: "pbx", password: "box" })).toContain("contact=sip:192.168.1.50:5060");
  });
});

describe("gateway phone accounts", () => {
  it("creates a line, shows the password once, and keeps a disabled line off Asterisk", () => {
    const db = new Database(path.join(os.tmpdir(), `gw-${process.pid}-${Date.now()}.db`));
    const book = new GatewayPhoneBook(db, () => new Date("2026-12-03T12:00:00.000Z"));
    const created = book.create({ slot: 2 });
    expect(created.phone.username).toBe("gw02");
    expect(created.phone.transport).toBe("tls");
    expect(created.phone.outboundSimSlot).toBe(0);
    expect(created.phone.registration).toBe("unregistered");
    expect(created.password.length).toBeGreaterThan(16);
    expect(JSON.stringify(book.list())).not.toContain(created.password);
    expect(book.activeSlots()).toEqual([2]);
    expect(() => book.create({ slot: 2 })).toThrow(/already has/);

    const rotated = book.rotate(2);
    expect(rotated.password).not.toBe(created.password);
    expect(JSON.stringify(book.list())).not.toContain(rotated.password);
    expect(JSON.stringify(rotated)).not.toContain(created.password);

    const ticket = book.provision({ slot: 2, host: "agentline.example", port: 5060 });
    expect(ticket.uri).toBe(ticket.qrPayload);
    expect(ticket.uri).not.toContain("password");
    expect(ticket.uri).not.toContain(rotated.password);
    const redeemed = book.redeem(ticket.token, "agentline.example", 5060, "+923001112233", false);
    expect(redeemed.password).toBe(rotated.password);
    expect(redeemed.slot).toBe(2);
    expect(() => book.redeem(ticket.token, "agentline.example", 5060)).toThrow(/already used/);

    expect(book.setEnabled(2, false).enabled).toBe(false);
    expect(book.activeSlots()).toEqual([]);
    expect(renderGatewayPhones(book.accounts())).not.toContain("gw02");
    expect(book.setEnabled(2, true).enabled).toBe(true);
    book.remove(2);
    expect(book.list()).toEqual([]);
    expect(() => book.remove(2)).toThrow(/no gateway phone/);
  });

  it("reads registration, address, and keeps the last sighting", () => {
    const listing = [
      "Contact:  <Aor/ContactUri> <Hash> <Status> <RTT(ms)>",
      "Contact:  gw02/sip:gw02@203.0.113.8:5060                 abcdef0123 Avail         32.501",
      "Contact:  gw03/sip:gw03@198.51.100.20:5061;transport=tcp 0123456789 Unavail       nan",
      "Contact:  infinix/sip:infinix@192.168.1.20:5060          aabbccddee Avail         1.000",
    ].join("\n");
    const contacts = parseGatewayContacts(listing);
    expect(contacts).toEqual([
      { username: "gw02", address: "203.0.113.8", registered: true },
      { username: "gw03", address: "198.51.100.20", registered: false },
    ]);
    const db = new Database(path.join(os.tmpdir(), `gw-seen-${process.pid}-${Date.now()}.db`));
    const book = new GatewayPhoneBook(db, () => new Date("2026-12-03T12:00:00.000Z"));
    book.create({ slot: 2 });
    book.observe([{ username: "gw02", address: "203.0.113.8", seenAt: "2026-12-03T12:05:00.000Z" }]);
    const seen = book.list(contacts)[0];
    expect(seen?.registration).toBe("registered");
    expect(seen?.address).toBe("203.0.113.8");
    expect(seen?.lastSeen).toBe("2026-12-03T12:05:00.000Z");
    const gone = book.list([])[0];
    expect(gone?.registration).toBe("unregistered");
    expect(gone?.address).toBeNull();
    expect(gone?.lastSeen).toBe("2026-12-03T12:05:00.000Z");
  });

  it("serves an invite page without the SIP password", () => {
    const db = new Database(path.join(os.tmpdir(), `gw-invite-${process.pid}-${Date.now()}.db`));
    const book = new GatewayPhoneBook(db, () => new Date("2026-12-03T12:00:00.000Z"));
    const created = book.create({ slot: 7 });
    expect(created.phone.transport).toBe("tls");
    expect(book.setTransport(7, "udp").transport).toBe("udp");
    expect(book.setTransport(7, "tls").transport).toBe("tls");
    const invite = book.createInvite({ slot: 7, host: "agentline.example", port: 5060 });
    expect(invite.path).toMatch(/^\/g\/[A-Za-z0-9_-]+$/);
    const page = book.invitePage(invite.token);
    expect(page.status).toBe("ready");
    if (page.status !== "ready") return;
    expect(page.provisionUri.startsWith("agentline://provision?")).toBe(true);
    expect(page.provisionUri).not.toContain(created.password);
    expect(page.provisionUri).not.toContain("password=");
    const html = renderInvitePage({ ...page, apkReady: true, qrSvg: "<svg></svg>" });
    expect(html).toContain("Download APK");
    expect(html).toContain("Wireless debugging");
    expect(html).toContain("Shizuku");
    expect(html).toContain(page.provisionUri.replaceAll("&", "&amp;"));
    expect(html).not.toContain(created.password);
    const token = new URL(page.provisionUri).searchParams.get("token") || "";
    book.redeem(token, "agentline.example", 5060);
    expect(book.invitePage(invite.token).status).toBe("used");
    const again = book.createInvite({ slot: 7, host: "agentline.example", port: 5060 });
    expect(book.revokeInvite(7).revoked).toBe(true);
    expect(book.invitePage(again.token).status).toBe("revoked");
  });

  it("builds a link the phone parser can read", () => {
    expect(gatewaySipPort("tls", {} as NodeJS.ProcessEnv)).toBe(5061);
    expect(gatewaySipPort("udp", {} as NodeJS.ProcessEnv)).toBe(5060);
    expect(gatewaySipHost("tls", ["89.168.127.135", "agentline.example"])).toBe("agentline.example");
    expect(() => gatewaySipHost("tls", ["89.168.127.135"])).toThrow(/TLS certificate/);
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
    expect(gatewaySipCandidates("tls", "", "89.168.127.135.nip.io")[1]).toBe("agentline.induswebagency.com");
    expect(gatewaySipHost("tls", gatewaySipCandidates("tls", "", "89.168.127.135"))).toBe("agentline.induswebagency.com");
    expect(gatewaySipHost("tls", gatewaySipCandidates("tls", "pbx.example", "89.168.127.135"))).toBe("pbx.example");
  });

  it("stores an outbound SIM and tells expired, used, revoked, and invalid invites apart", () => {
    const db = new Database(path.join(os.tmpdir(), `gw-sim-${process.pid}-${Date.now()}.db`));
    let now = new Date("2026-12-03T12:00:00.000Z");
    const book = new GatewayPhoneBook(db, () => now);
    book.create({ slot: 4 });
    expect(book.setOutboundSim(4, 1).outboundSimSlot).toBe(1);
    expect(renderGatewayOutboundSlots(book.accounts())).toContain("exten => gw04,1,Return(1)");
    expect(book.setOutboundSim(4, 0).outboundSimSlot).toBe(0);
    expect(renderGatewayOutboundSlots(book.accounts())).not.toContain("Return(1)");
    expect(() => book.setOutboundSim(4, 2)).toThrow(/SIM 1 or SIM 2/);

    const live = book.provision({ slot: 4, host: "agentline.induswebagency.com", port: 5061 });
    expect(book.classifyProvision(live.token)).toMatchObject({ ok: true, transport: "tls" });
    now = new Date("2026-12-03T13:00:00.000Z");
    expect(book.classifyProvision(live.token)).toMatchObject({ ok: false, code: "expired" });
    expect(() => book.redeem(live.token, "agentline.induswebagency.com", 5061)).toThrow(/expired/);

    now = new Date("2026-12-03T13:10:00.000Z");
    const again = book.provision({ slot: 4, host: "agentline.induswebagency.com", port: 5061 });
    book.redeem(again.token, "agentline.induswebagency.com", 5061);
    expect(book.classifyProvision(again.token).ok === false && book.classifyProvision(again.token)).toMatchObject({ code: "used" });

    const third = book.provision({ slot: 4, host: "agentline.induswebagency.com", port: 5061 });
    book.revokeInvite(4);
    expect(book.classifyProvision(third.token)).toMatchObject({ ok: false, code: "revoked" });
    expect(book.classifyProvision("not a token")).toMatchObject({ ok: false, code: "invalid" });
    expect(book.classifyProvision("abcdefghijklmnopqrstuvwxyz12")).toMatchObject({ ok: false, code: "invalid" });
  });
});

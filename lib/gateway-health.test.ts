import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { GatewayPhoneBook } from "./gateway-phones";
import { GatewayHealthBook, allowHealthPost, displaySummary, scrubHealthReport } from "./gateway-health";

describe("gateway health reports", () => {
  it("stores a redacted report and returns a queued command once", () => {
    const db = new Database(path.join(os.tmpdir(), `gw-health-${process.pid}-${Date.now()}.db`));
    const phones = new GatewayPhoneBook(db, () => new Date("2026-12-03T12:00:00.000Z"));
    const created = phones.create({ slot: 3 });
    const health = new GatewayHealthBook(db, () => new Date("2026-12-03T12:00:00.000Z"));
    health.enqueue(3, "retry_shizuku");
    const first = health.accept(created.phone.username, created.password, {
      password: created.password,
      token: "one-time-token",
      sipRegistered: true,
      shizuku: "ERROR",
      capture: false,
      logs: [`register ${created.password}`, "shizuku bind timed out", "token=one-time-token"],
    });
    expect(first.commands).toEqual(["retry_shizuku"]);
    const snap = health.snapshot(3);
    expect(snap.summary).toBe("capture_degraded");
    expect(JSON.stringify(snap)).not.toContain(created.password);
    expect(JSON.stringify(snap)).not.toContain("one-time-token");
    expect(snap.latest?.logs).toEqual(["shizuku bind timed out"]);
    expect(health.accept(created.phone.username, created.password, { sipRegistered: true, shizuku: "CONNECTED", capture: true, logs: [] }).commands).toEqual([]);
    expect(health.snapshot(3).summary).toBe("ok");
    expect(health.snapshot(3).history).toHaveLength(2);
    phones.setEnabled(3, false);
    expect(() => health.accept(created.phone.username, created.password, {})).toThrow(/sign-in failed/);
    phones.setEnabled(3, true);
    expect(() => health.accept("gw03", "wrong-password", {})).toThrow(/sign-in failed/);
    expect(() => health.enqueue(3, "reboot")).toThrow(/not allowed/);
    for (let i = 0; i < 55; i += 1) health.accept(created.phone.username, created.password, { sipRegistered: false, logs: [] });
    expect(health.snapshot(3).history).toHaveLength(50);
    expect(health.snapshot(3).summary).toBe("sip_down");
  });

  it("marks a stale report offline and scrubs secret keys", () => {
    expect(displaySummary("ok", "2026-12-03T12:00:00.000Z", new Date("2026-12-03T12:04:00.000Z"))).toBe("offline");
    expect(displaySummary("ok", null, new Date())).toBe("unknown");
    const clean = scrubHealthReport({ sipPassword: "abc", nested: { authorization: "x" }, logs: ["ok"] }, []);
    expect(clean).toEqual({ nested: {}, logs: ["ok"] });
    const burst = Array.from({ length: 80 }, (_, index) => index);
    expect(allowHealthPost(burst, 80).ok).toBe(false);
    expect(allowHealthPost(burst, 10 * 60 * 1000 + 1).ok).toBe(true);
  });
});

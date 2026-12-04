import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { GatewayPhoneBook } from "./gateway-phones";
import { GatewayHealthBook, HealthBodyTooLarge, allowHealthPost, displaySummary, healthReportReasons, healthUsernameKey, readCappedStream, rememberHealthPost, scrubHealthReport, summarizeHealthReport } from "./gateway-health";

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
    expect(healthUsernameKey("gw03")).toBe("gw03");
    expect(healthUsernameKey("not-a-phone")).toBeNull();
    const buckets = new Map<string, number[]>([["old", [0]], ["kept", [50]]]);
    expect(rememberHealthPost(buckets, "gw03", 60, { windowMs: 20, maxBuckets: 2 })).toBe(true);
    expect(buckets.has("old")).toBe(false);
    expect(rememberHealthPost(buckets, "gw04", 60, { windowMs: 20, maxBuckets: 2 })).toBe(false);
    expect(buckets.has("gw04")).toBe(false);
    expect(healthReportReasons(null)).toEqual(["This phone has not sent a health report yet."]);
    expect(healthReportReasons({
      appVersion: "1.0.6",
      shizuku: "DISCONNECTED",
      shizukuError: "binder not delivered",
      dialer: false,
      batteryLevel: 18,
      ignoringBatteryOptimizations: false,
      powerSave: true,
      sipRegistered: false,
      sipReason: "403 Forbidden",
      selfTest: { message: "The TLS handshake with agentline.induswebagency.com:5061 failed. Check automatic date & time is turned on." },
    })).toEqual([
      "App version 1.0.6.",
      "Shizuku is not connected (DISCONNECTED). binder not delivered",
      "The dialer role is not granted, so the phone cannot take the call audio.",
      "Battery is 18%. Android battery optimization is still on, so the phone may sleep and drop the gateway. Power saving is on.",
      "SIP registration failed: 403 Forbidden.",
      "The TLS handshake with agentline.induswebagency.com:5061 failed. Check automatic date & time is turned on.",
    ]);
    expect(summarizeHealthReport({ sipRegistered: true, shizuku: "CONNECTED", capture: true })).toBe("ok");
    expect(summarizeHealthReport({
      sipRegistered: true,
      shizuku: "CONNECTED",
      capture: true,
      shizukuStep: "userservice_exit",
    })).toBe("capture_degraded");
    expect(summarizeHealthReport({
      sipRegistered: true,
      shizuku: "CONNECTED",
      capture: true,
      audioFailure: "legacy: IllegalStateException: TYPE_TELEPHONY output unavailable",
    })).not.toBe("ok");
    expect(summarizeHealthReport({
      sipRegistered: true,
      shizuku: "CONNECTED",
      capture: true,
      redirectionBlocked: true,
      pstnInterceptable: false,
      manageOngoingCalls: false,
    })).toBe("call_audio");
    expect(summarizeHealthReport({
      sipRegistered: true,
      shizuku: "CONNECTED",
      capture: true,
      audioMethod: "direct",
      audioFailure: "legacy: IllegalStateException: TYPE_TELEPHONY output unavailable",
    })).toBe("call_audio");
    expect(summarizeHealthReport({
      sipRegistered: false,
      shizuku: "CONNECTED",
      capture: true,
      audioFailure: "legacy: IllegalStateException: TYPE_TELEPHONY output unavailable",
    })).toBe("sip_down");
    expect(healthReportReasons({ shizuku: "ERROR", shizukuStep: "no_permission" })).toContain(
      "Shizuku failed at no permission. On the phone, tap Grant Shizuku, or allow Agent Line Gateway in the Shizuku app.",
    );
    expect(healthReportReasons({ shizuku: "SHIZUKU_NOT_RUNNING", shizukuStep: "binder_not_received" })).toContain(
      "Shizuku failed at binder not received. Start Shizuku with Wireless debugging, open the gateway app, then tap Retry Shizuku.",
    );
    expect(healthReportReasons({ shizuku: "ERROR", shizukuStep: "userservice_start" })).toContain(
      "Shizuku failed at UserService start. Tap Retry Shizuku. Turn off battery optimization for Shizuku and this app.",
    );
    expect(healthReportReasons({ shizuku: "ERROR", shizukuStep: "userservice_exit" })).toContain(
      "Shizuku failed at UserService exit. The helper was killed. Tap Retry Shizuku and turn off battery optimization for Shizuku and this app.",
    );
    expect(healthReportReasons({
      appVersion: "1.0.7",
      shizuku: "CONNECTED",
      dialer: true,
      batteryLevel: 80,
      ignoringBatteryOptimizations: true,
      sipRegistered: true,
      audioMethod: "redirection-manual",
      audioFailure: "legacy: IllegalStateException: TYPE_TELEPHONY output unavailable",
    })).toContain("Call audio problem. Last method: redirection-manual. legacy: IllegalStateException: TYPE_TELEPHONY output unavailable");
    expect(healthReportReasons({
      shizuku: "CONNECTED",
      sipRegistered: true,
      audioSetting: "redirection",
      pstnInterceptable: false,
      manageOngoingCalls: false,
      companionOverride: false,
    }).join(" ")).toContain("pstn_interceptable=false");
    expect(healthReportReasons({
      shizuku: "CONNECTED",
      sipRegistered: true,
      audioSetting: "redirection",
      pstnInterceptable: false,
      manageOngoingCalls: false,
      companionOverride: false,
    }).join(" ")).toContain("manage_ongoing_calls=false");
    expect(healthReportReasons({
      shizuku: "CONNECTED",
      sipRegistered: true,
      audioSetting: "auto",
      companionOverride: false,
    }).join(" ")).toContain("companion_override=false");
    expect(healthReportReasons({
      shizuku: "CONNECTED",
      sipRegistered: true,
      audioSetting: "direct",
      pstnInterceptable: false,
    }).join(" ")).not.toContain("pstn_interceptable=false");
  });

  it("cancels a request body once it passes the size cap", async () => {
    let produced = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (produced >= 8_000) {
          controller.close();
          return;
        }
        produced += 1_000;
        controller.enqueue(new TextEncoder().encode("x".repeat(1_000)));
      },
    });
    await expect(readCappedStream(stream, 2_500)).rejects.toBeInstanceOf(HealthBodyTooLarge);
    expect(produced).toBeLessThan(8_000);
  });
});

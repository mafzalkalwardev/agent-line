import { createHash, timingSafeEqual } from "node:crypto";
import type Database from "better-sqlite3";
import { GatewayPhoneError } from "./gateway-phones";

export const HEALTH_COMMANDS = ["report", "retry_shizuku", "reregister_sip"] as const;
export type HealthCommand = (typeof HEALTH_COMMANDS)[number];
export type HealthSummary = "ok" | "capture_degraded" | "call_audio" | "sip_down" | "offline" | "unknown";

const MAX_LOGS = 200;
const SECRET_LINE = /password\s*[:=]|token\s*[:=]|authorization\s*[:=]|bearer\s+\S+/i;
const MAX_LOG_CHARS = 240;
const HISTORY_KEEP = 50;
const OFFLINE_AFTER_MS = 3 * 60 * 1000;
const MAX_QUEUED_COMMANDS = 5;
export const MAX_HEALTH_BYTES = 80_000;

export function allowHealthPost(
  previous: number[],
  now: number,
  limit = 80,
  windowMs = 10 * 60 * 1000,
): { ok: boolean; hits: number[] } {
  const hits = previous.filter((stamp) => now - stamp < windowMs);
  if (hits.length >= limit) return { ok: false, hits };
  hits.push(now);
  return { ok: true, hits };
}

/** Only real phone usernames get a rate-limit bucket. Arbitrary names do not. */
export function healthUsernameKey(username: string): string | null {
  return /^gw\d{2}$/.test(username) ? username : null;
}

/**
 * Record one post and drop buckets whose window has expired.
 * A new key is refused once the map is already full, so unauthenticated names cannot grow it.
 */
export function rememberHealthPost(
  buckets: Map<string, number[]>,
  key: string,
  now: number,
  options?: { limit?: number; windowMs?: number; maxBuckets?: number },
): boolean {
  const limit = options?.limit ?? 80;
  const windowMs = options?.windowMs ?? 10 * 60 * 1000;
  const maxBuckets = options?.maxBuckets ?? 100;
  for (const [name, stamps] of buckets) {
    const fresh = stamps.filter((stamp) => now - stamp < windowMs);
    if (fresh.length === 0) buckets.delete(name);
    else if (fresh.length !== stamps.length) buckets.set(name, fresh);
  }
  const existing = buckets.get(key);
  if (!existing && buckets.size >= maxBuckets) return false;
  const decision = allowHealthPost(existing ?? [], now, limit, windowMs);
  buckets.set(key, decision.hits);
  return decision.ok;
}

export class HealthBodyTooLarge extends Error {
  constructor() {
    super("That report is too large.");
  }
}

/** Read a request body and cancel the stream as soon as it passes the cap. */
export async function readCappedStream(stream: ReadableStream<Uint8Array> | null, max: number): Promise<string> {
  if (!stream) return "";
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > max) {
        await reader.cancel();
        throw new HealthBodyTooLarge();
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return text;
  } finally {
    reader.releaseLock();
  }
}

export interface HealthSnapshot {
  slot: number;
  username: string;
  summary: HealthSummary;
  reportedAt: string | null;
  latest: Record<string, unknown> | null;
  history: { reportedAt: string; summary: HealthSummary }[];
  reasons: string[];
}

export function isHealthCommand(value: string): value is HealthCommand {
  return (HEALTH_COMMANDS as readonly string[]).includes(value);
}

export function audioFailureText(report: Record<string, unknown>): string {
  return typeof report.audioFailure === "string" ? report.audioFailure.trim() : "";
}

const SHIZUKU_STEP_ERRORS = new Set(["no_permission", "binder_not_received", "userservice_start", "userservice_exit"]);

export function summarizeHealthReport(report: Record<string, unknown>): HealthSummary {
  const sipRegistered = report.sipRegistered === true;
  if (!sipRegistered) return "sip_down";
  const shizuku = typeof report.shizuku === "string" ? report.shizuku : "";
  const step = typeof report.shizukuStep === "string" ? report.shizukuStep.trim() : "";
  const capture = report.capture === true;
  if (!capture || shizuku !== "CONNECTED" || SHIZUKU_STEP_ERRORS.has(step)) return "capture_degraded";
  if (report.redirectionBlocked === true) return "call_audio";
  if (audioFailureText(report)) return "call_audio";
  return "ok";
}

export function displaySummary(summary: HealthSummary, reportedAt: string | null, now: Date): HealthSummary {
  if (!reportedAt) return "unknown";
  const age = now.getTime() - Date.parse(reportedAt);
  if (!Number.isFinite(age) || age > OFFLINE_AFTER_MS) return "offline";
  return summary;
}

/** Plain sentences for the last phone report. Empty input means the phone has not reported. */
export function healthReportReasons(report: Record<string, unknown> | null): string[] {
  if (!report) return ["This phone has not sent a health report yet."];
  const lines: string[] = [];
  const version = typeof report.appVersion === "string" ? report.appVersion.trim() : "";
  lines.push(version ? `App version ${version}.` : "The app version was not reported.");

  const shizuku = typeof report.shizuku === "string" ? report.shizuku.trim() : "";
  const shizukuError = typeof report.shizukuError === "string" ? report.shizukuError.trim() : "";
  const shizukuStep = typeof report.shizukuStep === "string" ? report.shizukuStep.trim() : "";
  if (shizuku === "CONNECTED") lines.push("Shizuku is connected.");
  else if (shizukuStep === "no_permission") {
    lines.push("Shizuku failed at no permission. On the phone, tap Grant Shizuku, or allow Agent Line Gateway in the Shizuku app.");
  } else if (shizukuStep === "binder_not_received") {
    lines.push("Shizuku failed at binder not received. Start Shizuku with Wireless debugging, open the gateway app, then tap Retry Shizuku.");
  } else if (shizukuStep === "userservice_start") {
    lines.push("Shizuku failed at UserService start. Tap Retry Shizuku. Turn off battery optimization for Shizuku and this app.");
  } else if (shizukuStep === "userservice_exit") {
    lines.push("Shizuku failed at UserService exit. The helper was killed. Tap Retry Shizuku and turn off battery optimization for Shizuku and this app.");
  } else if (!shizuku) lines.push("Shizuku has not reported.");
  else lines.push(`Shizuku is not connected (${shizuku}).${shizukuError ? ` ${shizukuError}` : ""}`);

  if (report.dialer === true) lines.push("This app is the phone's dialer.");
  else if (report.dialer === false) lines.push("The dialer role is not granted, so the phone cannot take the call audio.");
  else lines.push("The dialer role has not been reported.");

  const battery: string[] = [];
  if (typeof report.batteryLevel === "number") battery.push(`Battery is ${report.batteryLevel}%.`);
  else battery.push("Battery level was not reported.");
  if (report.ignoringBatteryOptimizations === false) {
    battery.push("Android battery optimization is still on, so the phone may sleep and drop the gateway.");
  } else if (report.ignoringBatteryOptimizations === true) {
    battery.push("Battery optimization is off for this app.");
  }
  if (report.powerSave === true) battery.push("Power saving is on.");
  lines.push(battery.join(" "));

  const sipReason = typeof report.sipReason === "string" ? report.sipReason.trim() : "";
  if (report.sipRegistered === true) lines.push("SIP is registered.");
  else lines.push(sipReason ? `SIP registration failed: ${sipReason}.` : "SIP is not registered.");

  const audioFailure = audioFailureText(report);
  const audioMethod = typeof report.audioMethod === "string" ? report.audioMethod.trim() : "";
  if (audioFailure) {
    lines.push(audioMethod ? `Call audio problem. Last method: ${audioMethod}. ${audioFailure}` : `Call audio problem. ${audioFailure}`);
  } else if (audioMethod) {
    lines.push(`Last call audio method: ${audioMethod}.`);
  }
  const setting = typeof report.audioSetting === "string" ? report.audioSetting.trim() : "";
  if (report.redirectionBlocked === true) {
    lines.push("Call redirection is blocked. redirect_audio is not reported as available.");
  }
  const probe = typeof report.pstnProbe === "string" ? report.pstnProbe.trim() : "";
  if (probe) lines.push(probe);
  if (setting === "redirection" || setting === "auto" || report.redirectionBlocked === true) {
    const gaps = redirectionGapSentences(report);
    if (gaps.length) lines.push(gaps.join(" "));
  }

  const selfTest = report.selfTest;
  if (selfTest && typeof selfTest === "object" && !Array.isArray(selfTest)) {
    const message = (selfTest as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) lines.push(message.trim());
  }
  return lines;
}

export function laterTimestamp(left: string | null, right: string | null): string | null {
  if (!left) return right;
  if (!right) return left;
  return left > right ? left : right;
}

/** Drop secret keys and blank any log line that contains a known secret. */
export function scrubHealthReport(report: unknown, secrets: string[]): Record<string, unknown> {
  const hidden = secrets.map((item) => item.trim()).filter((item) => item.length >= 4);
  const source = report && typeof report === "object" && !Array.isArray(report) ? { ...(report as Record<string, unknown>) } : {};
  const logs = Array.isArray(source.logs) ? source.logs : [];
  delete source.logs;
  const cleaned = scrubValue(source, hidden);
  if (!cleaned || typeof cleaned !== "object" || Array.isArray(cleaned)) return {};
  const body = cleaned as Record<string, unknown>;
  body.logs = logs
    .filter((line): line is string => typeof line === "string")
    .map((line) => line.slice(0, MAX_LOG_CHARS))
    .filter((line) => !SECRET_LINE.test(line) && !hidden.some((secret) => line.includes(secret)))
    .slice(-MAX_LOGS);
  return body;
}

/** Names only the call-redirection requirements this report says are missing. */
export function redirectionGapSentences(report: Record<string, unknown>): string[] {
  const gaps: string[] = [];
  if (report.pstnInterceptable === false) {
    gaps.push("pstn_interceptable=false. Turn off Wi-Fi calling and place the call on the mobile network. An idle report can read false until a mobile call is up.");
  }
  if (report.manageOngoingCalls === false) {
    gaps.push("manage_ongoing_calls=false. On the phone, tap Re-run setup so the helper allows the MANAGE_ONGOING_CALLS app op.");
  }
  if (report.companionOverride === false) {
    gaps.push("companion_override=false. Alongside dialer needs Re-run setup to add this app as a call companion. Default dialer mode does not use it.");
  }
  return gaps;
}

function scrubValue(value: unknown, secrets: string[]): unknown {
  if (typeof value === "string") {
    let text = value;
    for (const secret of secrets) text = text.split(secret).join("[redacted]");
    return text;
  }
  if (Array.isArray(value)) return value.map((item) => scrubValue(item, secrets));
  if (!value || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (/password|token|secret|authorization/i.test(key)) continue;
    out[key] = scrubValue(item, secrets);
  }
  return out;
}

function hashesEqual(left: string, right: string): boolean {
  const a = createHash("sha256").update(left).digest();
  const b = createHash("sha256").update(right).digest();
  return timingSafeEqual(a, b);
}

interface PhoneAuthRow {
  slot: number;
  username: string;
  password: string;
  enabled: number;
}

export class GatewayHealthBook {
  constructor(
    private readonly db: Database.Database,
    private readonly now = () => new Date(),
  ) {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS gateway_health (
        slot INTEGER PRIMARY KEY,
        username TEXT NOT NULL,
        reported_at TEXT NOT NULL,
        summary TEXT NOT NULL,
        report_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS gateway_health_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        slot INTEGER NOT NULL,
        reported_at TEXT NOT NULL,
        summary TEXT NOT NULL,
        report_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS gateway_health_history_slot ON gateway_health_history(slot, id);
      CREATE TABLE IF NOT EXISTS gateway_commands (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        slot INTEGER NOT NULL,
        command TEXT NOT NULL,
        created_at TEXT NOT NULL,
        delivered_at TEXT
      );
    `);
  }

  accept(username: string, password: string, report: unknown): { commands: HealthCommand[] } {
    const row = this.phone(username);
    if (!row || !row.enabled || !hashesEqual(password, row.password)) {
      throw new GatewayPhoneError("That phone sign-in failed.", 401);
    }
    const clean = scrubHealthReport(report, [password]);
    const summary = summarizeHealthReport(clean);
    const reportedAt = this.now().toISOString();
    const json = JSON.stringify(clean);
    this.db
      .prepare(
        `INSERT INTO gateway_health (slot, username, reported_at, summary, report_json)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(slot) DO UPDATE SET
           username = excluded.username,
           reported_at = excluded.reported_at,
           summary = excluded.summary,
           report_json = excluded.report_json`,
      )
      .run(row.slot, row.username, reportedAt, summary, json);
    this.db
      .prepare(
        `INSERT INTO gateway_health_history (slot, reported_at, summary, report_json) VALUES (?, ?, ?, ?)`,
      )
      .run(row.slot, reportedAt, summary, json);
    this.db
      .prepare(
        `DELETE FROM gateway_health_history
         WHERE slot = ? AND id NOT IN (
           SELECT id FROM gateway_health_history WHERE slot = ? ORDER BY id DESC LIMIT ?
         )`,
      )
      .run(row.slot, row.slot, HISTORY_KEEP);
    return { commands: this.takeCommands(row.slot) };
  }

  enqueue(slot: number, command: string): { id: number; command: HealthCommand } {
    if (!isHealthCommand(command)) throw new GatewayPhoneError("That command is not allowed.");
    const phone = this.db.prepare("SELECT slot FROM gateway_phones WHERE slot = ?").get(slot) as { slot: number } | undefined;
    if (!phone) throw new GatewayPhoneError("That line has no gateway phone.", 404);
    const waiting = this.db
      .prepare("SELECT COUNT(*) AS n FROM gateway_commands WHERE slot = ? AND delivered_at IS NULL")
      .get(slot) as { n: number };
    if (waiting.n >= MAX_QUEUED_COMMANDS) throw new GatewayPhoneError("That phone already has pending commands.", 409);
    const createdAt = this.now().toISOString();
    const result = this.db
      .prepare("INSERT INTO gateway_commands (slot, command, created_at) VALUES (?, ?, ?)")
      .run(slot, command, createdAt);
    return { id: Number(result.lastInsertRowid), command };
  }

  snapshot(slot: number): HealthSnapshot {
    const latest = this.db.prepare("SELECT * FROM gateway_health WHERE slot = ?").get(slot) as
      | { username: string; reported_at: string; summary: string; report_json: string }
      | undefined;
    const history = this.db
      .prepare(
        "SELECT reported_at, summary FROM gateway_health_history WHERE slot = ? ORDER BY id DESC LIMIT ?",
      )
      .all(slot, HISTORY_KEEP) as { reported_at: string; summary: string }[];
    const summary = displaySummary((latest?.summary as HealthSummary) ?? "unknown", latest?.reported_at ?? null, this.now());
    return {
      slot,
      username: latest?.username ?? "",
      summary,
      reportedAt: latest?.reported_at ?? null,
      latest: latest ? (JSON.parse(latest.report_json) as Record<string, unknown>) : null,
      history: history.map((row) => ({ reportedAt: row.reported_at, summary: row.summary as HealthSummary })),
      reasons: healthReportReasons(latest ? (JSON.parse(latest.report_json) as Record<string, unknown>) : null),
    };
  }

  summaries(): Map<number, { summary: HealthSummary; reportedAt: string | null; reasons: string[] }> {
    const rows = this.db.prepare("SELECT slot, reported_at, summary, report_json FROM gateway_health").all() as {
      slot: number;
      reported_at: string;
      summary: string;
      report_json: string;
    }[];
    return new Map(
      rows.map((row) => [
        row.slot,
        {
          summary: displaySummary(row.summary as HealthSummary, row.reported_at, this.now()),
          reportedAt: row.reported_at,
          reasons: healthReportReasons(JSON.parse(row.report_json) as Record<string, unknown>),
        },
      ]),
    );
  }

  private takeCommands(slot: number): HealthCommand[] {
    const rows = this.db
      .prepare("SELECT id, command FROM gateway_commands WHERE slot = ? AND delivered_at IS NULL ORDER BY id")
      .all(slot) as { id: number; command: string }[];
    if (rows.length === 0) return [];
    const stamp = this.now().toISOString();
    const mark = this.db.prepare("UPDATE gateway_commands SET delivered_at = ? WHERE id = ?");
    for (const row of rows) mark.run(stamp, row.id);
    return rows.map((row) => row.command).filter(isHealthCommand);
  }

  private phone(username: string): PhoneAuthRow | undefined {
    if (!/^gw\d{2}$/.test(username)) return undefined;
    return this.db.prepare("SELECT slot, username, password, enabled FROM gateway_phones WHERE username = ?").get(username) as
      | PhoneAuthRow
      | undefined;
  }
}

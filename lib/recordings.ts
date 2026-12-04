import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import type { AppDb } from "./db";
import { callRecordingAccessLog, callRecordings, settings } from "./schema";

export function recordingDir(db: AppDb): string {
  const row = db.select().from(settings).where(eq(settings.key, "recording_dir")).get();
  const relative = row?.value?.trim() || "data/recordings";
  return path.isAbsolute(relative) ? relative : path.join(process.cwd(), relative);
}

export function retentionDays(db: AppDb): number {
  const row = db.select().from(settings).where(eq(settings.key, "recording_retention_days")).get();
  const n = Number(row?.value ?? 90);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 90;
}

export function agentRecordingsAllowed(db: AppDb): boolean {
  const row = db.select().from(settings).where(eq(settings.key, "agent_recordings_allowed")).get();
  return row?.value === "1";
}

export function recordingDisclaimerEnabled(db: AppDb): boolean {
  const row = db.select().from(settings).where(eq(settings.key, "recording_disclaimer_enabled")).get();
  return row?.value !== "0";
}

export function recordingFileForCall(callId: number, dir: string): string {
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `call-${callId}-${Date.now()}.wav`);
}

/** Warn when recordings exceed this or partition free space falls below the floor. */
export const RECORDING_WARN_USAGE_BYTES = 5 * 1024 ** 3;
export const RECORDING_WARN_FREE_BYTES = 1024 ** 3;

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

export function partitionFreeBytes(dir: string): number | null {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const stat = fs.statfsSync(dir);
    return stat.bfree * stat.bsize;
  } catch {
    return null;
  }
}

export function asteriskIdsFromPasswd(text: string): { uid: number; gid: number } | null {
  const line = text.split("\n").find((row) => row.startsWith("asterisk:"));
  if (!line) return null;
  const parts = line.split(":");
  const uid = Number(parts[2]);
  const gid = Number(parts[3]);
  if (!Number.isInteger(uid) || !Number.isInteger(gid)) return null;
  return { uid, gid };
}

/** True when the directory mode lets the asterisk user create a recording file. */
export function asteriskCanWriteDir(
  mode: number,
  uid: number,
  gid: number,
  asteriskUid: number,
  asteriskGid: number,
): boolean {
  if (uid === asteriskUid && (mode & 0o200) !== 0) return true;
  if (gid === asteriskGid && (mode & 0o020) !== 0) return true;
  return (mode & 0o002) !== 0;
}

export function recordingWriteWarning(input: {
  dir: string;
  exists: boolean;
  mode?: number;
  uid?: number;
  gid?: number;
  asteriskUid: number | null;
  asteriskGid: number | null;
}): string | null {
  if (input.asteriskUid === null || input.asteriskGid === null) return null;
  if (!input.exists || input.mode === undefined || input.uid === undefined || input.gid === undefined) {
    return `Asterisk cannot write call recordings in ${input.dir} because that directory is missing. Run sudo scripts/ensure-recording-dir.sh.`;
  }
  if (asteriskCanWriteDir(input.mode, input.uid, input.gid, input.asteriskUid, input.asteriskGid)) return null;
  return `Asterisk cannot write call recordings in ${input.dir}. The directory is not writable by user asterisk, so MixMonitor fails and the recording stays empty. Run sudo scripts/ensure-recording-dir.sh.`;
}

export function recordingDiskWarning(dir: string, usageBytes: number): { warn: boolean; message: string } {
  const free = partitionFreeBytes(dir);
  if (free !== null && free < RECORDING_WARN_FREE_BYTES) {
    return {
      warn: true,
      message: `Low disk space on the server (${formatBytes(free)} free). Prune or expand storage before recordings fail.`,
    };
  }
  if (usageBytes >= RECORDING_WARN_USAGE_BYTES) {
    return {
      warn: true,
      message: `Call recordings use ${formatBytes(usageBytes)} (over ${formatBytes(RECORDING_WARN_USAGE_BYTES)}). Check retention or free disk.`,
    };
  }
  return { warn: false, message: "" };
}

export function setSetting(db: AppDb, key: string, value: string): void {
  const existing = db.select().from(settings).where(eq(settings.key, key)).get();
  if (existing) db.update(settings).set({ value }).where(eq(settings.key, key)).run();
  else db.insert(settings).values({ key, value }).run();
}

export function diskUsageBytes(dir: string): number {
  if (!fs.existsSync(dir)) return 0;
  let total = 0;
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    try {
      const stat = fs.statSync(full);
      if (stat.isFile()) total += stat.size;
    } catch {
      // skip
    }
  }
  return total;
}

export function logRecordingAccess(db: AppDb, callId: number, userId: number, action: "play" | "download"): void {
  db.insert(callRecordingAccessLog)
    .values({ callId, userId, action, createdAt: new Date().toISOString() })
    .run();
}

export function getRecordingRow(db: AppDb, callId: number) {
  return db.select().from(callRecordings).where(eq(callRecordings.callId, callId)).get();
}

export function pruneOldRecordings(db: AppDb, now = new Date()): { removed: number; freedBytes: number } {
  const dir = recordingDir(db);
  const days = retentionDays(db);
  const cutoff = now.getTime() - days * 86_400_000;
  let removed = 0;
  let freedBytes = 0;
  const rows = db.select().from(callRecordings).all();
  for (const row of rows) {
    const ended = row.endedAt ? Date.parse(row.endedAt) : Date.parse(row.startedAt ?? "");
    if (!Number.isFinite(ended) || ended >= cutoff) continue;
    try {
      if (fs.existsSync(row.filePath)) {
        const size = fs.statSync(row.filePath).size;
        fs.unlinkSync(row.filePath);
        freedBytes += size;
      }
    } catch {
      // keep db row if unlink fails
    }
    db.delete(callRecordings).where(eq(callRecordings.id, row.id)).run();
    removed += 1;
  }
  return { removed, freedBytes };
}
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
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  username: text("username").notNull().unique(),
  displayName: text("display_name").notNull(),
  passwordHash: text("password_hash").notNull(),
  role: text("role").notNull(),
  sipUsername: text("sip_username").notNull().unique(),
  sipPassword: text("sip_password").notNull(),
  simSlot: integer("sim_slot"),
  /** Server-side id of the one login that is allowed to act as this user. */
  activeSessionId: text("active_session_id"),
});

export const sims = sqliteTable("sims", {
  slot: integer("slot").primaryKey(),
  e164: text("e164").notNull().default(""),
  dialPrefix: text("dial_prefix").notNull().default(""),
  isPrimary: integer("is_primary", { mode: "boolean" }).notNull().default(false),
});

export const customers = sqliteTable("customers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  mobile: text("mobile").notNull().unique(),
  city: text("city").notNull().default(""),
  orderRef: text("order_ref").notNull().default(""),
  notes: text("notes").notNull().default(""),
  createdAt: text("created_at").notNull(),
});

export const calls = sqliteTable("calls", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  agentId: integer("agent_id"),
  customerId: integer("customer_id"),
  direction: text("direction").notNull(),
  simSlot: integer("sim_slot"),
  simNumber: text("sim_number").notNull().default(""),
  remoteNumber: text("remote_number").notNull().default(""),
  startedAt: text("started_at").notNull(),
  answeredAt: text("answered_at"),
  endedAt: text("ended_at"),
  talkSecondsVerified: integer("talk_seconds_verified", { mode: "boolean" }).notNull().default(false),
  callStatus: text("call_status"),
  disposition: text("disposition"),
  outcome: text("outcome"),
  outcomeNote: text("outcome_note").notNull().default(""),
  outcomeSetAt: text("outcome_set_at"),
  outcomeSetBy: integer("outcome_set_by"),
  note: text("note").notNull().default(""),
});

export const callOutcomeHistory = sqliteTable("call_outcome_history", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  callId: integer("call_id").notNull(),
  userId: integer("user_id").notNull(),
  outcome: text("outcome"),
  note: text("note").notNull().default(""),
  createdAt: text("created_at").notNull(),
});

export const callRecordings = sqliteTable("call_recordings", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  callId: integer("call_id").notNull().unique(),
  filePath: text("file_path").notNull(),
  format: text("format").notNull().default("wav"),
  bytes: integer("bytes"),
  startedAt: text("started_at"),
  endedAt: text("ended_at"),
  status: text("status").notNull().default("pending"),
  error: text("error").notNull().default(""),
});

export const callRecordingAccessLog = sqliteTable("call_recording_access_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  callId: integer("call_id").notNull(),
  userId: integer("user_id").notNull(),
  action: text("action").notNull(),
  createdAt: text("created_at").notNull(),
});

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export const deskSessions = sqliteTable("desk_sessions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").notNull(),
  loginAt: text("login_at").notNull(),
  logoutAt: text("logout_at"),
  lastHeartbeatAt: text("last_heartbeat_at").notNull(),
  activeSeconds: integer("active_seconds").notNull().default(0),
  idleSeconds: integer("idle_seconds").notNull().default(0),
  closeReason: text("close_reason"),
  pendingCloseAt: text("pending_close_at"),
});

export const deskActivitySegments = sqliteTable("desk_activity_segments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  sessionId: integer("session_id").notNull(),
  userId: integer("user_id").notNull(),
  startedAt: text("started_at").notNull(),
  endedAt: text("ended_at"),
  segmentType: text("segment_type").notNull(),
  lastHeartbeatAt: text("last_heartbeat_at").notNull(),
});

export type UserRow = typeof users.$inferSelect;
export type SimRow = typeof sims.$inferSelect;
export type CustomerRow = typeof customers.$inferSelect;
export type CallRow = typeof calls.$inferSelect;
export type DeskSessionRow = typeof deskSessions.$inferSelect;
export type DeskActivitySegmentRow = typeof deskActivitySegments.$inferSelect;

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL,
  sip_username TEXT NOT NULL UNIQUE,
  sip_password TEXT NOT NULL,
  sim_slot INTEGER
);
CREATE TABLE IF NOT EXISTS sims (
  slot INTEGER PRIMARY KEY,
  e164 TEXT NOT NULL DEFAULT '',
  dial_prefix TEXT NOT NULL DEFAULT '',
  is_primary INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  mobile TEXT NOT NULL UNIQUE,
  city TEXT NOT NULL DEFAULT '',
  order_ref TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS calls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  agent_id INTEGER,
  customer_id INTEGER,
  direction TEXT NOT NULL,
  sim_slot INTEGER,
  sim_number TEXT NOT NULL DEFAULT '',
  remote_number TEXT NOT NULL DEFAULT '',
  started_at TEXT NOT NULL,
  ended_at TEXT,
  disposition TEXT,
  note TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

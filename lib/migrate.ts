import type Database from "better-sqlite3";

const MIGRATIONS: { id: string; sql: string }[] = [
  {
    id: "001_talk_timer",
    sql: `
ALTER TABLE calls ADD COLUMN answered_at TEXT;
ALTER TABLE calls ADD COLUMN talk_seconds_verified INTEGER NOT NULL DEFAULT 0;
ALTER TABLE calls ADD COLUMN call_status TEXT;
`,
  },
  {
    id: "002_outcome",
    sql: `
ALTER TABLE calls ADD COLUMN outcome TEXT;
ALTER TABLE calls ADD COLUMN outcome_note TEXT NOT NULL DEFAULT '';
ALTER TABLE calls ADD COLUMN outcome_set_at TEXT;
ALTER TABLE calls ADD COLUMN outcome_set_by INTEGER;
CREATE TABLE IF NOT EXISTS call_outcome_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  call_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  outcome TEXT,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS call_outcome_history_call_id ON call_outcome_history(call_id);
`,
  },
  {
    id: "003_report_indexes",
    sql: `
CREATE INDEX IF NOT EXISTS calls_started_at ON calls(started_at);
CREATE INDEX IF NOT EXISTS calls_agent_started ON calls(agent_id, started_at);
CREATE INDEX IF NOT EXISTS calls_outcome ON calls(outcome);
`,
  },
  {
    id: "004_recordings",
    sql: `
CREATE TABLE IF NOT EXISTS call_recordings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  call_id INTEGER NOT NULL UNIQUE,
  file_path TEXT NOT NULL,
  format TEXT NOT NULL DEFAULT 'wav',
  bytes INTEGER,
  started_at TEXT,
  ended_at TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  error TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS call_recording_access_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  call_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  action TEXT NOT NULL,
  created_at TEXT NOT NULL
);
INSERT OR IGNORE INTO settings (key, value) VALUES ('business_timezone', 'Asia/Karachi');
INSERT OR IGNORE INTO settings (key, value) VALUES ('recording_retention_days', '90');
INSERT OR IGNORE INTO settings (key, value) VALUES ('agent_recordings_allowed', '0');
INSERT OR IGNORE INTO settings (key, value) VALUES ('recording_disclaimer_enabled', '1');
INSERT OR IGNORE INTO settings (key, value) VALUES ('recording_dir', 'data/recordings');
`,
  },
  {
    id: "005_gateway_outbound_sim_slot",
    sql: `
ALTER TABLE gateway_phones ADD COLUMN outbound_sim_slot INTEGER NOT NULL DEFAULT 0;
ALTER TABLE gateway_phones ADD COLUMN retired_token_hash TEXT;
ALTER TABLE gateway_phones ADD COLUMN retired_token_reason TEXT;
`,
  },
  {
    id: "006_desk_activity",
    sql: `
CREATE TABLE IF NOT EXISTS desk_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  login_at TEXT NOT NULL,
  logout_at TEXT,
  last_heartbeat_at TEXT NOT NULL,
  active_seconds INTEGER NOT NULL DEFAULT 0,
  idle_seconds INTEGER NOT NULL DEFAULT 0,
  close_reason TEXT,
  pending_close_at TEXT
);
CREATE TABLE IF NOT EXISTS desk_activity_segments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  segment_type TEXT NOT NULL,
  last_heartbeat_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS desk_sessions_user_open ON desk_sessions(user_id, logout_at);
CREATE INDEX IF NOT EXISTS desk_sessions_login ON desk_sessions(login_at);
CREATE INDEX IF NOT EXISTS desk_segments_session ON desk_activity_segments(session_id);
CREATE INDEX IF NOT EXISTS desk_segments_user_started ON desk_activity_segments(user_id, started_at);
`,
  },
  {
    id: "007_active_session",
    sql: `
ALTER TABLE users ADD COLUMN active_session_id TEXT;
`,
  },
  {
    id: "008_audit_log",
    sql: `
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  actor_id INTEGER,
  actor_username TEXT NOT NULL,
  action TEXT NOT NULL,
  subject_type TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS audit_log_created ON audit_log(created_at);
`,
  },
];

export function runMigrations(sqlite: Database.Database): void {
  sqlite.exec(`
CREATE TABLE IF NOT EXISTS schema_migrations (
  id TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL
);
`);
  const applied = new Set(
    (sqlite.prepare("SELECT id FROM schema_migrations").all() as { id: string }[]).map((row) => row.id),
  );
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.id)) continue;
    for (const statement of migration.sql
      .split(";")
      .map((part) => part.trim())
      .filter(Boolean)) {
      try {
        sqlite.exec(statement);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        // gateway_phones is created on first use, so this column can be added before that table exists.
        if (message.includes("duplicate column")) continue;
        if (message.includes("no such table") && statement.includes("gateway_phones")) continue;
        throw error;
      }
    }
    sqlite
      .prepare("INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)")
      .run(migration.id, new Date().toISOString());
  }
}
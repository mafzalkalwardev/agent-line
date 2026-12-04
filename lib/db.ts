import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { runMigrations } from "./migrate";
import * as schema from "./schema";
import { SCHEMA_SQL } from "./schema";

export type AppDb = BetterSQLite3Database<typeof schema>;

export function openDatabase(file: string): AppDb {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const sqlite = new Database(file);
  sqlite.pragma("journal_mode = WAL");
  const db = drizzle(sqlite, { schema });
  sqlite.exec(SCHEMA_SQL);
  const columns = sqlite.prepare("PRAGMA table_info(users)").all() as { name: string }[];
  if (!columns.some((column) => column.name === "sim_slot")) {
    sqlite.exec("ALTER TABLE users ADD COLUMN sim_slot INTEGER");
  }
  sqlite.exec("CREATE UNIQUE INDEX IF NOT EXISTS users_sim_slot ON users(sim_slot) WHERE sim_slot IS NOT NULL");
  runMigrations(sqlite);
  return db;
}

let singleton: AppDb | undefined;

export function getDb(): AppDb {
  if (!singleton) {
    const file = process.env.DATABASE_PATH || path.join(process.cwd(), "data", "agent-line.db");
    singleton = openDatabase(file);
  }
  return singleton;
}

export function closeDatabase(): void {
  const current = singleton as (AppDb & { $client?: { close: () => void } }) | undefined;
  singleton = undefined;
  current?.$client?.close();
}

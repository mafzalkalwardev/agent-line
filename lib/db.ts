import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema";
import { SCHEMA_SQL } from "./schema";

export type AppDb = BetterSQLite3Database<typeof schema>;

export function openDatabase(file: string): AppDb {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const sqlite = new Database(file);
  sqlite.pragma("journal_mode = WAL");
  const db = drizzle(sqlite, { schema });
  sqlite.exec(SCHEMA_SQL);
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

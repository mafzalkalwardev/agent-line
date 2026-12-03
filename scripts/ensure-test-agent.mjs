#!/usr/bin/env node
/**
 * Create or update a test agent for desk QA. Run on the server host with env loaded.
 * Usage: ADMIN_PASSWORD=… TEST_AGENT_PASSWORD=… node scripts/ensure-test-agent.mjs
 */
import Database from "better-sqlite3";
import { randomBytes, scryptSync } from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dbPath = process.env.AGENT_LINE_DB ?? path.join(root, "data", "agent-line.db");

const USERNAME = process.env.TEST_AGENT_USERNAME ?? "testagent";
const DISPLAY = process.env.TEST_AGENT_DISPLAY_NAME ?? "Test agent";
const PASSWORD = process.env.TEST_AGENT_PASSWORD;
const SIM_SLOT = Number(process.env.TEST_AGENT_SIM_SLOT ?? "1");

if (!PASSWORD || PASSWORD.length < 8) {
  console.error("Set TEST_AGENT_PASSWORD (at least 8 characters).");
  process.exit(1);
}

function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 32).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

const db = new Database(dbPath);
const existing = db.prepare("SELECT id, username FROM users WHERE username = ?").get(USERNAME);
const hash = hashPassword(PASSWORD);
const sipPassword = randomBytes(12).toString("hex");

if (existing) {
  db.prepare("UPDATE users SET display_name = ?, password_hash = ?, role = 'agent', sim_slot = ? WHERE id = ?").run(
    DISPLAY,
    hash,
    SIM_SLOT,
    existing.id,
  );
  console.log(`Updated agent ${USERNAME} (id ${existing.id}), sim slot ${SIM_SLOT}.`);
} else {
  const result = db
    .prepare(
      "INSERT INTO users (username, display_name, password_hash, role, sip_username, sip_password, sim_slot) VALUES (?, ?, ?, 'agent', ?, ?, ?)",
    )
    .run(USERNAME, DISPLAY, hash, USERNAME, sipPassword, SIM_SLOT);
  console.log(`Created agent ${USERNAME} (id ${result.lastInsertRowid}), sim slot ${SIM_SLOT}.`);
}

const sim = db.prepare("SELECT e164 FROM sims WHERE slot = ?").get(SIM_SLOT);
if (!sim?.e164) {
  console.warn(`Warning: SIM slot ${SIM_SLOT} has no number saved — assign a line in Admin → SIM lines before testing calls.`);
}

console.log("Sign in on the same URL as admin, using this agent username (not the admin account).");
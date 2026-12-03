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
function pickSimSlot(db, username) {
  const wanted = Number(process.env.TEST_AGENT_SIM_SLOT ?? "0");
  if (wanted >= 1 && wanted <= 10) {
    const sim = db.prepare("SELECT slot, e164 FROM sims WHERE slot = ?").get(wanted);
    if (!sim?.e164) return { slot: wanted, warn: `SIM slot ${wanted} has no number yet.` };
    const holder = db.prepare("SELECT username FROM users WHERE sim_slot = ? AND username != ?").get(wanted, username);
    if (holder) {
      db.prepare("UPDATE users SET sim_slot = NULL WHERE username = ?").run(holder.username);
      console.log(`Cleared line ${wanted} from ${holder.username} for test agent.`);
    }
    return { slot: wanted };
  }
  const row = db
    .prepare(
      `SELECT s.slot FROM sims s
       WHERE s.e164 != ''
         AND s.slot NOT IN (SELECT sim_slot FROM users WHERE sim_slot IS NOT NULL AND username != ?)
       ORDER BY s.is_primary DESC, s.slot ASC LIMIT 1`,
    )
    .get(username);
  if (row) return { slot: row.slot };
  const any = db.prepare("SELECT slot FROM sims WHERE e164 != '' ORDER BY slot LIMIT 1").get();
  if (any) return { slot: any.slot, warn: "No free line — assigning a busy slot; clear agents in admin if needed." };
  return { slot: null, warn: "No SIM numbers saved — assign in Admin → SIM lines first." };
}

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
const { slot: SIM_SLOT, warn: slotWarn } = pickSimSlot(db, USERNAME);

if (existing) {
  if (SIM_SLOT !== null) {
    const holder = db.prepare("SELECT username FROM users WHERE sim_slot = ? AND id != ?").get(SIM_SLOT, existing.id);
    if (holder) {
      db.prepare("UPDATE users SET sim_slot = NULL WHERE username = ?").run(holder.username);
      console.log(`Cleared line ${SIM_SLOT} from ${holder.username} for test agent.`);
    }
  }
  db.prepare("UPDATE users SET display_name = ?, password_hash = ?, role = 'agent', sim_slot = ? WHERE id = ?").run(
    DISPLAY,
    hash,
    SIM_SLOT,
    existing.id,
  );
  console.log(`Updated agent ${USERNAME} (id ${existing.id}), sim slot ${SIM_SLOT ?? "none"}.`);
} else {
  const result = db
    .prepare(
      "INSERT INTO users (username, display_name, password_hash, role, sip_username, sip_password, sim_slot) VALUES (?, ?, ?, 'agent', ?, ?, ?)",
    )
    .run(USERNAME, DISPLAY, hash, USERNAME, sipPassword, SIM_SLOT);
  console.log(`Created agent ${USERNAME} (id ${result.lastInsertRowid}), sim slot ${SIM_SLOT ?? "none"}.`);
}

if (slotWarn) console.warn(`Warning: ${slotWarn}`);
if (SIM_SLOT != null) {
  const sim = db.prepare("SELECT e164 FROM sims WHERE slot = ?").get(SIM_SLOT);
  if (!sim?.e164) {
    console.warn(`Warning: SIM slot ${SIM_SLOT} has no number saved — assign a line in Admin → SIM lines before testing calls.`);
  }
}

console.log("Sign in on the same URL as admin, using this agent username (not the admin account).");
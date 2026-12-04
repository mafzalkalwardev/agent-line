import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { AuditLog } from "./audit";
import { openDatabase } from "./db";
import { sqliteClient } from "./gateway-phones";
import { HttpError, Runtime } from "./runtime";
import { sims, users } from "./schema";

const actor = { id: 1, username: "admin" };

function setup() {
  process.env.AGENT_LINE_DISABLE_AMI = "1";
  process.env.AGENT_LINE_DISABLE_AUDIO = "1";
  process.env.SESSION_SECRET = "test-session-secret";
  const dir = path.join(os.tmpdir(), `agent-line-assign-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  process.env.AGENT_LINE_ASTERISK_ROOT = dir;
  const file = path.join(dir, "agent-line.db");
  const db = openDatabase(file);
  const runtime = new Runtime(db);
  runtime.db.update(sims).set({ e164: "+923001112233" }).where(eq(sims.slot, 2)).run();
  return { runtime };
}

describe("desk line assignment", () => {
  it("refuses a missing gateway phone, then unassigns the user when that phone is deleted", () => {
    const { runtime } = setup();
    const agent = runtime.createAgent(
      { username: "sara", displayName: "Sara", password: "password12" },
      actor,
    );
    expect(() => runtime.assignSim(agent.id, 2, actor)).toThrow(HttpError);
    try {
      runtime.assignSim(agent.id, 2, actor);
    } catch (error) {
      expect(error).toBeInstanceOf(HttpError);
      expect((error as HttpError).message).toMatch(/no gateway phone/);
    }
    runtime.createGatewayPhone(2, "tls", actor);
    const assigned = runtime.assignSim(agent.id, 2, actor);
    expect(assigned.simSlot).toBe(2);

    const removed = runtime.removeGatewayPhone(2, actor);
    expect(removed.unassigned).toEqual(["Sara"]);
    const after = runtime.db.select().from(users).where(eq(users.id, agent.id)).get();
    expect(after?.simSlot).toBeNull();

    const entries = new AuditLog(sqliteClient(runtime.db)).list(20);
    const dumped = JSON.stringify(entries);
    expect(dumped).not.toMatch(/password\s*[:=]|token\s*[:=]/i);
    expect(entries.some((entry) => entry.action === "delete" && entry.actorUsername === "admin")).toBe(true);
    expect(entries.some((entry) => entry.detail.includes("Unassigned sara because line 2 was deleted."))).toBe(true);
    expect(entries.some((entry) => entry.action === "create" && entry.subjectType === "gateway_phone")).toBe(true);
  });
});

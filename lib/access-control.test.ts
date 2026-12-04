import { createHmac } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { hashPassword, readSession, signSession } from "./auth";
import { openDatabase } from "./db";
import { dispatch } from "./http";
import { Runtime } from "./runtime";
import { SIGNED_OUT_ELSEWHERE } from "./session-message";
import { calls, deskActivitySegments, deskSessions, sims, users } from "./schema";

const OWN = "+923001110001";
const FOREIGN = "+923009991111";

function setup() {
  process.env.SESSION_SECRET = "test-session-secret";
  process.env.AGENT_LINE_DISABLE_AMI = "1";
  process.env.AGENT_LINE_DISABLE_AUDIO = "1";
  const file = path.join(
    os.tmpdir(),
    `agent-line-access-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.db`,
  );
  const db = openDatabase(file);
  for (let slot = 1; slot <= 10; slot += 1) {
    db.insert(sims)
      .values({
        slot,
        e164: slot === 2 ? OWN : slot === 4 ? FOREIGN : "",
        dialPrefix: "",
        isPrimary: slot === 1,
      })
      .run();
  }
  const insertUser = (username: string, role: string, simSlot: number | null) =>
    db
      .insert(users)
      .values({
        username,
        displayName: username,
        passwordHash: hashPassword("secret-pass"),
        role,
        sipUsername: username,
        sipPassword: "sip-test-value",
        simSlot,
      })
      .returning()
      .get()!;
  const desk = insertUser("desk", "agent", 2);
  const other = insertUser("other", "agent", 4);
  const admin = insertUser("admin", "admin", null);
  const runtime = new Runtime(db);
  const holder = globalThis as { agentLine?: Runtime };
  holder.agentLine = runtime;
  return { db, runtime, desk, other, admin, holder };
}

async function callApi(token: string | null, path: string, method = "GET") {
  const headers = new Headers();
  if (token) headers.set("cookie", `agent_line=${token}`);
  const response = await dispatch(new Request(`http://desk.local/api/${path}`, { method, headers }), path.split("/"));
  const text = await response.text();
  return { status: response.status, text };
}

describe("session tokens", () => {
  it("requires a server session id", () => {
    const token = signSession(4, "session-a", "secret");
    expect(readSession(token, "secret")).toEqual({ uid: 4, sid: "session-a" });
    const body = Buffer.from(JSON.stringify({ uid: 4, exp: Date.now() + 60_000 })).toString("base64url");
    const sig = createHmac("sha256", "secret").update(body).digest("base64url");
    expect(readSession(`${body}.${sig}`, "secret")).toBeNull();
  });
});

describe("newest login wins", () => {
  it("revokes the previous desk session, closes the timer, and ends the open call", async () => {
    const { db, runtime, desk, other, holder } = setup();
    try {
      const first = runtime.login("desk", "secret-pass");
      runtime.deskHeartbeat(desk.id, { presence: "active" }, new Date());
      const open = db
        .insert(calls)
        .values({
          agentId: desk.id,
          direction: "outbound",
          simSlot: 2,
          simNumber: OWN,
          remoteNumber: "+923000000099",
          startedAt: new Date().toISOString(),
          note: "",
          outcomeNote: "",
          callStatus: "in_progress",
        })
        .returning()
        .get()!;
      const otherCall = db
        .insert(calls)
        .values({
          agentId: other.id,
          direction: "outbound",
          simSlot: 4,
          simNumber: FOREIGN,
          remoteNumber: "+923000000088",
          startedAt: new Date().toISOString(),
          note: "",
          outcomeNote: "",
          callStatus: "in_progress",
        })
        .returning()
        .get()!;

      const response = await dispatch(
        new Request("http://desk.local/api/events", { headers: { cookie: `agent_line=${first.token}` } }),
        ["events"],
      );
      const reader = response.body!.getReader();
      const decoder = new TextDecoder();
      const opened = await reader.read();
      const openedText = decoder.decode(opened.value);
      expect(openedText).toContain(OWN);
      expect(openedText).not.toContain(FOREIGN);

      const second = runtime.login("desk", "secret-pass");
      let revokedText = "";
      for (let attempt = 0; attempt < 4 && !revokedText.includes("signed_out_elsewhere"); attempt += 1) {
        const revoked = await Promise.race([
          reader.read(),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error("event stream did not close")), 2000)),
        ]);
        revokedText += decoder.decode(revoked.value);
      }
      expect(revokedText).toContain("signed_out_elsewhere");
      expect(revokedText).toContain(SIGNED_OUT_ELSEWHERE);

      const stale = await callApi(first.token, "me");
      expect(stale.status).toBe(401);
      expect(stale.text).toContain(SIGNED_OUT_ELSEWHERE);
      expect(JSON.parse(stale.text).error).toBe("signed_out_elsewhere");

      const current = await callApi(second.token, "me");
      expect(current.status).toBe(200);
      expect(current.text).toContain(OWN);
      expect(current.text).not.toContain(FOREIGN);

      const session = db.select().from(deskSessions).all()[0];
      expect(session?.closeReason).toBe("signed_in_elsewhere");
      expect(session?.logoutAt).toBeTruthy();
      const segment = db.select().from(deskActivitySegments).where(eq(deskActivitySegments.sessionId, session!.id)).get();
      expect(segment?.endedAt).toBeTruthy();

      const ended = db.select().from(calls).where(eq(calls.id, open.id)).get();
      expect(ended?.endedAt).toBeTruthy();
      const stillOpen = db.select().from(calls).where(eq(calls.id, otherCall.id)).get();
      expect(stillOpen?.endedAt).toBeNull();
    } finally {
      delete holder.agentLine;
    }
  });

  it("applies the same single session to admins", async () => {
    const { runtime, holder } = setup();
    try {
      const first = runtime.login("admin", "secret-pass");
      const second = runtime.login("admin", "secret-pass");
      const stale = await callApi(first.token, "me");
      expect(stale.status).toBe(401);
      expect(stale.text).toContain(SIGNED_OUT_ELSEWHERE);
      const current = await callApi(second.token, "admin/lines");
      expect(current.status).toBe(200);
      expect(current.text).toContain(FOREIGN);
      expect(runtime.authenticate(second.token).user?.role).toBe("admin");
    } finally {
      delete holder.agentLine;
    }
  });
});

describe("desk line scope", () => {
  it("does not let a desk user fetch another line's number", async () => {
    const { db, runtime, desk, other, holder } = setup();
    try {
      const session = runtime.login("desk", "secret-pass");
      db.insert(calls)
        .values({
          agentId: desk.id,
          direction: "outbound",
          simSlot: 4,
          simNumber: FOREIGN,
          remoteNumber: "+923000000077",
          startedAt: new Date().toISOString(),
          endedAt: new Date().toISOString(),
          note: "",
          outcomeNote: "",
          callStatus: "no_answer",
        })
        .run();
      const hidden = db
        .insert(calls)
        .values({
          agentId: other.id,
          direction: "inbound",
          simSlot: 4,
          simNumber: FOREIGN,
          remoteNumber: "+923000000066",
          startedAt: new Date().toISOString(),
          endedAt: new Date().toISOString(),
          note: "",
          outcomeNote: "",
          callStatus: "answered",
        })
        .returning()
        .get()!;

      const channels = await callApi(session.token, "channels");
      expect(channels.status).toBe(200);
      expect(channels.text).toContain(OWN);
      expect(channels.text).not.toContain(FOREIGN);
      const board = JSON.parse(channels.text) as { channels: { slot: number }[]; gatewayPhoneSlots: number[] };
      expect(board.channels.map((channel) => channel.slot)).toEqual([2]);
      expect(board.gatewayPhoneSlots.every((slot) => slot === 2)).toBe(true);

      const history = await callApi(session.token, "calls");
      expect(history.status).toBe(200);
      expect(history.text).not.toContain(FOREIGN);
      expect(history.text).not.toContain("+923000000066");

      const recording = await callApi(session.token, `calls/${hidden.id}/recording`);
      expect(recording.status).toBe(403);
      expect(recording.text).not.toContain(FOREIGN);

      for (const path of ["admin/lines", "admin/sims", "admin/gateway", "admin/gateway-phones"]) {
        const blocked = await callApi(session.token, path);
        expect(blocked.status).toBe(403);
        expect(blocked.text).not.toContain(FOREIGN);
      }

      const me = await callApi(session.token, "me");
      expect(me.text).toContain(OWN);
      expect(me.text).not.toContain(FOREIGN);

      const admin = runtime.login("admin", "secret-pass");
      const full = await callApi(admin.token, "channels");
      expect(full.status).toBe(200);
      expect(full.text).toContain(OWN);
      expect(full.text).toContain(FOREIGN);
    } finally {
      delete holder.agentLine;
    }
  });
});

import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const SESSION_MS = 12 * 60 * 60 * 1000;

export type SessionClaims = { uid: number; sid: string };

export function newSessionId(): string {
  return randomBytes(18).toString("base64url");
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 32).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, salt, hash] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const actual = scryptSync(password, salt, 32);
  const expected = Buffer.from(hash, "hex");
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

export function signSession(userId: number, sessionId: string, secret: string, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ uid: userId, sid: sessionId, exp: now + SESSION_MS })).toString("base64url");
  const sig = createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function readSession(token: string, secret: string, now = Date.now()): SessionClaims | null {
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = createHmac("sha256", secret).update(body).digest("base64url");
  const left = Buffer.from(sig);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString()) as { uid?: number; sid?: unknown; exp?: number };
    if (!payload.uid || typeof payload.sid !== "string" || !payload.sid || !payload.exp || payload.exp < now) return null;
    return { uid: payload.uid, sid: payload.sid };
  } catch {
    return null;
  }
}

export function sessionCookie(token: string): string {
  return `agent_line=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_MS / 1000}`;
}

export function clearCookie(): string {
  return "agent_line=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0";
}

export function tokenFromRequest(request: Request): string | null {
  const raw = request.headers.get("cookie") ?? "";
  const part = raw
    .split(";")
    .map((item) => item.trim())
    .find((item) => item.startsWith("agent_line="));
  if (!part) return null;
  return decodeURIComponent(part.slice("agent_line=".length));
}

export function sipPassword(): string {
  return randomBytes(18).toString("base64url");
}

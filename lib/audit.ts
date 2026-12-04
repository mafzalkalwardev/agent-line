import type Database from "better-sqlite3";

export type AuditActor = { id: number; username: string };

export type AuditRow = {
  id: number;
  createdAt: string;
  actorUsername: string;
  action: string;
  subjectType: string;
  subjectId: string;
  detail: string;
};

const SECRET_VALUE = /(?:password|token|secret)\s*[:=]/i;

/** Rejects a detail that would store a credential. Usernames and line numbers are allowed. */
export function auditDetail(detail: string): string {
  const text = detail.trim().slice(0, 240);
  if (!text) throw new Error("audit detail is empty");
  if (SECRET_VALUE.test(text)) throw new Error("audit detail must not include a secret");
  return text;
}

export class AuditLog {
  constructor(private readonly db: Database.Database) {}

  record(input: {
    at?: string;
    actor: AuditActor | null;
    action: string;
    subjectType: "gateway_phone" | "desk_user";
    subjectId: string;
    detail: string;
  }): void {
    const detail = auditDetail(input.detail);
    const action = input.action.trim().slice(0, 40);
    const subjectId = input.subjectId.trim().slice(0, 80);
    if (!action || !subjectId) throw new Error("audit subject is empty");
    this.db
      .prepare(
        `INSERT INTO audit_log (created_at, actor_id, actor_username, action, subject_type, subject_id, detail)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.at ?? new Date().toISOString(),
        input.actor?.id ?? null,
        (input.actor?.username || "system").slice(0, 80),
        action,
        input.subjectType,
        subjectId,
        detail,
      );
  }

  list(limit = 100): AuditRow[] {
    const cap = Math.min(Math.max(limit, 1), 200);
    const rows = this.db
      .prepare(
        `SELECT id, created_at, actor_username, action, subject_type, subject_id, detail
         FROM audit_log ORDER BY id DESC LIMIT ?`,
      )
      .all(cap) as {
      id: number;
      created_at: string;
      actor_username: string;
      action: string;
      subject_type: string;
      subject_id: string;
      detail: string;
    }[];
    return rows.map((row) => ({
      id: row.id,
      createdAt: row.created_at,
      actorUsername: row.actor_username,
      action: row.action,
      subjectType: row.subject_type,
      subjectId: row.subject_id,
      detail: row.detail,
    }));
  }
}

import type { CollectionSchemaDatabase } from "../schema/apply-collection";
import { liveAdminSessions } from "./admins";
import { readAuthCollection } from "./sessions";

export interface AuthSessionPage {
  page: number;
  perPage: number;
  totalItems: number;
  totalPages: number;
  items: {
    id: string;
    recordId: string;
    email: string;
    createdAt: number;
    expiresAt: number;
    current: boolean;
  }[];
}

interface SessionAdmin {
  id: string;
  verifier: string;
}

interface SessionPage {
  page: number;
  perPage: number;
  offset: number;
}

type SessionListResult =
  AuthSessionPage | "unauthorized" | "collection_not_found";
type RevokeSessionResult =
  "revoked" | "unauthorized" | "collection_not_found" | "session_not_found";

function liveAuthSessionSql(table: string, condition: string) {
  // The validated catalog supplies the account table. Never project the verifier.
  return `
    FROM __sessions AS target
    JOIN "${table}" AS account ON account.id = target.record_id
    JOIN __collections AS catalog ON catalog.name = target.collection_name
    WHERE target.collection_name = ? AND catalog.kind = 'auth'
      AND catalog.is_system = ? AND target.revoked_at IS NULL
      AND target.expires_at > unixepoch() AND ${condition}
  `;
}

export async function listAuthSessions(
  db: CollectionSchemaDatabase,
  name: string,
  admin: SessionAdmin,
  { page, perPage, offset }: SessionPage,
): Promise<SessionListResult> {
  const collection = await readAuthCollection(db, name);
  if (!collection) return "collection_not_found";
  const { name: table, isSystem } = collection;
  const rows = liveAuthSessionSql(table, "1");
  const [authorization, count, records] = await db.batch([
    db
      .prepare(
        `SELECT EXISTS (${liveAdminSessions} AND sessions.id = ?) AS authorized`,
      )
      .bind(admin.id),
    db
      .prepare(`SELECT count(*) AS totalItems ${rows}`)
      .bind(table, Number(isSystem)),
    db
      .prepare(`
        SELECT target.id, target.record_id AS recordId, account.email,
          target.created_at AS createdAt, target.expires_at AS expiresAt,
          target.token_verifier = ? AS current
        ${rows}
        ORDER BY target.created_at DESC, target.id ASC
        LIMIT ? OFFSET ?
      `)
      .bind(admin.verifier, table, Number(isSystem), perPage, offset),
  ]);
  const [state] = authorization.results as { authorized: number }[];
  if (!state?.authorized) return "unauthorized";
  const [totals] = count.results as { totalItems: number }[];
  if (!totals) throw new Error("Session count is unavailable");
  return {
    page,
    perPage,
    totalItems: totals.totalItems,
    totalPages: Math.ceil(totals.totalItems / perPage),
    items: (records.results as AuthSessionPage["items"]).map((item) => ({
      ...item,
      current: Boolean(item.current),
    })),
  };
}

export async function revokeAuthSession(
  db: CollectionSchemaDatabase,
  name: string,
  sessionId: string,
  admin: Pick<SessionAdmin, "id">,
): Promise<RevokeSessionResult> {
  const collection = await readAuthCollection(db, name);
  if (!collection) return "collection_not_found";
  const { name: table, isSystem } = collection;
  const revoked = await db
    .prepare(`
      UPDATE __sessions AS target SET revoked_at = unixepoch()
      WHERE target.id = (
        SELECT target.id ${liveAuthSessionSql(table, "target.id = ?")}
          AND EXISTS (${liveAdminSessions} AND sessions.id = ?)
      )
      RETURNING id
    `)
    .bind(table, Number(isSystem), sessionId, admin.id)
    .first<{ id: string }>();
  if (revoked) return "revoked";
  const authorized = await db
    .prepare(
      `SELECT EXISTS (${liveAdminSessions} AND sessions.id = ?) AS authorized`,
    )
    .bind(admin.id)
    .first<{ authorized: number }>();
  return authorized?.authorized ? "session_not_found" : "unauthorized";
}

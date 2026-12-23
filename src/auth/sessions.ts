import { createHash, randomBytes } from "node:crypto";
import { readApplicationCollection } from "../collections/catalog";
import type { CollectionSchemaDatabase } from "../schema/apply-collection";
import type { AccountCredentials } from "./accounts";
import { verifyPassword } from "./password";

interface IssuedSession {
  token: string;
  expiresAt: number;
}

export const sessionTokenPattern = /^[\w-]{43}$/;
export const liveSessionConditionsSql = `sessions.revoked_at IS NULL
    AND sessions.expires_at > unixepoch()`;

export function tokenVerifier(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

async function authCollectionTable(
  db: CollectionSchemaDatabase,
  name: string,
): Promise<string | null> {
  if (name === "__admins") return "__admins";
  const applied = await readApplicationCollection(db, name);
  return applied?.collection.kind === "auth" ? applied.collection.name : null;
}

export async function loginCollectionAccount(
  db: CollectionSchemaDatabase,
  name: string,
  { email, password }: AccountCredentials,
): Promise<IssuedSession | "collection_not_found" | null> {
  const table = await authCollectionTable(db, name);
  if (!table) return "collection_not_found";

  const account = await db
    .prepare(`SELECT id, password_verifier FROM "${table}" WHERE email = ?`)
    .bind(email)
    .first<{ id: string; password_verifier: string }>();
  if (
    !(await verifyPassword(password, account?.password_verifier)) ||
    !account
  ) {
    return null;
  }

  const token = randomBytes(32).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + 3600;
  // Password verification may overlap account or credential changes.
  const inserted = await db
    .prepare(`
      INSERT INTO __sessions (id, collection_name, record_id, token_verifier, created_at, expires_at)
      SELECT ?, collection.name, account.id, ?, ?, ?
      FROM __collections AS collection CROSS JOIN "${table}" AS account
      WHERE collection.name = ? AND collection.kind = 'auth' AND collection.is_system = ?
        AND account.id = ? AND account.email = ? AND account.password_verifier = ?
      RETURNING id
    `)
    .bind(
      crypto.randomUUID(),
      tokenVerifier(token),
      now,
      expiresAt,
      table,
      Number(table === "__admins"),
      account.id,
      email,
      account.password_verifier,
    )
    .first<{ id: string }>();
  return inserted ? { token, expiresAt } : null;
}

// Callers supply a validated auth table. The lookup stays scoped to its collection.
export function liveCollectionSessionRowsSql(table: string): string {
  return `
    FROM __sessions AS sessions
    JOIN "${table}" AS account ON account.id = sessions.record_id
    JOIN __collections AS catalog ON catalog.name = sessions.collection_name
    WHERE sessions.collection_name = ? AND sessions.token_verifier = ?
      AND ${liveSessionConditionsSql}
      AND catalog.kind = 'auth' AND catalog.is_system = ?
  `;
}

type LogoutResult = "revoked" | "unauthorized" | "collection_not_found";

export async function logoutCollectionSession(
  db: CollectionSchemaDatabase,
  name: string,
  token: string | undefined,
): Promise<LogoutResult> {
  const table = await authCollectionTable(db, name);
  if (!table) return "collection_not_found";
  if (!token || !sessionTokenPattern.test(token)) return "unauthorized";

  const session = await db
    .prepare(`
      UPDATE __sessions SET revoked_at = unixepoch()
      WHERE id = (SELECT sessions.id ${liveCollectionSessionRowsSql(table)})
      RETURNING id
    `)
    .bind(table, tokenVerifier(token), Number(table === "__admins"))
    .first<{ id: string }>();
  return session ? "revoked" : "unauthorized";
}

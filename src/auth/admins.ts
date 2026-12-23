import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createPasswordVerifier, verifyPassword } from "./password";

export interface AdminCredentials {
  email: string;
  password: string;
}

export interface AdminCreateInput extends AdminCredentials {
  name: string;
}

export interface AdminDatabase {
  prepare(query: string): {
    first<T>(): Promise<T | null>;
    bind(...values: (string | number | null)[]): {
      first<T>(): Promise<T | null>;
    };
  };
}

function tokenVerifier(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function matchesSetupSecret(token: string, secret: string): boolean {
  const actual = createHash("sha256").update(token).digest();
  const expected = createHash("sha256").update(secret).digest();
  return timingSafeEqual(actual, expected);
}

export async function loginAdmin(
  db: AdminDatabase,
  { email, password }: AdminCredentials,
): Promise<{ token: string; expiresAt: number } | null> {
  const account = await db
    .prepare("SELECT id, password_verifier FROM __admins WHERE email = ?")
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
  await db
    .prepare(`
      INSERT INTO __sessions (id, collection_name, record_id, token_verifier, created_at, expires_at)
      VALUES (?, '__admins', ?, ?, ?, ?)
      RETURNING id
    `)
    .bind(crypto.randomUUID(), account.id, tokenVerifier(token), now, expiresAt)
    .first<{ id: string }>();
  return { token, expiresAt };
}

// Use the same live-account and session predicates at lookup and at the write.
const liveAdminSessionRows = `
  FROM __sessions AS sessions
  JOIN __admins AS admins ON admins.id = sessions.record_id
  JOIN __collections AS collection ON collection.name = sessions.collection_name
  WHERE sessions.collection_name = '__admins' AND sessions.revoked_at IS NULL
    AND sessions.expires_at > unixepoch()
    AND collection.kind = 'auth' AND collection.is_system = 1
`;
export const liveAdminSessions = `SELECT sessions.id ${liveAdminSessionRows}`;
const sessionTokenPattern = /^[\w-]{43}$/;

interface AdminIdentity {
  id: string;
  created_at: string;
  updated_at: string;
  email: string;
  name: string | null;
  fields: string;
}

export async function readAdminIdentity(
  db: AdminDatabase,
  token: string,
): Promise<AdminIdentity | null> {
  if (!sessionTokenPattern.test(token)) return null;
  return db
    .prepare(`
      SELECT admins.id, admins.created_at, admins.updated_at, admins.email, admins.name, collection.fields
      ${liveAdminSessionRows} AND sessions.token_verifier = ?
    `)
    .bind(tokenVerifier(token))
    .first<AdminIdentity>();
}

export async function resolveAdminSession(
  db: AdminDatabase,
  token: string,
): Promise<{ id: string } | null> {
  if (!sessionTokenPattern.test(token)) return null;
  return db
    .prepare(`${liveAdminSessions} AND sessions.token_verifier = ?`)
    .bind(tokenVerifier(token))
    .first<{ id: string }>();
}

export async function logoutAdmin(
  db: AdminDatabase,
  token: string,
): Promise<boolean> {
  if (!sessionTokenPattern.test(token)) return false;
  const revoked = await db
    .prepare(`
      UPDATE __sessions SET revoked_at = unixepoch()
      WHERE id = (${liveAdminSessions} AND sessions.token_verifier = ?)
      RETURNING id
    `)
    .bind(tokenVerifier(token))
    .first<{ id: string }>();
  return revoked !== null;
}

export async function createAdmin(
  db: AdminDatabase,
  { email, password, name }: AdminCreateInput,
  authorization: { sessionId: string } | { setup: true },
): Promise<AdminIdentity | null> {
  const sessionId =
    "sessionId" in authorization ? authorization.sessionId : null;
  if (sessionId === null) {
    const existing = await db
      .prepare("SELECT 1 AS present FROM __admins LIMIT 1")
      .first<{ present: number }>();
    if (existing) return null;
  }

  const verifier = await createPasswordVerifier(password);
  const now = new Date().toISOString();
  // Check both authorization paths in the write, after password derivation.
  return db
    .prepare(`
      INSERT INTO __admins (id, created_at, updated_at, email, password_verifier, name)
      SELECT ?, ?, ?, ?, ?, ?
      WHERE (? IS NULL AND NOT EXISTS (SELECT 1 FROM __admins))
        OR EXISTS (${liveAdminSessions} AND sessions.id = ?)
      ON CONFLICT(email) DO NOTHING
      RETURNING id, created_at, updated_at, email, name,
        (SELECT fields FROM __collections WHERE name = '__admins') AS fields
    `)
    .bind(
      crypto.randomUUID(),
      now,
      now,
      email,
      verifier,
      name,
      sessionId,
      sessionId,
    )
    .first<AdminIdentity>();
}

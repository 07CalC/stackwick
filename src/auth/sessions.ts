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

export async function loginCollectionAccount(
  db: CollectionSchemaDatabase,
  name: string,
  { email, password }: AccountCredentials,
): Promise<IssuedSession | "collection_not_found" | null> {
  const isSystem = name === "__admins";
  let table = "__admins";
  if (!isSystem) {
    const applied = await readApplicationCollection(db, name);
    if (applied?.collection.kind !== "auth") return "collection_not_found";
    table = applied.collection.name;
  }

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
      Number(isSystem),
      account.id,
      email,
      account.password_verifier,
    )
    .first<{ id: string }>();
  return inserted ? { token, expiresAt } : null;
}

import { createHash, randomBytes } from "node:crypto";
import {
  type CatalogCollection,
  readCollectionCatalog,
} from "../collections/catalog";
import type { CollectionSchemaDatabase } from "../schema/apply-collection";
import { isSchemaName } from "../schema/collection-definition";
import type { AccountCredentials } from "./accounts";
import { verifyPassword } from "./password";

interface IssuedSession {
  token: string;
  expiresAt: number;
}

interface AuthCollection
  extends Pick<CatalogCollection, "name" | "fields" | "isSystem"> {
  revision: string;
}

export const sessionTokenPattern = /^[\w-]{43}$/;
export const liveSessionConditionsSql = `sessions.revoked_at IS NULL
    AND sessions.expires_at > unixepoch()`;

export function tokenVerifier(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function readAuthCollection(
  db: CollectionSchemaDatabase,
  name: string,
): Promise<AuthCollection | null> {
  const {
    revision,
    collections: [catalog],
  } = await readCollectionCatalog(db, name);
  if (catalog?.kind !== "auth") return null;

  const { name: table, fields, isSystem } = catalog;
  // Bootstrap owns the system namespace. Application names use the schema validator.
  const validName = isSystem
    ? /^__[a-z][a-z0-9_]*$/.test(table)
    : isSchemaName(table);
  if (!validName) throw new Error("Invalid auth collection name");
  return { name: table, fields, isSystem, revision };
}

export async function loginCollectionAccount(
  db: CollectionSchemaDatabase,
  name: string,
  { email, password }: AccountCredentials,
): Promise<IssuedSession | "collection_not_found" | null> {
  const collection = await readAuthCollection(db, name);
  if (!collection) return "collection_not_found";
  const { name: table, isSystem } = collection;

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
  const collection = await readAuthCollection(db, name);
  if (!collection) return "collection_not_found";
  if (!token || !sessionTokenPattern.test(token)) return "unauthorized";

  const { name: table, isSystem } = collection;
  const session = await db
    .prepare(`
      UPDATE __sessions SET revoked_at = unixepoch()
      WHERE id = (SELECT sessions.id ${liveCollectionSessionRowsSql(table)})
      RETURNING id
    `)
    .bind(table, tokenVerifier(token), Number(isSystem))
    .first<{ id: string }>();
  return session ? "revoked" : "unauthorized";
}

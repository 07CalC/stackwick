import { createHash, randomBytes } from "node:crypto";
import type { CompiledRecordRule } from "../authorization/record-rules";
import {
  type CatalogCollection,
  readCollectionCatalog,
  type WritableRecordCollection,
} from "../collections/catalog";
import type { RecordColumns } from "../records/projection";
import type { CollectionSchemaDatabase } from "../schema/apply-collection";
import { isCatalogTableName } from "../schema/collection-definition";
import { checkFieldValue } from "../schema/field-values";
import { currentSchemaRevisionSql } from "../schema/revision";
import type { InputIssue } from "../validation";
import type { AccountCredentials } from "./accounts";
import {
  createPasswordVerifier,
  needsPasswordVerifierUpgrade,
  requirePasswordPepper,
  verifyPassword,
} from "./password";

interface IssuedSession {
  token: string;
  expiresAt: string;
}

interface AuthCollection
  extends Pick<CatalogCollection, "name" | "fields" | "isSystem"> {
  revision: string;
}

export const sessionTokenPattern = /^[\w-]{43}$/;
export const liveSessionConditionsSql = `sessions.revoked_at IS NULL
    AND sessions.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`;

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
  if (!isCatalogTableName(table, isSystem))
    throw new Error("Invalid auth collection name");
  return { name: table, fields, isSystem, revision };
}

export async function loginCollectionAccount(
  db: CollectionSchemaDatabase,
  name: string,
  { email, password }: AccountCredentials,
  passwordPepper: string | undefined,
): Promise<IssuedSession | "collection_not_found" | null> {
  const collection = await readAuthCollection(db, name);
  if (!collection) return "collection_not_found";
  requirePasswordPepper(passwordPepper);
  const { name: table, isSystem } = collection;

  const account = await db
    .prepare(`SELECT id, password_verifier FROM "${table}" WHERE email = ?`)
    .bind(email)
    .first<{ id: string; password_verifier: string }>();
  if (
    !(await verifyPassword(
      password,
      account?.password_verifier,
      passwordPepper,
    )) ||
    !account
  ) {
    return null;
  }

  const token = randomBytes(32).toString("base64url");
  const now = new Date();
  const createdAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + 3_600_000).toISOString();
  // Password verification may overlap account or credential changes.
  const insertSession = (expectedVerifier: string) =>
    db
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
        createdAt,
        expiresAt,
        table,
        Number(isSystem),
        account.id,
        email,
        expectedVerifier,
      );

  if (needsPasswordVerifierUpgrade(account.password_verifier)) {
    const upgradedVerifier = await createPasswordVerifier(
      password,
      passwordPepper,
    );
    // Upgrade and issue the session in one atomic batch, so a concurrent
    // credential change cannot issue a session from stale credentials.
    const [, inserted] = await db.batch([
      db
        .prepare(`
        UPDATE "${table}" SET password_verifier = ?
        WHERE id = ? AND email = ? AND password_verifier = ?
        RETURNING id
      `)
        .bind(upgradedVerifier, account.id, email, account.password_verifier),
      insertSession(upgradedVerifier),
    ]);
    const [row] = inserted.results as { id: string }[];
    if (row) return { token, expiresAt };

    // Another sign-in may have upgraded the same account while this request
    // verified the old verifier. Retry only against the current verifier.
    const current = await db
      .prepare(`SELECT email, password_verifier FROM "${table}" WHERE id = ?`)
      .bind(account.id)
      .first<{ email: string; password_verifier: string }>();
    if (
      !current ||
      current.email !== email ||
      current.password_verifier === account.password_verifier ||
      !(await verifyPassword(
        password,
        current.password_verifier,
        passwordPepper,
      ))
    ) {
      return null;
    }
    const retried = await insertSession(current.password_verifier).first<{
      id: string;
    }>();
    return retried ? { token, expiresAt } : null;
  }

  const inserted = await insertSession(account.password_verifier).first<{
    id: string;
  }>();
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

type SessionRecord = RecordColumns & Record<string, unknown>;

type SessionWriteResult =
  | { status: "created"; record: SessionRecord }
  | { status: "invalid"; issues: InputIssue[] }
  | { status: "conflict" }
  | { status: "unauthorized" };

export async function createSessionRecord(
  db: CollectionSchemaDatabase,
  target: Pick<WritableRecordCollection, "revision">,
  input: unknown,
  rule: CompiledRecordRule,
): Promise<SessionWriteResult> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return {
      status: "invalid",
      issues: [{ code: "invalid_object", message: "Send a JSON object." }],
    };
  }
  const body = input as Record<string, unknown>;
  const issues: InputIssue[] = [];
  for (const name of Object.keys(body)) {
    if (
      !["collection_name", "record_id", "expires_at", "revoked_at"].includes(
        name,
      )
    ) {
      const field =
        /^[a-z][a-z0-9_]*$/.test(name) && name.length <= 128 ? name : undefined;
      issues.push({
        field,
        code: "field_not_writable",
        message: field
          ? `${field} is unknown or cannot be written.`
          : "An input field is unknown or cannot be written.",
      });
    }
  }
  const collectionName = body.collection_name ?? null;
  const recordId = body.record_id ?? null;
  const expiresAt = body.expires_at ?? null;
  const revokedAt = body.revoked_at ?? null;
  for (const [name, field, value] of [
    ["collection_name", { type: "text", required: true }, collectionName],
    ["record_id", { type: "relation", required: true }, recordId],
    ["expires_at", { type: "timestamp", required: true }, expiresAt],
    ["revoked_at", { type: "timestamp", required: false }, revokedAt],
  ] as const) {
    issues.push(
      ...checkFieldValue(
        { name, type: field.type, required: field.required },
        value,
      ).map((issue) => ({ ...issue, field: name })),
    );
  }
  if (issues.length) return { status: "invalid", issues };
  if (
    typeof collectionName !== "string" ||
    typeof recordId !== "string" ||
    typeof expiresAt !== "string" ||
    (revokedAt !== null && typeof revokedAt !== "string")
  )
    throw new Error("Session create input validation is inconsistent");

  const collection = await readAuthCollection(db, collectionName);
  if (!collection) {
    return {
      status: "invalid",
      issues: [
        {
          field: "collection_name",
          code: "invalid_reference",
          message: "Collection name must identify an auth collection.",
        },
      ],
    };
  }
  const now = new Date().toISOString();
  const [insert, state] = await db.batch([
    db
      .prepare(`
        INSERT INTO __sessions (
          id, collection_name, record_id, token_verifier, created_at, expires_at, revoked_at
        )
        SELECT ?, catalog.name, account.id, ?, ?, ?, ?
        FROM __collections AS catalog
        JOIN "${collection.name}" AS account ON account.id = ?
        WHERE catalog.name = ? AND catalog.kind = 'auth' AND catalog.is_system = ?
          AND ${currentSchemaRevisionSql} = ?
          AND (${rule.sql})
        RETURNING id, collection_name, record_id, created_at, expires_at, revoked_at
      `)
      .bind(
        crypto.randomUUID(),
        tokenVerifier(randomBytes(32).toString("base64url")),
        now,
        expiresAt,
        revokedAt,
        recordId,
        collection.name,
        Number(collection.isSystem),
        target.revision,
        ...rule.bindings,
      ),
    db
      .prepare(
        `SELECT ${currentSchemaRevisionSql} AS revision, (${rule.sql}) AS authorized`,
      )
      .bind(...rule.bindings),
  ]);
  const [created] = insert.results as SessionRecord[];
  if (created) return { status: "created", record: created };
  const [current] = state.results as {
    revision: string;
    authorized: number;
  }[];
  if (!current) throw new Error("Session create state is unavailable");
  if (current.revision !== target.revision) return { status: "conflict" };
  if (!current.authorized) return { status: "unauthorized" };
  return {
    status: "invalid",
    issues: [
      {
        field: "record_id",
        code: "invalid_reference",
        message: "Record ID must identify an account in the named collection.",
      },
    ],
  };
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
      UPDATE __sessions
      SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE id = (SELECT sessions.id ${liveCollectionSessionRowsSql(table)})
      RETURNING id
    `)
    .bind(table, tokenVerifier(token), Number(isSystem))
    .first<{ id: string }>();
  return session ? "revoked" : "unauthorized";
}

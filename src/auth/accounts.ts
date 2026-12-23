import {
  type AppliedCollection,
  readApplicationCollection,
} from "../collections/catalog";
import {
  projectCollectionRecord,
  type RecordColumns,
} from "../collections/record-projection";
import { parseNewRecordValues } from "../collections/record-values";
import {
  type CreateRecordResult,
  insertCollectionRecord,
} from "../collections/write-records";
import type { CollectionSchemaDatabase } from "../schema/apply-collection";
import { currentSchemaRevisionSql } from "../schema/revision";
import { readAdminIdentity } from "./admins";
import { createPasswordVerifier } from "./password";
import {
  liveSessionConditionsSql,
  sessionTokenPattern,
  tokenVerifier,
} from "./sessions";

export interface AccountCredentials {
  email: string;
  password: string;
}

export interface AccountCreateInput {
  credentials: AccountCredentials;
  fields: Record<string, unknown>;
}

export async function createAuthAccount(
  db: CollectionSchemaDatabase,
  applied: AppliedCollection,
  { credentials, fields }: AccountCreateInput,
  sessionId: string,
): Promise<CreateRecordResult> {
  const { collection } = applied;
  if (collection.kind !== "auth") return { status: "missing" };
  const values = parseNewRecordValues(collection.fields, fields);
  if (!values) return { status: "invalid" };

  const verifier = await createPasswordVerifier(credentials.password);
  return insertCollectionRecord(db, applied, values, sessionId, [
    ["email", credentials.email],
    ["password_verifier", verifier],
  ]);
}

type AccountRecord = RecordColumns & Record<string, unknown>;

export async function readCollectionIdentity(
  db: CollectionSchemaDatabase,
  name: string,
  token: string | undefined,
): Promise<AccountRecord | "collection_not_found" | "schema_conflict" | null> {
  if (name === "__admins") {
    const identity = token ? await readAdminIdentity(db, token) : null;
    if (!identity) return null;
    const { fields, ...record } = identity;
    return projectCollectionRecord(JSON.parse(fields), record);
  }

  const applied = await readApplicationCollection(db, name);
  if (applied?.collection.kind !== "auth") return "collection_not_found";
  if (!token || !sessionTokenPattern.test(token)) return null;

  const { collection, revision } = applied;
  const columns = [
    "account.id",
    "account.created_at",
    "account.updated_at",
    ...collection.fields
      .filter((field) => !field.hidden)
      .map((field) => `account."${field.name}"`),
  ].join(", ");
  // Reserved SQL alias cannot collide with a declared application field.
  const identity = await db
    .prepare(`
      SELECT ${columns}, ${currentSchemaRevisionSql} AS __revision
      FROM __sessions AS sessions
      JOIN "${collection.name}" AS account ON account.id = sessions.record_id
      JOIN __collections AS catalog ON catalog.name = sessions.collection_name
      WHERE sessions.collection_name = ? AND sessions.token_verifier = ?
        AND ${liveSessionConditionsSql}
        AND catalog.kind = 'auth' AND catalog.is_system = 0
    `)
    .bind(collection.name, tokenVerifier(token))
    .first<AccountRecord & { __revision: string }>();
  if (!identity) return null;
  const { __revision: currentRevision, ...record } = identity;
  if (currentRevision !== revision) return "schema_conflict";
  return projectCollectionRecord(collection.fields, record);
}

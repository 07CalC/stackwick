import type { AppliedCollection } from "../collections/catalog";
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
import { visibleAuthFields } from "../schema/collection-definition";
import { currentSchemaRevisionSql } from "../schema/revision";
import { createPasswordVerifier } from "./password";
import {
  liveCollectionSessionRowsSql,
  readAuthCollection,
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
  const collection = await readAuthCollection(db, name);
  if (!collection) return "collection_not_found";
  if (!token || !sessionTokenPattern.test(token)) return null;

  const { name: table, fields, isSystem, revision } = collection;
  const visibleFields = visibleAuthFields(fields);
  const columns = [
    "account.id",
    "account.created_at",
    "account.updated_at",
    ...visibleFields.map((field) => `account."${field.name}"`),
  ].join(", ");
  // Reserved SQL alias cannot collide with a declared application field.
  const identity = await db
    .prepare(`
      SELECT ${columns}, ${currentSchemaRevisionSql} AS __revision
      ${liveCollectionSessionRowsSql(table)}
    `)
    .bind(table, tokenVerifier(token), Number(isSystem))
    .first<AccountRecord & { __revision: string }>();
  if (!identity) return null;
  const { __revision: currentRevision, ...record } = identity;
  if (currentRevision !== revision) return "schema_conflict";
  return projectCollectionRecord(visibleFields, record);
}

import type { CompiledRecordRule } from "../authorization/record-rules";
import type { WritableRecordCollection } from "../collections/catalog";
import {
  projectCollectionRecord,
  type RecordColumns,
} from "../collections/record-projection";
import {
  parseNewRecordValues,
  parseRecordChanges,
} from "../collections/record-values";
import {
  type CreateRecordResult,
  insertCollectionRecord,
  type UpdateRecordResult,
  writeRecordUpdate,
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

export interface AccountUpdateInput {
  credentials: { email?: string; password?: string };
  fields: Record<string, unknown>;
}

export async function createAuthAccount(
  db: CollectionSchemaDatabase,
  target: WritableRecordCollection,
  { credentials, fields }: AccountCreateInput,
  rule: CompiledRecordRule,
): Promise<CreateRecordResult> {
  if (target.kind !== "auth") return { status: "missing" };
  const values = parseNewRecordValues(target.fields, fields);
  if (!values) return { status: "invalid" };

  const verifier = await createPasswordVerifier(credentials.password);
  return insertCollectionRecord(db, target, values, rule, [
    ["email", credentials.email],
    ["password_verifier", verifier],
  ]);
}

export async function updateAuthAccount(
  db: CollectionSchemaDatabase,
  target: WritableRecordCollection,
  id: string,
  { credentials, fields }: AccountUpdateInput,
  rule: CompiledRecordRule,
): Promise<UpdateRecordResult> {
  if (target.kind !== "auth") return { status: "missing" };
  const changes = parseRecordChanges(target.fields, fields);
  if (!changes) return { status: "invalid" };

  if (credentials.email !== undefined)
    changes.push(["email", credentials.email]);
  if (credentials.password !== undefined) {
    changes.push([
      "password_verifier",
      await createPasswordVerifier(credentials.password),
    ]);
  }
  if (changes.length === 0) return { status: "invalid" };
  return writeRecordUpdate(db, target, id, changes, rule);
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

import { liveAdminSessions } from "../auth/admins";
import type { CollectionSchemaDatabase } from "../schema/apply-collection";
import type { FieldDefinition } from "../schema/collection-definition";
import { currentSchemaRevisionSql } from "../schema/revision";
import { type AppliedCollection, readApplicationCollection } from "./catalog";
import {
  projectCollectionRecord,
  type RecordColumns,
} from "./record-projection";
import {
  parseNewRecordValues,
  parseRecordUpdate,
  type StoredRecordValue,
} from "./record-values";

type BaseRecord = RecordColumns & Record<string, unknown>;
type RecordWriteFailure = "missing" | "invalid" | "unauthorized" | "conflict";
type RecordTargetFailure = "record_missing" | "unauthorized" | "conflict";
export type CreateRecordResult =
  { status: "created"; record: BaseRecord } | { status: RecordWriteFailure };
type UpdateRecordResult =
  | { status: "updated"; record: BaseRecord }
  | { status: RecordWriteFailure | "record_missing" };
type DeleteRecordResult = "deleted" | "missing" | RecordTargetFailure;

const builtIns = ["id", "created_at", "updated_at"];
const liveSessionSql = `EXISTS (${liveAdminSessions} AND sessions.id = ?)`;

function returningColumns(fields: readonly FieldDefinition[]): string {
  return [
    ...builtIns,
    ...fields.filter((field) => !field.hidden).map(({ name }) => name),
  ]
    .map((name) => `"${name}"`)
    .join(", ");
}

function isUniqueConflict(error: unknown): boolean {
  return (
    error instanceof Error &&
    error.message.includes("UNIQUE constraint failed:")
  );
}

async function readBaseRecordCollection(
  db: CollectionSchemaDatabase,
  collectionName: string,
) {
  const applied = await readApplicationCollection(db, collectionName);
  return applied?.collection.kind === "base" ? applied : null;
}

export async function createBaseRecord(
  db: CollectionSchemaDatabase,
  applied: AppliedCollection,
  input: unknown,
  sessionId: string,
): Promise<CreateRecordResult> {
  const { collection } = applied;
  if (collection.kind !== "base") return { status: "missing" };
  const values = parseNewRecordValues(collection.fields, input);
  if (!values) return { status: "invalid" };
  return insertCollectionRecord(db, applied, values, sessionId);
}

export async function insertCollectionRecord(
  db: CollectionSchemaDatabase,
  { collection, revision }: AppliedCollection,
  values: readonly StoredRecordValue[],
  sessionId: string,
  identity: readonly [
    column: "email" | "password_verifier",
    value: string,
  ][] = [],
): Promise<CreateRecordResult> {
  const columns = [
    ...builtIns,
    ...collection.fields.map(({ name }) => name),
    ...identity.map(([name]) => name),
  ];
  const now = new Date().toISOString();
  const stored = [
    crypto.randomUUID(),
    now,
    now,
    ...values,
    ...identity.map(([, value]) => value),
  ];
  // One JSON binding leaves room for the session and revision checks on wide tables.
  const projectedValues = columns.map(
    (_, index) => `json_extract(input_json, '$[${index}]')`,
  );

  let row: BaseRecord | null;
  try {
    row = await db
      .prepare(`
      INSERT INTO "${collection.name}" (${columns.map((name) => `"${name}"`).join(", ")})
      SELECT ${projectedValues.join(", ")}
      FROM (SELECT ? AS input_json)
      WHERE ${currentSchemaRevisionSql} = ?
        AND EXISTS (${liveAdminSessions} AND sessions.id = ?)
      RETURNING ${returningColumns(collection.fields)}
    `)
      .bind(JSON.stringify(stored), revision, sessionId)
      .first<BaseRecord>();
  } catch (error) {
    if (isUniqueConflict(error)) return { status: "conflict" };
    throw error;
  }
  if (row)
    return {
      status: "created",
      record: projectCollectionRecord(collection.fields, row),
    };

  const session = await db
    .prepare(`${liveAdminSessions} AND sessions.id = ?`)
    .bind(sessionId)
    .first<{ id: string }>();
  return { status: session ? "conflict" : "unauthorized" };
}

export async function updateBaseRecord(
  db: CollectionSchemaDatabase,
  collectionName: string,
  id: string,
  input: unknown,
  sessionId: string,
): Promise<UpdateRecordResult> {
  const applied = await readBaseRecordCollection(db, collectionName);
  if (!applied) return { status: "missing" };

  const { collection, revision } = applied;
  const changes = parseRecordUpdate(collection.fields, input);
  if (!changes) return { status: "invalid" };

  const columns = changes.map(([name]) => `"${name}"`).join(", ");
  const values = changes.map(([, value]) => value);
  // Use one JSON binding even when the patch updates a wide table.
  const projectedValues = changes.map(
    (_, index) => `json_extract(input_json, '$[${index}]')`,
  );

  try {
    const result = await writeBaseRecordById<BaseRecord>(
      db,
      db
        .prepare(`
          UPDATE "${collection.name}"
          SET updated_at = ?, (${columns}) = (
            SELECT ${projectedValues.join(", ")} FROM (SELECT ? AS input_json)
          )
          WHERE id = ? AND ${currentSchemaRevisionSql} = ? AND ${liveSessionSql}
          RETURNING ${returningColumns(collection.fields)}
        `)
        .bind(
          new Date().toISOString(),
          JSON.stringify(values),
          id,
          revision,
          sessionId,
        ),
      revision,
      sessionId,
    );
    if (typeof result === "string") return { status: result };
    return {
      status: "updated",
      record: projectCollectionRecord(collection.fields, result),
    };
  } catch (error) {
    if (isUniqueConflict(error)) return { status: "conflict" };
    throw error;
  }
}

export async function deleteBaseRecord(
  db: CollectionSchemaDatabase,
  collectionName: string,
  id: string,
  sessionId: string,
): Promise<DeleteRecordResult> {
  const applied = await readBaseRecordCollection(db, collectionName);
  if (!applied) return "missing";

  const { collection, revision } = applied;
  const result = await writeBaseRecordById<{ id: string }>(
    db,
    db
      .prepare(`
        DELETE FROM "${collection.name}"
        WHERE id = ? AND ${currentSchemaRevisionSql} = ? AND ${liveSessionSql}
        RETURNING id
      `)
      .bind(id, revision, sessionId),
    revision,
    sessionId,
  );
  return typeof result === "string" ? result : "deleted";
}

async function writeBaseRecordById<Row extends { id: string }>(
  db: CollectionSchemaDatabase,
  statement: ReturnType<CollectionSchemaDatabase["prepare"]>,
  revision: string,
  sessionId: string,
): Promise<Row | RecordTargetFailure> {
  // Check the same database state to distinguish a missing row from a rejected write.
  const [write, state] = await db.batch([
    statement,
    db
      .prepare(
        `SELECT ${currentSchemaRevisionSql} AS revision, ${liveSessionSql} AS authorized`,
      )
      .bind(sessionId),
  ]);
  const [row] = write.results as Row[];
  if (row) return row;

  const [current] = state.results as { revision: string; authorized: number }[];
  if (!current) throw new Error("Record write state is unavailable");
  if (!current.authorized) return "unauthorized";
  return current.revision === revision ? "record_missing" : "conflict";
}

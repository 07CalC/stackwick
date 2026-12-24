import type { CompiledRecordRule } from "../authorization/record-rules";
import type { WritableRecordCollection } from "../collections/catalog";
import type { CollectionSchemaDatabase } from "../schema/apply-collection";
import type { FieldDefinition } from "../schema/collection-definition";
import { currentSchemaRevisionSql } from "../schema/revision";
import { projectCollectionRecord, type RecordColumns } from "./projection";
import {
  parseNewRecordValues,
  parseRecordUpdate,
  type RecordFieldValue,
  type StoredRecordValue,
} from "./values";

type BaseRecord = RecordColumns & Record<string, unknown>;
type RecordWriteFailure = "missing" | "invalid" | "unauthorized" | "conflict";
type RecordTargetFailure = "record_missing" | "unauthorized" | "conflict";
export type CreateRecordResult =
  { status: "created"; record: BaseRecord } | { status: RecordWriteFailure };
export type UpdateRecordResult =
  | { status: "updated"; record: BaseRecord }
  | { status: RecordWriteFailure | "record_missing" };
export type DeleteRecordResult = "deleted" | "missing" | RecordTargetFailure;

const builtIns = ["id", "created_at", "updated_at"];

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

export async function createBaseRecord(
  db: CollectionSchemaDatabase,
  target: WritableRecordCollection,
  input: unknown,
  rule: CompiledRecordRule,
): Promise<CreateRecordResult> {
  if (target.kind !== "base") return { status: "missing" };
  const values = parseNewRecordValues(target.fields, input);
  if (!values) return { status: "invalid" };
  return insertCollectionRecord(db, target, values, rule);
}

export async function insertCollectionRecord(
  db: CollectionSchemaDatabase,
  target: WritableRecordCollection,
  values: readonly StoredRecordValue[],
  rule: CompiledRecordRule,
  identity: readonly [
    column: "email" | "password_verifier",
    value: string,
  ][] = [],
): Promise<CreateRecordResult> {
  const { name: table, fields, catalogFields, revision } = target;
  const columns = [
    ...builtIns,
    ...fields.map(({ name }) => name),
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
  // One JSON binding leaves room for the rule, session, and revision checks on wide tables.
  const quotedColumns = columns.map((name) => `"${name}"`).join(", ");
  const projectedValues = columns.map(
    (name, index) => `json_extract(input_json, '$[${index}]') AS "${name}"`,
  );

  try {
    const [insert, state] = await db.batch([
      db
        .prepare(`
        INSERT INTO "${table}" (${quotedColumns})
        SELECT ${quotedColumns}
        FROM (
          SELECT ${projectedValues.join(", ")} FROM (SELECT ? AS input_json)
        ) AS rule_new
        WHERE ${currentSchemaRevisionSql} = ? AND (${rule.sql})
        RETURNING ${returningColumns(fields)}
      `)
        .bind(JSON.stringify(stored), revision, ...rule.bindings),
      db.prepare(`SELECT ${currentSchemaRevisionSql} AS revision`),
    ]);
    const [row] = insert.results as BaseRecord[];
    if (row)
      return {
        status: "created",
        record: projectCollectionRecord(catalogFields, row),
      };
    const [current] = state.results as { revision: string }[];
    if (!current) throw new Error("Record create state is unavailable");
    return {
      status: current.revision === revision ? "unauthorized" : "conflict",
    };
  } catch (error) {
    if (isUniqueConflict(error)) return { status: "conflict" };
    throw error;
  }
}

export async function updateBaseRecord(
  db: CollectionSchemaDatabase,
  target: WritableRecordCollection,
  id: string,
  input: unknown,
  rule: CompiledRecordRule,
): Promise<UpdateRecordResult> {
  if (target.kind !== "base") return { status: "missing" };
  const changes = parseRecordUpdate(target.fields, input);
  if (!changes) return { status: "invalid" };
  return writeRecordUpdate(db, target, id, changes, rule);
}

export async function writeRecordUpdate(
  db: CollectionSchemaDatabase,
  target: WritableRecordCollection,
  id: string,
  changes: readonly RecordFieldValue[],
  rule: CompiledRecordRule,
): Promise<UpdateRecordResult> {
  if (changes.length === 0) return { status: "invalid" };

  const { name: table, fields, catalogFields, revision } = target;
  const columns = changes.map(([name]) => `"${name}"`).join(", ");
  const values = changes.map(([, value]) => value);
  // Use one JSON binding even when the patch updates a wide table.
  const projectedValues = changes.map(
    (_, index) => `json_extract(input_json, '$[${index}]')`,
  );

  try {
    const result = await writeRecordById<BaseRecord>(
      db,
      db
        .prepare(`
          UPDATE "${table}"
          SET updated_at = ?, (${columns}) = (
            SELECT ${projectedValues.join(", ")} FROM (SELECT ? AS input_json)
          )
          WHERE id = ? AND ${currentSchemaRevisionSql} = ? AND ${rule.sql}
          RETURNING ${returningColumns(fields)}
        `)
        .bind(
          new Date().toISOString(),
          JSON.stringify(values),
          id,
          revision,
          ...rule.bindings,
        ),
      revision,
      rule,
    );
    if (typeof result === "string") return { status: result };
    return {
      status: "updated",
      record: projectCollectionRecord(catalogFields, result),
    };
  } catch (error) {
    if (isUniqueConflict(error)) return { status: "conflict" };
    throw error;
  }
}

export async function deleteCollectionRecord(
  db: CollectionSchemaDatabase,
  target: WritableRecordCollection,
  id: string,
  rule: CompiledRecordRule,
): Promise<DeleteRecordResult> {
  const { name: table, revision } = target;
  const result = await writeRecordById<{ id: string }>(
    db,
    db
      .prepare(`
        DELETE FROM "${table}"
        WHERE id = ? AND ${currentSchemaRevisionSql} = ? AND ${rule.sql}
        RETURNING id
      `)
      .bind(id, revision, ...rule.bindings),
    revision,
    rule,
  );
  return typeof result === "string" ? result : "deleted";
}

async function writeRecordById<Row extends { id: string }>(
  db: CollectionSchemaDatabase,
  statement: ReturnType<CollectionSchemaDatabase["prepare"]>,
  revision: string,
  rule: CompiledRecordRule,
): Promise<Row | RecordTargetFailure> {
  // Check the same database state to distinguish a missing row from a rejected write.
  const [write, state] = await db.batch([
    statement,
    db
      .prepare(
        `SELECT ${currentSchemaRevisionSql} AS revision, (${rule.sql}) AS authorized`,
      )
      .bind(...rule.bindings),
  ]);
  const [row] = write.results as Row[];
  if (row) return row;

  const [current] = state.results as { revision: string; authorized: number }[];
  if (!current) throw new Error("Record write state is unavailable");
  if (!current.authorized) return "unauthorized";
  return current.revision === revision ? "record_missing" : "conflict";
}

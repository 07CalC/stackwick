import type {
  CompiledRecordRule,
  RecordPolicy,
} from "../authorization/record-rules";
import type { WritableRecordCollection } from "../collections/catalog";
import type { CollectionSchemaDatabase } from "../schema/apply-collection";
import {
  type FieldDefinition,
  isPrivateAuthField,
} from "../schema/collection-definition";
import { currentSchemaRevisionSql } from "../schema/revision";
import type { InputIssue } from "../validation";
import {
  projectCollectionRecord,
  publicRecordFields,
  type RecordColumns,
} from "./projection";
import {
  parseNewRecordValues,
  parseRecordUpdate,
  type RecordFieldValue,
  type StoredRecordValue,
} from "./values";

type BaseRecord = RecordColumns & Record<string, unknown>;
type RecordWriteFailure =
  | { status: "missing" | "unauthorized" | "conflict" }
  | { status: "invalid"; issues: InputIssue[] };
type RecordTargetFailure = "record_missing" | "unauthorized" | "conflict";
type DeleteRecordFailure = RecordTargetFailure | "last_admin";
export type CreateRecordResult =
  { status: "created"; record: BaseRecord } | RecordWriteFailure;
export type UpdateRecordResult =
  | { status: "updated"; record: BaseRecord }
  | { status: "record_missing" }
  | RecordWriteFailure;
export type DeleteRecordResult = "deleted" | "missing" | DeleteRecordFailure;

function returningColumns(fields: readonly FieldDefinition[]): string {
  return fields.map(({ name }) => `"${name}"`).join(", ");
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
  if (values.issues) return { status: "invalid", issues: values.issues };
  return insertCollectionRecord(db, target, values.value, rule);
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
  const visible = publicRecordFields(target.kind, catalogFields);
  const generated = catalogFields.filter(({ generated }) => generated);
  const columns = [
    "id",
    ...generated.map(({ name }) => name),
    ...fields.map(({ name }) => name),
    ...identity.map(([name]) => name),
  ];
  const now = new Date().toISOString();
  const stored = [
    crypto.randomUUID(),
    ...generated.map(() => now),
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
        RETURNING ${returningColumns(visible)}
      `)
        .bind(JSON.stringify(stored), revision, ...rule.bindings),
      db.prepare(`SELECT ${currentSchemaRevisionSql} AS revision`),
    ]);
    const [row] = insert.results as BaseRecord[];
    if (row)
      return {
        status: "created",
        record: projectCollectionRecord(visible, row),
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
  rule: RecordPolicy,
): Promise<UpdateRecordResult> {
  if (target.kind !== "base") return { status: "missing" };
  const changes = parseRecordUpdate(target.fields, input);
  if (changes.issues) return { status: "invalid", issues: changes.issues };
  return writeRecordUpdate(db, target, id, changes.value, rule);
}

export async function writeRecordUpdate(
  db: CollectionSchemaDatabase,
  target: WritableRecordCollection,
  id: string,
  changes: readonly RecordFieldValue[],
  { gate, filter }: RecordPolicy,
): Promise<UpdateRecordResult> {
  if (changes.length === 0)
    return {
      status: "invalid",
      issues: [
        {
          code: "empty_update",
          message: "Send at least one writable field.",
        },
      ],
    };

  const { name: table, catalogFields, revision } = target;
  const visible = publicRecordFields(target.kind, catalogFields);
  const now = new Date().toISOString();
  const updates: RecordFieldValue[] = [
    ...changes,
    ...catalogFields.flatMap(({ name, generated }): RecordFieldValue[] =>
      generated === "onCreateAndUpdate" ? [[name, now]] : [],
    ),
  ];
  const values = updates.map(([, value]) => value);
  const patchValues = new Map(
    updates.map(([name], index) => [
      name,
      `json_extract(__rule_patch.input_json, '$[${index}]')`,
    ]),
  );
  const assignments = [...patchValues].map(
    ([name, value]) => `"${name}" = ${value}`,
  );
  // The candidate and SET expressions use the same patch values. Explicit
  // nulls stay null; only omitted fields fall back to the stored row.
  const candidate = catalogFields
    .filter(({ name }) => !isPrivateAuthField(target.kind, name))
    .map(({ name }) => {
      const value = patchValues.get(name) ?? `rule_record."${name}"`;
      return `${value} AS "${name}"`;
    });

  try {
    const result = await writeRecordById<BaseRecord>(
      db,
      db
        .prepare(`
          WITH __rule_patch(input_json) AS (VALUES (?))
          UPDATE "${table}" AS rule_record
          SET ${assignments.join(", ")}
          FROM __rule_patch
          WHERE rule_record.id = ? AND ${currentSchemaRevisionSql} = ?
            AND (${gate.sql})
            AND EXISTS (SELECT 1 FROM (SELECT ${candidate.join(", ")}) AS rule_new
              WHERE ${filter.sql})
          RETURNING ${returningColumns(visible)}
        `)
        .bind(
          JSON.stringify(values),
          id,
          revision,
          ...gate.bindings,
          ...filter.bindings,
        ),
      revision,
      gate,
    );
    if (typeof result === "string") return { status: result };
    return {
      status: "updated",
      record: projectCollectionRecord(visible, result),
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
  { gate, filter }: RecordPolicy,
): Promise<DeleteRecordResult> {
  const { name: table, revision } = target;
  const protectLastAdmin = target.isSystem && target.name === "__admins";
  // Keep the emptiness check inside the delete so two admins cannot race.
  const adminGuard = protectLastAdmin
    ? `AND (SELECT count(*) FROM "__admins") > 1`
    : "";
  const stateSql = protectLastAdmin
    ? `SELECT ${currentSchemaRevisionSql} AS revision, (${gate.sql}) AS authorized,
        (SELECT count(*) FROM "__admins") AS admins,
        EXISTS (SELECT 1 FROM "__admins" WHERE id = ?) AS present`
    : `SELECT ${currentSchemaRevisionSql} AS revision, (${gate.sql}) AS authorized`;
  const stateBindings = protectLastAdmin
    ? [...gate.bindings, id]
    : gate.bindings;
  const [write, state] = await db.batch([
    db
      .prepare(`
        DELETE FROM "${table}" AS rule_record
        WHERE rule_record.id = ? AND ${currentSchemaRevisionSql} = ?
          AND (${gate.sql}) AND (${filter.sql}) ${adminGuard}
        RETURNING id
      `)
      .bind(id, revision, ...gate.bindings, ...filter.bindings),
    db.prepare(stateSql).bind(...stateBindings),
  ]);
  const [row] = write.results as { id: string }[];
  if (row) return "deleted";

  const [current] = state.results as {
    revision: string;
    authorized: number;
    admins?: number;
    present?: number;
  }[];
  if (!current) throw new Error("Record delete state is unavailable");
  if (!current.authorized) return "unauthorized";
  if (current.revision !== revision) return "conflict";
  if (protectLastAdmin && current.present && (current.admins ?? 0) <= 1)
    return "last_admin";
  return "record_missing";
}

async function writeRecordById<Row extends { id: string }>(
  db: CollectionSchemaDatabase,
  statement: ReturnType<CollectionSchemaDatabase["prepare"]>,
  revision: string,
  gate: CompiledRecordRule,
): Promise<Row | RecordTargetFailure> {
  // Check the session and revision in the same batch. Treat rule-hidden rows as missing.
  const [write, state] = await db.batch([
    statement,
    db
      .prepare(
        `SELECT ${currentSchemaRevisionSql} AS revision, (${gate.sql}) AS authorized`,
      )
      .bind(...gate.bindings),
  ]);
  const [row] = write.results as Row[];
  if (row) return row;

  const [current] = state.results as { revision: string; authorized: number }[];
  if (!current) throw new Error("Record write state is unavailable");
  if (!current.authorized) return "unauthorized";
  return current.revision === revision ? "record_missing" : "conflict";
}

import type { CompiledRecordRule } from "../authorization/record-rules";
import type { CollectionSchemaDatabase } from "../schema/apply-collection";
import { currentSchemaRevisionSql } from "../schema/revision";
import type { WritableRecordCollection } from "./catalog";
import type { RecordPage } from "./record-pagination";
import {
  projectCollectionRecord,
  type RecordColumns,
} from "./record-projection";

type ProjectedRecord = RecordColumns & Record<string, unknown>;

export interface RecordList {
  page: number;
  perPage: number;
  totalItems: number;
  totalPages: number;
  items: ProjectedRecord[];
}

function recordSelection(target: WritableRecordCollection) {
  const { name: table } = target;
  const fields = target.fields.filter(({ hidden }) => !hidden);
  const columns = [
    "id",
    "created_at",
    "updated_at",
    ...fields.map(({ name }) => name),
  ]
    .map((column) => `"${column}"`)
    .join(", ");
  return { table, columns, fields };
}

export async function listCollectionRecords(
  db: CollectionSchemaDatabase,
  target: WritableRecordCollection,
  { page, perPage, offset }: RecordPage,
  rule: CompiledRecordRule,
): Promise<RecordList | "schema_conflict" | "unauthorized"> {
  const { table, columns, fields } = recordSelection(target);
  const revision = target.revision;
  const [state, count, records] = await db.batch([
    db
      .prepare(
        `SELECT ${currentSchemaRevisionSql} AS revision, (${rule.sql}) AS authorized`,
      )
      .bind(...rule.bindings),
    db
      .prepare(
        `SELECT count(*) AS totalItems, ${currentSchemaRevisionSql} AS revision
         FROM "${table}" WHERE ${rule.sql}`,
      )
      .bind(...rule.bindings),
    db
      .prepare(`
        SELECT ${columns} FROM "${table}"
        WHERE ${currentSchemaRevisionSql} = ? AND ${rule.sql}
        ORDER BY created_at DESC, id ASC
        LIMIT ? OFFSET ?
      `)
      .bind(revision, ...rule.bindings, perPage, offset),
  ]);
  const current = state.results[0] as
    | { revision: string; authorized: number }
    | undefined;
  if (!current) throw new Error("Catalog revision is unavailable");
  if (!current.authorized) return "unauthorized";
  if (current.revision !== revision) return "schema_conflict";

  const totals = count.results[0] as
    | { totalItems: number; revision: string }
    | undefined;
  if (!totals) throw new Error("Record count is unavailable");
  // A schema save may have changed which columns can be returned.
  if (totals.revision !== revision) return "schema_conflict";
  const { totalItems } = totals;
  const items = (records.results as ProjectedRecord[]).map((row) =>
    projectCollectionRecord(fields, row),
  );
  return {
    page,
    perPage,
    totalItems,
    totalPages: Math.ceil(totalItems / perPage),
    items,
  };
}

export async function viewCollectionRecord(
  db: CollectionSchemaDatabase,
  target: WritableRecordCollection,
  id: string,
  rule: CompiledRecordRule,
): Promise<
  ProjectedRecord | "record_not_found" | "schema_conflict" | "unauthorized"
> {
  const { table, columns, fields } = recordSelection(target);
  const revision = target.revision;
  const [state, records] = await db.batch([
    db
      .prepare(
        `SELECT ${currentSchemaRevisionSql} AS revision, (${rule.sql}) AS authorized`,
      )
      .bind(...rule.bindings),
    db
      .prepare(`
        SELECT ${columns} FROM "${table}"
        WHERE id = ? AND ${currentSchemaRevisionSql} = ? AND ${rule.sql}
      `)
      .bind(id, revision, ...rule.bindings),
  ]);
  // Check visibility at the same database snapshot as the record lookup.
  const current = state.results[0] as
    | { revision: string; authorized: number }
    | undefined;
  if (!current) throw new Error("Catalog revision is unavailable");
  if (!current.authorized) return "unauthorized";
  if (current.revision !== revision) return "schema_conflict";

  const [record] = records.results as ProjectedRecord[];
  return record ? projectCollectionRecord(fields, record) : "record_not_found";
}

import type { CollectionSchemaDatabase } from "../schema/apply-base-collection";
import { parseBaseCollectionDefinition } from "../schema/base-collection";
import { currentSchemaRevisionSql } from "../schema/revision";
import { type CatalogCollection, readCollectionCatalog } from "./catalog";
import type { RecordPage } from "./record-pagination";
import {
  projectCollectionRecord,
  type RecordColumns,
} from "./record-projection";

type ProjectedRecord = RecordColumns & Record<string, unknown>;

interface RecordList {
  page: number;
  perPage: number;
  totalItems: number;
  totalPages: number;
  items: ProjectedRecord[];
}

function recordSelection(catalog: CatalogCollection | undefined) {
  if (!catalog) return null;

  let table: string;
  let publicFields: string[];
  if (
    catalog.name === "__admins" &&
    catalog.isSystem &&
    catalog.kind === "auth"
  ) {
    table = "__admins";
    // Select only known account fields even if the system catalog is misconfigured.
    publicFields = ["name", "email"].filter((name) =>
      catalog.fields.some(
        (field) => field.name === name && field.hidden === false,
      ),
    );
  } else if (catalog.kind === "base" && !catalog.isSystem) {
    const { isSystem: _isSystem, ...definition } = catalog;
    const collection = parseBaseCollectionDefinition(definition);
    if (!collection) throw new Error("Invalid applied collection");
    table = collection.name;
    publicFields = collection.fields
      .filter((field) => !field.hidden)
      .map((field) => field.name);
  } else {
    return null;
  }

  const columns = ["id", "created_at", "updated_at", ...publicFields]
    .map((column) => `"${column}"`)
    .join(", ");
  return { table, columns, fields: catalog.fields };
}

export async function listCollectionRecords(
  db: CollectionSchemaDatabase,
  name: string,
  { page, perPage, offset }: RecordPage,
): Promise<RecordList | "schema_conflict" | null> {
  const {
    revision,
    collections: [catalog],
  } = await readCollectionCatalog(db, name);
  const selection = recordSelection(catalog);
  if (!selection) return null;

  const { table, columns, fields } = selection;
  const [count, records] = await db.batch([
    db.prepare(
      `SELECT count(*) AS totalItems, ${currentSchemaRevisionSql} AS revision FROM "${table}"`,
    ),
    db
      .prepare(`
        SELECT ${columns} FROM "${table}"
        WHERE ${currentSchemaRevisionSql} = ?
        ORDER BY created_at DESC, id ASC
        LIMIT ? OFFSET ?
      `)
      .bind(revision, perPage, offset),
  ]);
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
  name: string,
  id: string,
): Promise<
  | ProjectedRecord
  | "collection_not_found"
  | "record_not_found"
  | "schema_conflict"
> {
  const {
    revision,
    collections: [catalog],
  } = await readCollectionCatalog(db, name);
  const selection = recordSelection(catalog);
  if (!selection) return "collection_not_found";

  const { table, columns, fields } = selection;
  const [state, records] = await db.batch([
    db.prepare(`SELECT ${currentSchemaRevisionSql} AS revision`),
    db
      .prepare(`
        SELECT ${columns} FROM "${table}"
        WHERE id = ? AND ${currentSchemaRevisionSql} = ?
      `)
      .bind(id, revision),
  ]);
  // Check visibility at the same database snapshot as the record lookup.
  const current = state.results[0] as { revision: string } | undefined;
  if (!current) throw new Error("Catalog revision is unavailable");
  if (current.revision !== revision) return "schema_conflict";

  const [record] = records.results as ProjectedRecord[];
  return record ? projectCollectionRecord(fields, record) : "record_not_found";
}

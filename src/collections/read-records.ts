import type { CollectionSchemaDatabase } from "../schema/apply-collection";
import {
  type FieldDefinition,
  isCatalogTableName,
  parseCollectionDefinition,
  visibleAuthFields,
} from "../schema/collection-definition";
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

  const { name: table, isSystem, kind } = catalog;
  let fields: FieldDefinition[];
  if (kind === "auth") {
    if (!isCatalogTableName(table, isSystem))
      throw new Error("Invalid auth collection name");
    fields = visibleAuthFields(catalog.fields);
  } else {
    if (isSystem) return null;
    const { isSystem: _isSystem, ...definition } = catalog;
    const collection = parseCollectionDefinition(definition);
    if (!collection) throw new Error("Invalid applied collection");
    fields = collection.fields.filter((field) => !field.hidden);
  }

  const columns = [
    "id",
    "created_at",
    "updated_at",
    ...fields.map(({ name }) => name),
  ]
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

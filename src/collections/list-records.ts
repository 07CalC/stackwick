import type { CollectionSchemaDatabase } from "../schema/apply-base-collection";
import { parseBaseCollectionDefinition } from "../schema/base-collection";
import { readCollectionCatalog } from "./catalog";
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

export async function listCollectionRecords(
  db: CollectionSchemaDatabase,
  name: string,
  { page, perPage, offset }: RecordPage,
): Promise<RecordList | null> {
  const {
    collections: [catalog],
  } = await readCollectionCatalog(db, name);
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
        (field) => field.name === name && field.public === true,
      ),
    );
  } else if (catalog.kind === "base" && !catalog.isSystem) {
    const { isSystem: _isSystem, ...definition } = catalog;
    const collection = parseBaseCollectionDefinition(definition);
    if (!collection) throw new Error("Invalid applied collection");
    table = collection.name;
    publicFields = collection.fields
      .filter((field) => field.public)
      .map((field) => field.name);
  } else {
    return null;
  }

  const columns = ["id", "created_at", "updated_at", ...publicFields]
    .map((column) => `"${column}"`)
    .join(", ");
  const [count, records] = await db.batch([
    db.prepare(`SELECT count(*) AS totalItems FROM "${table}"`),
    db
      .prepare(`
        SELECT ${columns} FROM "${table}"
        ORDER BY created_at DESC, id ASC
        LIMIT ? OFFSET ?
      `)
      .bind(perPage, offset),
  ]);
  const totalItems = (count.results[0] as { totalItems: number } | undefined)
    ?.totalItems;
  if (totalItems === undefined) throw new Error("Record count is unavailable");
  const items = (records.results as ProjectedRecord[]).map((row) =>
    projectCollectionRecord(catalog.fields, row),
  );
  return {
    page,
    perPage,
    totalItems,
    totalPages: Math.ceil(totalItems / perPage),
    items,
  };
}

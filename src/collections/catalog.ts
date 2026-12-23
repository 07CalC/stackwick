import type { CollectionSchemaDatabase } from "../schema/apply-collection";
import {
  type CollectionDefinition,
  parseCollectionDefinition,
} from "../schema/collection-definition";
import { currentSchemaRevisionSql } from "../schema/revision";

export interface CatalogCollection {
  name: string;
  kind: "base" | "auth";
  isSystem: boolean;
  fields: Record<string, unknown>[];
  indexes: Record<string, unknown>[];
}

export interface AppliedCollection {
  collection: CollectionDefinition;
  revision: string;
}

type CatalogRow = { revision: string } & (
  | { name: null }
  | {
      name: string;
      kind: CatalogCollection["kind"];
      is_system: number;
      fields: string;
      indexes: string;
    }
);

export async function readCollectionCatalog(
  db: Pick<CollectionSchemaDatabase, "prepare">,
  name?: string,
): Promise<{ revision: string; collections: CatalogCollection[] }> {
  // Keep the revision and its definitions in the same database read.
  const { results } = await db
    .prepare(`
      SELECT state.revision, collection.name, collection.kind,
        collection.is_system, collection.fields, collection.indexes
      FROM (SELECT ${currentSchemaRevisionSql} AS revision) AS state
      LEFT JOIN __collections AS collection ON (? IS NULL OR collection.name = ?)
      ORDER BY collection.name
    `)
    .bind(name ?? null, name ?? null)
    .all<CatalogRow>();
  const [state] = results;
  if (!state) throw new Error("Catalog revision is unavailable");

  const collections: CatalogCollection[] = [];
  for (const row of results) {
    if (row.name === null) continue;
    collections.push({
      name: row.name,
      kind: row.kind,
      isSystem: row.is_system === 1,
      fields: JSON.parse(row.fields),
      indexes: JSON.parse(row.indexes),
    });
  }
  return { revision: state.revision, collections };
}

export async function readApplicationCollection(
  db: Pick<CollectionSchemaDatabase, "prepare">,
  name: string,
): Promise<AppliedCollection | null> {
  const {
    revision,
    collections: [catalog],
  } = await readCollectionCatalog(db, name);
  if (!catalog || catalog.isSystem) return null;

  const { isSystem: _isSystem, ...definition } = catalog;
  const collection = parseCollectionDefinition(definition);
  if (!collection) throw new Error("Invalid applied collection");
  return { collection, revision };
}

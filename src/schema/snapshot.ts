import type { CatalogCollection } from "../collections/catalog";

interface SchemaSnapshot {
  version: 1;
  collections: Omit<CatalogCollection, "isSystem">[];
}

export function createSchemaSnapshot(
  collections: readonly CatalogCollection[],
): SchemaSnapshot {
  return {
    version: 1,
    collections: collections
      .filter((collection) => !collection.isSystem)
      .map(({ name, kind, fields, indexes }) => ({
        name,
        kind,
        fields,
        indexes,
      })),
  };
}

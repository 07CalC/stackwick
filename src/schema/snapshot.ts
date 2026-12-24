import type { CatalogCollection } from "../collections/catalog";
import {
  type CollectionSchema,
  hasOnlyKeys,
  parseCollectionDefinition,
  parseSchemaApplyIdentity,
  type SchemaApplyIdentity,
} from "./collection-definition";

const snapshotVersion = 1;

interface SchemaSnapshot {
  version: typeof snapshotVersion;
  collections: Omit<CatalogCollection, "isSystem">[];
}

export interface CollectionSnapshotImport extends SchemaApplyIdentity {
  collections: CollectionSchema[];
}

export function createSchemaSnapshot(
  collections: readonly CatalogCollection[],
): SchemaSnapshot {
  return {
    version: snapshotVersion,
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

export function parseCollectionSnapshotImport(
  input: unknown,
): CollectionSnapshotImport | null {
  if (
    !hasOnlyKeys(input, ["id", "parentRevision", "snapshot"]) ||
    !hasOnlyKeys(input.snapshot, ["version", "collections"]) ||
    input.snapshot.version !== snapshotVersion ||
    !Array.isArray(input.snapshot.collections)
  ) {
    return null;
  }
  const identity = parseSchemaApplyIdentity(input);
  if (!identity) return null;

  const collections: CollectionSchema[] = [];
  const objectNames = new Set<string>();
  for (const definition of input.snapshot.collections) {
    if (
      !hasOnlyKeys(definition, ["name", "kind", "fields", "indexes"]) ||
      !Array.isArray(definition.fields) ||
      !Array.isArray(definition.indexes) ||
      !definition.fields.every(
        (field: unknown) =>
          typeof field === "object" &&
          field !== null &&
          "hidden" in field &&
          typeof field.hidden === "boolean",
      )
    ) {
      return null;
    }
    const collection = parseCollectionDefinition(definition, {
      exactFields: true,
    });
    if (!collection) return null;
    for (const name of [
      collection.name,
      ...collection.indexes.map((index) => index.name),
    ]) {
      if (objectNames.has(name)) return null;
      objectNames.add(name);
    }
    collections.push({ ...identity, ...collection });
  }
  return { ...identity, collections };
}

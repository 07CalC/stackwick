import type { CatalogCollection } from "../collections/catalog";
import {
  type BaseCollectionSchema,
  hasOnlyKeys,
  parseBaseCollectionCreate,
  parseSchemaApplyIdentity,
  type SchemaApplyIdentity,
} from "./base-collection";

const snapshotVersion = 2;

interface SchemaSnapshot {
  version: typeof snapshotVersion;
  collections: Omit<CatalogCollection, "isSystem">[];
}

export interface BaseCollectionSnapshotImport extends SchemaApplyIdentity {
  collections: BaseCollectionSchema[];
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

export function parseBaseCollectionSnapshotImport(
  input: unknown,
): BaseCollectionSnapshotImport | null {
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

  const collections: BaseCollectionSchema[] = [];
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
    const collection = parseBaseCollectionCreate({
      ...identity,
      ...definition,
    });
    if (!collection) return null;
    for (const name of [
      collection.name,
      ...collection.indexes.map((index) => index.name),
    ]) {
      if (objectNames.has(name)) return null;
      objectNames.add(name);
    }
    collections.push(collection);
  }
  return { ...identity, collections };
}

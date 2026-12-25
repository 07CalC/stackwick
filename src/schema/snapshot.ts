import type { CatalogCollection } from "../collections/catalog";
import type { InputIssue } from "../validation";
import {
  type CollectionSchema,
  hasOnlyKeys,
  parseCollectionDefinition,
  parseSchemaApplyIdentity,
  type SchemaApplyIdentity,
} from "./collection-definition.ts";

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
  report?: (issue: InputIssue) => void,
): CollectionSnapshotImport | null {
  if (
    !hasOnlyKeys(input, ["id", "parentRevision", "snapshot"]) ||
    !hasOnlyKeys(input.snapshot, ["version", "collections"])
  ) {
    report?.({
      code: "invalid_object",
      message: "Send an apply ID, parent revision, and a snapshot object.",
    });
    return null;
  }
  const identity = parseSchemaApplyIdentity(input, report);
  const validVersion = input.snapshot.version === snapshotVersion;
  if (!validVersion) {
    report?.({
      field: "snapshot.version",
      code: "unsupported_version",
      message: `Use snapshot version ${snapshotVersion}.`,
    });
  }
  if (!Array.isArray(input.snapshot.collections)) {
    report?.({
      field: "snapshot.collections",
      code: "invalid_array",
      message: "Send an array of collection definitions.",
    });
    return null;
  }
  if (!validVersion) return null;

  const collections: Omit<CollectionSchema, keyof SchemaApplyIdentity>[] = [];
  const objectNames = new Set<string>();
  let invalid = false;
  for (const [position, definition] of input.snapshot.collections.entries()) {
    const field = `snapshot.collections.${position}`;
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
      report?.({
        field,
        code: "incomplete_definition",
        message:
          "Include fields and indexes arrays and an explicit hidden flag for every field.",
      });
      invalid = true;
      continue;
    }
    const collection = parseCollectionDefinition(definition, {
      exactFields: true,
      legacyTimestamps: true,
      report: (issue) =>
        report?.({
          ...issue,
          field: issue.field ? `${field}.${issue.field}` : field,
        }),
    });
    if (!collection) {
      invalid = true;
      continue;
    }
    for (const name of [
      collection.name,
      ...collection.indexes.map((index) => index.name),
    ]) {
      if (objectNames.has(name)) {
        report?.({
          field,
          code: "duplicate_schema_name",
          message:
            "Use distinct collection and index names across the snapshot.",
        });
        invalid = true;
      }
      objectNames.add(name);
    }
    collections.push(collection);
  }
  return identity && !invalid
    ? {
        ...identity,
        collections: collections.map((collection) => ({
          ...identity,
          ...collection,
        })),
      }
    : null;
}

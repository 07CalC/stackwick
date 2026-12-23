import { type AdminDatabase, liveAdminSessions } from "../auth/admins";
import { readCollectionCatalog } from "../collections/catalog";
import {
  type BaseCollectionSchema,
  type BaseCollectionUpdate,
  compileBaseCollection,
  compileBaseCollectionUpdate,
  parseBaseCollectionCreate,
  type SchemaApplyIdentity,
} from "./base-collection";
import { currentSchemaRevisionSql } from "./revision";
import type { BaseCollectionSnapshotImport } from "./snapshot";

interface SchemaStatement {
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
  bind(...values: (string | number | null)[]): SchemaStatement;
}

export interface CollectionSchemaDatabase extends AdminDatabase {
  prepare(sql: string): SchemaStatement;
  batch(statements: SchemaStatement[]): Promise<{ results: unknown[] }[]>;
}

type SchemaConflict = "unauthorized" | "conflict";

interface SchemaWrites {
  statements: SchemaStatement[];
  newObjects: string[];
  newCollections: string[];
}

function createCollectionWrites(
  db: CollectionSchemaDatabase,
  collection: BaseCollectionSchema,
): SchemaWrites {
  const { name, kind, fields, indexes } = collection;
  return {
    statements: [
      ...compileBaseCollection(collection).map((sql) => db.prepare(sql)),
      db
        .prepare(`
        INSERT INTO __collections (name, kind, fields, indexes)
        VALUES (?, ?, ?, ?)
      `)
        .bind(name, kind, JSON.stringify(fields), JSON.stringify(indexes)),
    ],
    newObjects: [name, ...indexes.map((index) => index.name)],
    newCollections: [name],
  };
}

function updateCollectionWrites(
  db: CollectionSchemaDatabase,
  update: NonNullable<ReturnType<typeof compileBaseCollectionUpdate>>,
): SchemaWrites {
  const { name, fields, indexes } = update.collection;
  return {
    statements: [
      ...update.statements.map((sql) => db.prepare(sql)),
      db
        .prepare(`
        UPDATE __collections SET fields = ?, indexes = ?
        WHERE name = ? AND kind = 'base' AND is_system = 0
      `)
        .bind(JSON.stringify(fields), JSON.stringify(indexes), name),
    ],
    newObjects: update.indexNames,
    newCollections: [],
  };
}

export async function applyBaseCollection(
  db: CollectionSchemaDatabase,
  collection: BaseCollectionSchema,
  sessionId: string,
): Promise<"created" | SchemaConflict> {
  const result = await applySchemaWrites(
    db,
    collection,
    sessionId,
    createCollectionWrites(db, collection),
  );
  return result === "applied" ? "created" : result;
}

type UpdateResult =
  | { status: "updated"; collection: BaseCollectionSchema }
  | { status: "missing" | "invalid" | SchemaConflict };

export async function updateBaseCollection(
  db: CollectionSchemaDatabase,
  { schema: desired, explicitVisibility }: BaseCollectionUpdate,
  sessionId: string,
): Promise<UpdateResult> {
  const current = await db
    .prepare(`
    SELECT state.revision, state.reused, collection.fields, collection.indexes
    FROM (
      SELECT ${currentSchemaRevisionSql} AS revision,
        EXISTS (SELECT 1 FROM __migrations WHERE id = ?) AS reused
    ) AS state
    LEFT JOIN __collections AS collection
      ON collection.name = ? AND collection.kind = 'base' AND collection.is_system = 0
  `)
    .bind(desired.id, desired.name)
    .first<{
      revision: string;
      reused: number;
      fields: string | null;
      indexes: string | null;
    }>();
  if (!current) throw new Error("Schema state is unavailable");
  if (current.reused || current.revision !== desired.parentRevision)
    return { status: "conflict" };
  if (current.fields === null || current.indexes === null)
    return { status: "missing" };

  const applied = parseBaseCollectionCreate({
    ...desired,
    fields: JSON.parse(current.fields),
    indexes: JSON.parse(current.indexes),
  });
  if (!applied) throw new Error("Invalid applied collection");
  const existingVisibility = new Map(
    applied.fields.map(({ name, hidden }) => [name, hidden]),
  );
  const update = compileBaseCollectionUpdate(applied, {
    ...desired,
    fields: desired.fields.map((field) =>
      explicitVisibility.has(field.name)
        ? field
        : {
            ...field,
            hidden: existingVisibility.get(field.name) ?? field.hidden,
          },
    ),
  });
  if (!update) return { status: "invalid" };

  const result = await applySchemaWrites(
    db,
    desired,
    sessionId,
    updateCollectionWrites(db, update),
  );
  return result === "applied"
    ? { status: "updated", collection: update.collection }
    : { status: result };
}

type ImportResult =
  | { status: "complete"; revision: string; applied: boolean }
  | { status: SchemaConflict };

export async function importBaseCollectionSnapshot(
  db: CollectionSchemaDatabase,
  input: BaseCollectionSnapshotImport,
  sessionId: string,
): Promise<ImportResult> {
  const catalog = await readCollectionCatalog(db);
  const state = await db
    .prepare(`
    SELECT ${currentSchemaRevisionSql} AS revision,
      EXISTS (SELECT 1 FROM __migrations WHERE id = ?) AS reused
  `)
    .bind(input.id)
    .first<{ revision: string; reused: number }>();
  if (!state) throw new Error("Schema state is unavailable");
  if (
    state.reused ||
    state.revision !== input.parentRevision ||
    catalog.revision !== input.parentRevision
  )
    return { status: "conflict" };

  const existing = new Map(
    catalog.collections.map((entry) => [entry.name, entry]),
  );
  const writes: SchemaWrites = {
    statements: [],
    newObjects: [],
    newCollections: [],
  };
  for (const desired of input.collections) {
    const entry = existing.get(desired.name);
    let collectionWrites: SchemaWrites;
    if (!entry) {
      collectionWrites = createCollectionWrites(db, desired);
    } else {
      if (entry.isSystem || entry.kind !== desired.kind)
        return { status: "conflict" };
      const applied = parseBaseCollectionCreate({
        ...desired,
        fields: entry.fields,
        indexes: entry.indexes,
      });
      if (!applied) throw new Error("Invalid applied collection");
      const update = compileBaseCollectionUpdate(applied, desired, "snapshot");
      if (!update) return { status: "conflict" };
      if (update.statements.length === 0) continue;
      collectionWrites = updateCollectionWrites(db, update);
    }
    writes.statements.push(...collectionWrites.statements);
    writes.newObjects.push(...collectionWrites.newObjects);
    writes.newCollections.push(...collectionWrites.newCollections);
  }
  if (writes.statements.length === 0) {
    return { status: "complete", revision: catalog.revision, applied: false };
  }

  const result = await applySchemaWrites(db, input, sessionId, writes);
  return result === "applied"
    ? { status: "complete", revision: input.id, applied: true }
    : { status: result };
}

async function applySchemaWrites(
  db: CollectionSchemaDatabase,
  { id, parentRevision }: SchemaApplyIdentity,
  sessionId: string,
  { statements, newObjects, newCollections }: SchemaWrites,
): Promise<"applied" | SchemaConflict> {
  try {
    await db.batch([
      // A failed revision or session check must abort the entire batch.
      db
        .prepare(`
        INSERT INTO __migrations (id, parent_revision)
        VALUES (?, CASE WHEN ${currentSchemaRevisionSql} = ?
          AND EXISTS (${liveAdminSessions} AND sessions.id = ?)
          THEN ? ELSE NULL END)
      `)
        .bind(id, parentRevision, sessionId, parentRevision),
      ...statements,
    ]);
    return "applied";
  } catch (error) {
    const state = await db
      .prepare(`
      SELECT
        EXISTS (${liveAdminSessions} AND sessions.id = ?) AS authorized,
        ${currentSchemaRevisionSql} AS revision,
        EXISTS (SELECT 1 FROM __migrations WHERE id = ?) AS reused,
        (EXISTS (
            SELECT 1 FROM __collections WHERE name IN (SELECT value FROM json_each(?))
          )
          OR EXISTS (
            SELECT 1 FROM sqlite_schema
            WHERE type IN ('table', 'view', 'index')
              AND lower(name) IN (SELECT value FROM json_each(?))
          )) AS taken
    `)
      .bind(
        sessionId,
        id,
        JSON.stringify(newCollections),
        JSON.stringify(newObjects),
      )
      .first<{
        authorized: number;
        revision: string;
        reused: number;
        taken: number;
      }>();
    if (state && !state.authorized) return "unauthorized";
    if (
      state &&
      (state.reused || state.taken || state.revision !== parentRevision)
    ) {
      return "conflict";
    }
    if (
      error instanceof Error &&
      error.message.includes("UNIQUE constraint failed:")
    ) {
      return "conflict";
    }
    throw error;
  }
}

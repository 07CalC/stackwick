import { type AdminDatabase, liveAdminSessions } from "../auth/admins";
import {
  type BaseCollectionSchema,
  compileBaseCollection,
  compileBaseCollectionUpdate,
  parseBaseCollectionCreate,
} from "./base-collection";
import { currentSchemaRevisionSql } from "./revision";

interface SchemaStatement {
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
  bind(...values: (string | number | null)[]): SchemaStatement;
}

export interface CollectionSchemaDatabase extends AdminDatabase {
  prepare(sql: string): SchemaStatement;
  batch(statements: SchemaStatement[]): Promise<unknown>;
}

type SchemaConflict = "unauthorized" | "conflict";

interface SchemaWrites {
  statements: SchemaStatement[];
  newObjects: string[];
  newCollection?: string;
}

export async function applyBaseCollection(
  db: CollectionSchemaDatabase,
  collection: BaseCollectionSchema,
  sessionId: string,
): Promise<"created" | SchemaConflict> {
  const { name, kind, fields, indexes } = collection;
  const result = await applySchemaWrites(db, collection, sessionId, {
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
    newCollection: name,
  });
  return result === "applied" ? "created" : result;
}

type UpdateResult =
  | { status: "updated"; collection: BaseCollectionSchema }
  | { status: "missing" | "invalid" | SchemaConflict };

export async function updateBaseCollection(
  db: CollectionSchemaDatabase,
  desired: BaseCollectionSchema,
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
  const update = compileBaseCollectionUpdate(applied, desired);
  if (!update) return { status: "invalid" };

  const { fields, indexes } = update.collection;
  const result = await applySchemaWrites(db, desired, sessionId, {
    statements: [
      ...update.statements.map((sql) => db.prepare(sql)),
      db
        .prepare(`
        UPDATE __collections SET fields = ?, indexes = ?
        WHERE name = ? AND kind = 'base' AND is_system = 0
      `)
        .bind(JSON.stringify(fields), JSON.stringify(indexes), desired.name),
    ],
    newObjects: update.indexNames,
  });
  return result === "applied"
    ? { status: "updated", collection: update.collection }
    : { status: result };
}

async function applySchemaWrites(
  db: CollectionSchemaDatabase,
  { id, parentRevision }: Pick<BaseCollectionSchema, "id" | "parentRevision">,
  sessionId: string,
  { statements, newObjects, newCollection }: SchemaWrites,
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
        (EXISTS (SELECT 1 FROM __collections WHERE name = ?)
          OR EXISTS (
            SELECT 1 FROM sqlite_schema
            WHERE type IN ('table', 'view', 'index')
              AND lower(name) IN (SELECT value FROM json_each(?))
          )) AS taken
    `)
      .bind(sessionId, id, newCollection ?? null, JSON.stringify(newObjects))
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

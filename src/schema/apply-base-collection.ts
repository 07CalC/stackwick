import { type AdminDatabase, liveAdminSessions } from "../auth/admins";
import {
  type BaseCollectionCreate,
  compileBaseCollection,
} from "./base-collection";

interface SchemaStatement {
  first<T>(): Promise<T | null>;
  bind(...values: (string | number | null)[]): SchemaStatement;
}

export interface CollectionSchemaDatabase extends AdminDatabase {
  prepare(sql: string): SchemaStatement;
  batch(statements: SchemaStatement[]): Promise<unknown>;
}

type ApplyResult = "created" | "unauthorized" | "conflict";

const currentRevision = `COALESCE(
  (SELECT id FROM __migrations ORDER BY sequence DESC LIMIT 1),
  'root'
)`;

export async function applyBaseCollection(
  db: CollectionSchemaDatabase,
  collection: BaseCollectionCreate,
  sessionId: string,
): Promise<ApplyResult> {
  const { id, parentRevision, name, kind, fields, indexes } = collection;
  const schema = compileBaseCollection(collection);
  try {
    await db.batch([
      // A failed revision or session check must abort the entire batch.
      db
        .prepare(`
        INSERT INTO __migrations (id, parent_revision)
        VALUES (?, CASE WHEN ${currentRevision} = ?
          AND EXISTS (${liveAdminSessions} AND sessions.id = ?)
          THEN ? ELSE NULL END)
      `)
        .bind(id, parentRevision, sessionId, parentRevision),
      ...schema.map((sql) => db.prepare(sql)),
      db
        .prepare(`
        INSERT INTO __collections (name, kind, fields, indexes)
        VALUES (?, ?, ?, ?)
      `)
        .bind(name, kind, JSON.stringify(fields), JSON.stringify(indexes)),
    ]);
    return "created";
  } catch (error) {
    const state = await db
      .prepare(`
      SELECT
        EXISTS (${liveAdminSessions} AND sessions.id = ?) AS authorized,
        ${currentRevision} AS revision,
        EXISTS (SELECT 1 FROM __migrations WHERE id = ?) AS reused,
        (EXISTS (SELECT 1 FROM __collections WHERE name = ?)
          OR EXISTS (
            SELECT 1 FROM sqlite_schema
            WHERE type IN ('table', 'view', 'index')
              AND lower(name) IN (SELECT value FROM json_each(?))
          )) AS taken
    `)
      .bind(
        sessionId,
        id,
        name,
        JSON.stringify([name, ...indexes.map((index) => index.name)]),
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
    throw error;
  }
}

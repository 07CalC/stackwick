import { liveAdminSessions } from "../auth/admins";
import type { CollectionSchemaDatabase } from "../schema/apply-base-collection";
import { parseBaseCollectionDefinition } from "../schema/base-collection";
import { currentSchemaRevisionSql } from "../schema/revision";
import { readCollectionCatalog } from "./catalog";
import {
  projectCollectionRecord,
  type RecordColumns,
} from "./record-projection";
import { parseNewRecordValues } from "./record-values";

type CreateRecordResult =
  | { status: "created"; record: RecordColumns & Record<string, unknown> }
  | { status: "missing" | "invalid" | "unauthorized" | "conflict" };

export async function createBaseRecord(
  db: CollectionSchemaDatabase,
  collectionName: string,
  input: unknown,
  sessionId: string,
): Promise<CreateRecordResult> {
  const {
    revision,
    collections: [catalog],
  } = await readCollectionCatalog(db, collectionName);
  if (!catalog || catalog.isSystem || catalog.kind !== "base")
    return { status: "missing" };

  const { isSystem: _isSystem, ...definition } = catalog;
  const collection = parseBaseCollectionDefinition(definition);
  if (!collection) throw new Error("Invalid applied collection");
  const values = parseNewRecordValues(collection.fields, input);
  if (!values) return { status: "invalid" };

  const builtIns = ["id", "created_at", "updated_at"];
  const columns = [...builtIns, ...collection.fields.map(({ name }) => name)];
  const publicColumns = [
    ...builtIns,
    ...collection.fields
      .filter((field) => !field.hidden)
      .map(({ name }) => name),
  ];
  const now = new Date().toISOString();
  const stored = [crypto.randomUUID(), now, now, ...values];
  // One JSON binding leaves room for the session and revision checks on wide tables.
  const projectedValues = columns.map(
    (_, index) => `json_extract(input_json, '$[${index}]')`,
  );

  let row: (RecordColumns & Record<string, unknown>) | null;
  try {
    row = await db
      .prepare(`
      INSERT INTO "${collection.name}" (${columns.map((name) => `"${name}"`).join(", ")})
      SELECT ${projectedValues.join(", ")}
      FROM (SELECT ? AS input_json)
      WHERE ${currentSchemaRevisionSql} = ?
        AND EXISTS (${liveAdminSessions} AND sessions.id = ?)
      RETURNING ${publicColumns.map((name) => `"${name}"`).join(", ")}
    `)
      .bind(JSON.stringify(stored), revision, sessionId)
      .first<RecordColumns & Record<string, unknown>>();
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes("UNIQUE constraint failed:")
    ) {
      return { status: "conflict" };
    }
    throw error;
  }
  if (row)
    return {
      status: "created",
      record: projectCollectionRecord(collection.fields, row),
    };

  const session = await db
    .prepare(`${liveAdminSessions} AND sessions.id = ?`)
    .bind(sessionId)
    .first<{ id: string }>();
  return { status: session ? "conflict" : "unauthorized" };
}

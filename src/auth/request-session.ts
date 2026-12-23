import type { CollectionSchemaDatabase } from "../schema/apply-collection";
import { isCatalogTableName } from "../schema/collection-definition";
import {
  liveSessionConditionsSql,
  sessionTokenPattern,
  tokenVerifier,
} from "./sessions";

export interface RequestSession {
  id: string;
  collectionName: string;
  recordId: string;
  isSystem: boolean;
}

export function readBearerToken(
  authorization: string | undefined,
): string | undefined {
  return /^Bearer ([^\s]+)$/i.exec(authorization ?? "")?.[1];
}

interface SessionRow {
  id: string;
  collection_name: string;
  record_id: string;
  is_system: number;
}

export async function resolveRequestSession(
  db: CollectionSchemaDatabase,
  token: string,
): Promise<RequestSession | null> {
  if (!sessionTokenPattern.test(token)) return null;

  const row = await db
    .prepare(`
      SELECT sessions.id, sessions.collection_name, sessions.record_id,
        collections.is_system
      FROM __sessions AS sessions
      JOIN __collections AS collections ON collections.name = sessions.collection_name
      WHERE sessions.token_verifier = ? AND ${liveSessionConditionsSql}
        AND collections.kind = 'auth'
    `)
    .bind(tokenVerifier(token))
    .first<SessionRow>();
  if (!row) return null;

  const isSystem = row.is_system === 1;
  if (!isCatalogTableName(row.collection_name, isSystem)) {
    throw new Error("Invalid session collection");
  }
  const account = await db
    .prepare(`SELECT 1 AS present FROM "${row.collection_name}" WHERE id = ?`)
    .bind(row.record_id)
    .first<{ present: number }>();
  if (!account) return null;

  return {
    id: row.id,
    collectionName: row.collection_name,
    recordId: row.record_id,
    isSystem,
  };
}

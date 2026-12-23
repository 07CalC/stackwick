import {
  liveSessionConditionsSql,
  sessionTokenPattern,
  tokenVerifier,
} from "./sessions";

export interface AdminDatabase {
  prepare(query: string): {
    first<T>(): Promise<T | null>;
    bind(...values: (string | number | null)[]): {
      first<T>(): Promise<T | null>;
    };
  };
}

// Use the same live-account and session predicates at lookup and at the write.
const liveAdminSessionRows = `
  FROM __sessions AS sessions
  JOIN __admins AS admins ON admins.id = sessions.record_id
  JOIN __collections AS collection ON collection.name = sessions.collection_name
  WHERE sessions.collection_name = '__admins' AND ${liveSessionConditionsSql}
    AND collection.kind = 'auth' AND collection.is_system = 1
`;
export const liveAdminSessions = `SELECT sessions.id ${liveAdminSessionRows}`;

export async function resolveAdminSession(
  db: AdminDatabase,
  token: string,
): Promise<{ id: string } | null> {
  if (!sessionTokenPattern.test(token)) return null;
  return db
    .prepare(`${liveAdminSessions} AND sessions.token_verifier = ?`)
    .bind(tokenVerifier(token))
    .first<{ id: string }>();
}

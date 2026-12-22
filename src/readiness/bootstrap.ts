export interface ReadinessDatabase {
  prepare(query: string): { first<T>(): Promise<T | null> };
}

export async function bootstrapIsReady(
  db: ReadinessDatabase,
): Promise<boolean> {
  try {
    const result = await db
      .prepare(`
      SELECT (
        EXISTS (
          SELECT 1 FROM __collections
          WHERE name = '__admins' AND kind = 'auth' AND is_system = 1
        )
        AND (
          SELECT COUNT(*) FROM sqlite_schema
          WHERE type = 'table' AND name IN ('__admins', '__migrations')
        ) = 2
      ) AS ready
    `)
      .first<{ ready: number }>();
    return result?.ready === 1;
  } catch {
    // An empty or unavailable D1 database has the same public readiness state.
    return false;
  }
}

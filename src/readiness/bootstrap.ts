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
            AND json_array_length(fields) > 0 AND json_type(indexes) = 'array'
            AND (list_rule IS NULL OR json_type(list_rule) = 'object')
            AND (view_rule IS NULL OR json_type(view_rule) = 'object')
            AND (create_rule IS NULL OR json_type(create_rule) = 'object')
            AND (update_rule IS NULL OR json_type(update_rule) = 'object')
            AND (delete_rule IS NULL OR json_type(delete_rule) = 'object')
            AND EXISTS (
              SELECT 1 FROM json_each(__collections.fields)
              WHERE json_extract(value, '$.name') = 'name'
                AND json_type(value, '$.hidden') = 'false'
                AND json_type(value, '$.required') = 'true'
            )
            AND EXISTS (
              SELECT 1 FROM json_each(__collections.fields)
              WHERE json_extract(value, '$.name') = 'email'
                AND json_type(value, '$.hidden') = 'true'
            )
            AND EXISTS (
              SELECT 1 FROM json_each(__collections.fields)
              WHERE json_extract(value, '$.name') = 'password'
                AND json_type(value, '$.checks.minLength') = 'integer'
                AND json_type(value, '$.checks.maxLength') = 'integer'
            )
        )
        AND EXISTS (
          SELECT 1 FROM __collections
          WHERE name = '__sessions' AND kind = 'base' AND is_system = 1
            AND list_rule IS NOT NULL AND view_rule IS NOT NULL
            AND create_rule IS NOT NULL AND update_rule IS NOT NULL
            AND delete_rule IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM json_each(__collections.fields)
              WHERE json_extract(value, '$.name') = 'token_verifier'
                AND json_type(value, '$.hidden') = 'true'
            )
        )
        AND EXISTS (
          SELECT 1 FROM pragma_table_info('__admins')
          WHERE name = 'name' AND type = 'TEXT'
        )
        AND NOT EXISTS (
          SELECT 1 FROM pragma_table_info('__migrations')
          WHERE name = 'payload'
        )
        AND (
          SELECT COUNT(*) FROM sqlite_schema
          WHERE type = 'table' AND name IN ('__admins', '__migrations', '__sessions')
        ) = 3
      ) AS ready
    `)
      .first<{ ready: number }>();
    return result?.ready === 1;
  } catch {
    // An empty or unavailable D1 database has the same public readiness state.
    return false;
  }
}

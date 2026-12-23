export const currentSchemaRevisionSql = `COALESCE(
  (SELECT id FROM __migrations ORDER BY sequence DESC LIMIT 1),
  'root'
)`;

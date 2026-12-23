interface RecordColumns {
  id: string;
  created_at: string;
  updated_at: string;
}

export function projectCollectionRecord(
  catalogFields: string,
  {
    id,
    created_at,
    updated_at,
    ...fields
  }: RecordColumns & Record<string, unknown>,
): RecordColumns & Record<string, unknown> {
  const definitions: unknown = JSON.parse(catalogFields);
  if (!Array.isArray(definitions)) throw new Error("Invalid catalog fields");

  // Callers select record columns explicitly. Credential storage stays private.
  const publicFields = new Set<string>();
  const entries: unknown[] = definitions;
  for (const field of entries) {
    if (
      typeof field === "object" &&
      field !== null &&
      "name" in field &&
      typeof field.name === "string" &&
      "public" in field &&
      field.public === true
    ) {
      publicFields.add(field.name);
    }
  }
  return {
    ...Object.fromEntries(
      Object.entries(fields).filter(([name]) => publicFields.has(name)),
    ),
    id,
    created_at,
    updated_at,
  };
}

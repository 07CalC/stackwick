export interface RecordColumns {
  id: string;
  created_at: string;
  updated_at: string;
}

export function projectCollectionRecord(
  catalogFields: unknown,
  {
    id,
    created_at,
    updated_at,
    ...fields
  }: RecordColumns & Record<string, unknown>,
): RecordColumns & Record<string, unknown> {
  if (!Array.isArray(catalogFields)) throw new Error("Invalid catalog fields");

  // Callers select record columns explicitly. Credential storage stays private.
  const publicFields = new Map<string, boolean>();
  const entries: unknown[] = catalogFields;
  for (const field of entries) {
    if (
      typeof field === "object" &&
      field !== null &&
      "name" in field &&
      typeof field.name === "string" &&
      "hidden" in field &&
      field.hidden === false
    ) {
      publicFields.set(field.name, "type" in field && field.type === "boolean");
    }
  }
  return {
    ...Object.fromEntries(
      Object.entries(fields)
        .filter(([name]) => publicFields.has(name))
        .map(([name, value]) => [
          name,
          publicFields.get(name) && value !== null ? value === 1 : value,
        ]),
    ),
    id,
    created_at,
    updated_at,
  };
}

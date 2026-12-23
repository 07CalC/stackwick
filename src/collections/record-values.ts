import type { FieldDefinition } from "../schema/base-collection";

type StoredRecordValue = string | number | null;

function isRecordValue(
  type: FieldDefinition["type"],
  value: unknown,
): value is string | number | boolean {
  switch (type) {
    case "text":
      return typeof value === "string";
    case "integer":
      return typeof value === "number" && Number.isSafeInteger(value);
    case "real":
      return typeof value === "number" && Number.isFinite(value);
    case "boolean":
      return typeof value === "boolean";
  }
}

export function parseNewRecordValues(
  fields: readonly FieldDefinition[],
  input: unknown,
): StoredRecordValue[] | null {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return null;
  }
  const values = new Map<string, unknown>(Object.entries(input));
  const stored: StoredRecordValue[] = [];
  for (const { name, type, required } of fields) {
    const value = values.get(name);
    values.delete(name);
    if (value === undefined || value === null) {
      if (required) return null;
      stored.push(null);
      continue;
    }
    if (!isRecordValue(type, value)) return null;
    stored.push(typeof value === "boolean" ? Number(value) : value);
  }
  return values.size === 0 ? stored : null;
}

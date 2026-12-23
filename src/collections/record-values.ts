import type { FieldDefinition } from "../schema/collection-definition";

export type StoredRecordValue = string | number | null;
export type RecordFieldValue = [name: string, value: StoredRecordValue];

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

function parseRecordFields(
  fields: readonly FieldDefinition[],
  input: unknown,
  partial: boolean,
): RecordFieldValue[] | null {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return null;
  }
  const values = new Map<string, unknown>(Object.entries(input));
  const stored: RecordFieldValue[] = [];
  for (const { name, type, required } of fields) {
    if (partial && !values.has(name)) continue;
    const value = values.get(name);
    values.delete(name);
    if (value === undefined || value === null) {
      if (required) return null;
      stored.push([name, null]);
      continue;
    }
    if (!isRecordValue(type, value)) return null;
    stored.push([name, typeof value === "boolean" ? Number(value) : value]);
  }
  return values.size === 0 ? stored : null;
}

export function parseNewRecordValues(
  fields: readonly FieldDefinition[],
  input: unknown,
): StoredRecordValue[] | null {
  return (
    parseRecordFields(fields, input, false)?.map(([, value]) => value) ?? null
  );
}

export function parseRecordChanges(
  fields: readonly FieldDefinition[],
  input: unknown,
): RecordFieldValue[] | null {
  return parseRecordFields(fields, input, true);
}

export function parseRecordUpdate(
  fields: readonly FieldDefinition[],
  input: unknown,
): RecordFieldValue[] | null {
  const changes = parseRecordChanges(fields, input);
  return changes?.length ? changes : null;
}

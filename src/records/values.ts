import type { FieldDefinition } from "../schema/collection-definition";
import { acceptsFieldValue } from "../schema/field-values.ts";

export type StoredRecordValue = string | number | null;
export type RecordFieldValue = [name: string, value: StoredRecordValue];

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
  for (const field of fields) {
    const { name } = field;
    const present = values.has(name);
    if (partial && !present) continue;
    const value = present ? values.get(name) : (field.default ?? null);
    values.delete(name);
    if (!acceptsFieldValue(field, value)) return null;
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

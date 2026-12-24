import type { FieldDefinition } from "../schema/collection-definition";
import { checkFieldValue, type FieldValue } from "../schema/field-values.ts";
import type { InputResult } from "../validation.ts";

export type StoredRecordValue = string | number | null;
export type RecordFieldValue = [name: string, value: StoredRecordValue];

function parseRecordFields(
  fields: readonly FieldDefinition[],
  input: unknown,
  partial: boolean,
): InputResult<RecordFieldValue[]> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return {
      issue: { code: "invalid_object", message: "Send a JSON object." },
    };
  }
  const values = new Map<string, unknown>(Object.entries(input));
  const stored: RecordFieldValue[] = [];
  for (const field of fields) {
    const { name } = field;
    const present = values.has(name);
    if (partial && !present) continue;
    const inputValue = present ? values.get(name) : (field.default ?? null);
    values.delete(name);
    const issue = checkFieldValue(field, inputValue);
    if (issue) return { issue: { ...issue, field: name } };
    const value = inputValue as FieldValue;
    stored.push([name, typeof value === "boolean" ? Number(value) : value]);
  }
  for (const name of values.keys()) {
    return {
      issue: {
        code: "field_not_writable",
        message: "This field is unknown or cannot be written.",
        ...(/^[a-z][a-z0-9_]*$/.test(name) &&
          name.length <= 128 && { field: name }),
      },
    };
  }
  return { value: stored };
}

export function parseNewRecordValues(
  fields: readonly FieldDefinition[],
  input: unknown,
): InputResult<StoredRecordValue[]> {
  const parsed = parseRecordFields(fields, input, false);
  return "issue" in parsed
    ? parsed
    : { value: parsed.value.map(([, value]) => value) };
}

export function parseRecordChanges(
  fields: readonly FieldDefinition[],
  input: unknown,
): InputResult<RecordFieldValue[]> {
  return parseRecordFields(fields, input, true);
}

export function parseRecordUpdate(
  fields: readonly FieldDefinition[],
  input: unknown,
): InputResult<RecordFieldValue[]> {
  const changes = parseRecordChanges(fields, input);
  return "issue" in changes || changes.value.length
    ? changes
    : {
        issue: {
          code: "empty_update",
          message: "Send at least one writable field.",
        },
      };
}

import type { FieldDefinition } from "../schema/collection-definition";
import { checkFieldValue, type FieldValue } from "../schema/field-values.ts";
import type { InputIssue, InputResult } from "../validation.ts";

export type StoredRecordValue = string | number | null;
export type RecordFieldValue = [name: string, value: StoredRecordValue];

function parseRecordFields(
  fields: readonly FieldDefinition[],
  input: unknown,
  partial: boolean,
): InputResult<RecordFieldValue[]> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return {
      issues: [{ code: "invalid_object", message: "Send a JSON object." }],
    };
  }
  const values = new Map<string, unknown>(Object.entries(input));
  const stored: RecordFieldValue[] = [];
  const issues: InputIssue[] = [];
  for (const field of fields) {
    const { name } = field;
    const present = values.has(name);
    if (partial && !present) continue;
    const inputValue = present ? values.get(name) : (field.default ?? null);
    values.delete(name);
    const fieldIssues = checkFieldValue(field, inputValue);
    if (fieldIssues.length) {
      issues.push(...fieldIssues.map((issue) => ({ ...issue, field: name })));
      continue;
    }
    const value = inputValue as FieldValue;
    stored.push([name, typeof value === "boolean" ? Number(value) : value]);
  }
  for (const name of values.keys()) {
    const field =
      /^[a-z][a-z0-9_]*$/.test(name) && name.length <= 128 ? name : undefined;
    issues.push({
      code: "field_not_writable",
      message: field
        ? `${field} is unknown or cannot be written.`
        : "An input field is unknown or cannot be written.",
      field,
    });
  }
  return issues.length ? { issues } : { value: stored };
}

export function parseNewRecordValues(
  fields: readonly FieldDefinition[],
  input: unknown,
): InputResult<StoredRecordValue[]> {
  const parsed = parseRecordFields(fields, input, false);
  return parsed.issues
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
  return changes.issues || changes.value.length
    ? changes
    : {
        issues: [
          {
            code: "empty_update",
            message: "Send at least one writable field.",
          },
        ],
      };
}

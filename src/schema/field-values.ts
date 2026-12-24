export type FieldType = "text" | "integer" | "real" | "boolean";
type NonNullScalar = string | number | boolean;
export type FieldValue = NonNullScalar | null;

export interface FieldChecks {
  oneOf?: NonNullScalar[];
  min?: number;
  max?: number;
  minLength?: number;
  maxLength?: number;
}

export function isFieldScalar(
  type: FieldType,
  value: unknown,
): value is NonNullScalar {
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

export function checkFieldValue(
  field: { type: FieldType; required: boolean; checks?: FieldChecks },
  value: unknown,
): InputIssue | null {
  if (value === null) {
    return field.required
      ? { code: "required", message: "A value is required." }
      : null;
  }
  if (!isFieldScalar(field.type, value)) {
    const expected = {
      text: "text",
      integer: "a safe integer",
      real: "a finite number",
      boolean: "true or false",
    }[field.type];
    return { code: "invalid_type", message: `Must be ${expected}.` };
  }
  const { checks } = field;
  if (!checks) return null;
  if (checks.oneOf && !checks.oneOf.includes(value))
    return { code: "not_allowed", message: "Choose an allowed value." };
  if (typeof value === "number") {
    if (checks.min !== undefined && value < checks.min)
      return { code: "min", message: `Must be at least ${checks.min}.` };
    if (checks.max !== undefined && value > checks.max)
      return { code: "max", message: `Must be at most ${checks.max}.` };
  }
  if (typeof value === "string") {
    const length = [...value].length;
    if (checks.minLength !== undefined && length < checks.minLength)
      return {
        code: "min_length",
        message: `Must be at least ${checks.minLength} characters.`,
      };
    if (checks.maxLength !== undefined && length > checks.maxLength)
      return {
        code: "max_length",
        message: `Must be at most ${checks.maxLength} characters.`,
      };
  }
  return null;
}

export function acceptsFieldValue(
  field: Parameters<typeof checkFieldValue>[0],
  value: unknown,
): value is FieldValue {
  return checkFieldValue(field, value) === null;
}

import type { InputIssue } from "../validation.ts";

export type FieldType =
  "text" | "integer" | "real" | "boolean" | "timestamp" | "relation";
type NonNullScalar = string | number | boolean;
export type FieldValue = NonNullScalar | null;

export interface FieldChecks {
  oneOf?: NonNullScalar[];
  min?: number;
  max?: number;
  minLength?: number;
  maxLength?: number;
}

export const fieldCheckKeys = {
  text: ["oneOf", "minLength", "maxLength"],
  integer: ["oneOf", "min", "max"],
  real: ["oneOf", "min", "max"],
  boolean: ["oneOf"],
  timestamp: ["oneOf"],
  relation: [],
} as const satisfies Record<FieldType, readonly (keyof FieldChecks)[]>;

export function isFieldScalar(
  type: FieldType,
  value: unknown,
): value is NonNullScalar {
  switch (type) {
    case "text":
      return typeof value === "string";
    case "timestamp": {
      if (typeof value !== "string") return false;
      const time = Date.parse(value);
      return Number.isFinite(time) && new Date(time).toISOString() === value;
    }
    case "relation":
      return typeof value === "string" && value.length > 0;
    case "integer":
      return typeof value === "number" && Number.isSafeInteger(value);
    case "real":
      return typeof value === "number" && Number.isFinite(value);
    case "boolean":
      return typeof value === "boolean";
  }
}

export function checkFieldValue(
  field: {
    name: string;
    type: FieldType;
    required: boolean;
    checks?: FieldChecks;
  },
  value: unknown,
): InputIssue[] {
  const label = field.name.charAt(0).toUpperCase() + field.name.slice(1);
  if (value === null) {
    return field.required
      ? [{ code: "required", message: `${label} is required.` }]
      : [];
  }
  if (!isFieldScalar(field.type, value)) {
    const expected = {
      text: "text",
      integer: "a safe integer",
      real: "a finite number",
      boolean: "true or false",
      relation: "a non-empty record ID",
      timestamp: "a UTC ISO timestamp (for example, 2026-12-25T10:15:00.000Z)",
    }[field.type];
    return [{ code: "invalid_type", message: `${label} must be ${expected}.` }];
  }
  const { checks } = field;
  if (!checks) return [];
  const issues: InputIssue[] = [];
  if (checks.oneOf && !checks.oneOf.includes(value))
    issues.push({
      code: "not_allowed",
      message: `${label} must be an allowed value.`,
    });
  if (typeof value === "number") {
    if (checks.min !== undefined && value < checks.min)
      issues.push({
        code: "min",
        message: `${label} must be at least ${checks.min}.`,
      });
    if (checks.max !== undefined && value > checks.max)
      issues.push({
        code: "max",
        message: `${label} must be at most ${checks.max}.`,
      });
  }
  if (typeof value === "string") {
    const length = [...value].length;
    if (checks.minLength !== undefined && length < checks.minLength)
      issues.push({
        code: "min_length",
        message: `${label} must be at least ${checks.minLength} characters.`,
      });
    if (checks.maxLength !== undefined && length > checks.maxLength)
      issues.push({
        code: "max_length",
        message: `${label} must be at most ${checks.maxLength} characters.`,
      });
  }
  return issues;
}

export function acceptsFieldValue(
  field: Parameters<typeof checkFieldValue>[0],
  value: unknown,
): value is FieldValue {
  return checkFieldValue(field, value).length === 0;
}

import type { InputIssue } from "../validation.ts";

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

export function acceptsFieldValue(
  field: { type: FieldType; required: boolean; checks?: FieldChecks },
  value: unknown,
): value is FieldValue {
  if (value === null) return !field.required;
  if (!isFieldScalar(field.type, value)) return false;
  const { checks } = field;
  if (!checks) return true;
  if (checks.oneOf && !checks.oneOf.includes(value)) return false;
  if (typeof value === "number") {
    return (
      (checks.min === undefined || value >= checks.min) &&
      (checks.max === undefined || value <= checks.max)
    );
  }
  if (typeof value === "string") {
    const length = [...value].length;
    return (
      (checks.minLength === undefined || length >= checks.minLength) &&
      (checks.maxLength === undefined || length <= checks.maxLength)
    );
  }
  return true;
}

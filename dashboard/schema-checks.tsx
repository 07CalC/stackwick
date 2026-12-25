import { useId } from "react";
import {
  type FieldChecks,
  type FieldType,
  fieldCheckKeys,
} from "../src/schema/field-values.ts";

const boundLabels = {
  min: "Minimum",
  max: "Maximum",
  minLength: "Minimum length",
  maxLength: "Maximum length",
} as const;
type Bound = keyof typeof boundLabels;

interface AllowedValue {
  key: string;
  value: string;
}

export interface ChecksDraft {
  bounds: Partial<Record<Bound, string>>;
  allowed: AllowedValue[];
}

export function checksDraft(checks?: FieldChecks): ChecksDraft {
  const bounds: ChecksDraft["bounds"] = {};
  for (const key of Object.keys(boundLabels) as Bound[]) {
    const value = checks?.[key];
    if (value !== undefined) bounds[key] = String(value);
  }
  return {
    bounds,
    allowed:
      checks?.oneOf?.map((value) => ({
        key: crypto.randomUUID(),
        value: String(value),
      })) ?? [],
  };
}

export function serializeChecks(
  type: FieldType,
  draft: ChecksDraft,
  report: (message: string) => void,
): FieldChecks | undefined {
  const checks: FieldChecks = {};
  function number(value: string, label: string) {
    const result = Number(value);
    if (
      !value.trim() ||
      !Number.isFinite(result) ||
      (type === "integer" && !Number.isSafeInteger(result))
    )
      report(
        `${label} must be ${type === "integer" ? "a safe whole number" : "a finite number"}.`,
      );
    return result;
  }
  for (const check of fieldCheckKeys[type]) {
    if (check === "oneOf") {
      if (draft.allowed.length)
        checks.oneOf = draft.allowed.map(({ value }, index) => {
          if (type === "boolean") return value === "true";
          if (type === "integer" || type === "real")
            return number(value, `Allowed value ${index + 1}`);
          return value;
        });
    } else {
      const value = draft.bounds[check];
      if (value?.trim()) checks[check] = number(value, boundLabels[check]);
    }
  }
  return Object.keys(checks).length ? checks : undefined;
}

export function SchemaChecks({
  type,
  password,
  readOnly,
  draft,
  onChange,
}: {
  type: FieldType;
  password: boolean;
  readOnly: boolean;
  draft: ChecksDraft;
  onChange: (draft: ChecksDraft) => void;
}) {
  const id = useId();
  const checks: readonly (keyof FieldChecks)[] = fieldCheckKeys[type];
  if (!checks.length) return null;
  const bounds = checks.filter((check): check is Bound => check !== "oneOf");
  const numeric = type === "integer" || type === "real";
  return (
    <div className="schema-subsection">
      <h4 className="checks-heading">Validation checks</h4>
      {bounds.length > 0 && (
        <div className="schema-grid">
          {bounds.map((bound) => {
            const inputId = `${id}-${bound}`;
            return (
              <div className="field" key={bound}>
                <label htmlFor={inputId}>{boundLabels[bound]}</label>
                <input
                  id={inputId}
                  type="number"
                  step={type === "real" ? "any" : 1}
                  min={type === "text" ? 0 : undefined}
                  readOnly={readOnly}
                  value={draft.bounds[bound] ?? ""}
                  onChange={(event) =>
                    onChange({
                      ...draft,
                      bounds: { ...draft.bounds, [bound]: event.target.value },
                    })
                  }
                />
              </div>
            );
          })}
        </div>
      )}
      {!password && checks.includes("oneOf") && (
        <div className="schema-subsection">
          <p className="field-help">
            Allowed values
            {type === "timestamp" ? " (UTC ISO timestamps)" : ""}. Leave empty
            to allow any value of this type.
          </p>
          {type === "boolean" ? (
            <div className="schema-options">
              {["true", "false"].map((value) => (
                <label className="inline-check" key={value}>
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={draft.allowed.some(
                      (entry) => entry.value === value,
                    )}
                    onChange={(event) =>
                      onChange({
                        ...draft,
                        allowed: event.target.checked
                          ? [...draft.allowed, { key: value, value }]
                          : draft.allowed.filter(
                              (entry) => entry.value !== value,
                            ),
                      })
                    }
                  />
                  {value === "true" ? "True" : "False"}
                </label>
              ))}
            </div>
          ) : (
            <>
              {draft.allowed.map((entry, index) => {
                const inputId = `${id}-allowed-${entry.key}`;
                return (
                  <div className="allowed-value" key={entry.key}>
                    <div className="field">
                      <label htmlFor={inputId}>Allowed value {index + 1}</label>
                      <input
                        id={inputId}
                        type={numeric ? "number" : "text"}
                        step={type === "real" ? "any" : 1}
                        readOnly={readOnly}
                        value={entry.value}
                        onChange={(event) =>
                          onChange({
                            ...draft,
                            allowed: draft.allowed.map((item) =>
                              item.key === entry.key
                                ? { ...item, value: event.target.value }
                                : item,
                            ),
                          })
                        }
                      />
                    </div>
                    {!readOnly && (
                      <button
                        type="button"
                        aria-label={`Remove allowed value ${index + 1}`}
                        onClick={() =>
                          onChange({
                            ...draft,
                            allowed: draft.allowed.filter(
                              ({ key }) => key !== entry.key,
                            ),
                          })
                        }
                      >
                        Remove
                      </button>
                    )}
                  </div>
                );
              })}
              {!readOnly && (
                <button
                  type="button"
                  className="add-secondary"
                  onClick={() =>
                    onChange({
                      ...draft,
                      allowed: [
                        ...draft.allowed,
                        { key: crypto.randomUUID(), value: "" },
                      ],
                    })
                  }
                >
                  Add allowed value
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

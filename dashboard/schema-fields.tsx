import type { Collection, CollectionField, CollectionIndex } from "./api";
import { type ChecksDraft, checksDraft, SchemaChecks } from "./schema-checks";

export interface SchemaIssue {
  field?: string;
  message: string;
  offset?: number;
}

export interface FieldDraft {
  key: string;
  existing: boolean;
  field: CollectionField;
  defaultText: string;
  checks: ChecksDraft;
}

export interface IndexDraft {
  key: string;
  existing: boolean;
  name: string;
  fieldsText: string;
  unique: boolean;
}

export function fieldDraft(field?: CollectionField): FieldDraft {
  return {
    key: field?.name ?? crypto.randomUUID(),
    existing: Boolean(field),
    field: field ?? { name: "", type: "text", required: false, hidden: false },
    defaultText:
      field?.default === undefined ? "" : JSON.stringify(field.default),
    checks: checksDraft(field?.checks),
  };
}

export function indexDraft(index?: CollectionIndex): IndexDraft {
  return {
    key: index?.name ?? crypto.randomUUID(),
    existing: Boolean(index),
    name: index?.name ?? "",
    fieldsText: index?.fields.join(", ") ?? "",
    unique: index?.unique ?? false,
  };
}

export function indexFields(index: IndexDraft) {
  return index.fieldsText
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
}

const fieldTypes = [
  "text",
  "integer",
  "real",
  "boolean",
  "timestamp",
  "relation",
] as const;

export function IssueList({ issues }: { issues: SchemaIssue[] }) {
  return (
    issues.length > 0 && (
      <ul className="errors" role="alert">
        {Array.from(
          new Set(issues.map(({ message }) => message)),
          (message) => (
            <li key={message}>{message}</li>
          ),
        )}
      </ul>
    )
  );
}

export function SchemaField({
  row,
  kind,
  creating,
  targets,
  issues,
  onChange,
  onRemove,
}: {
  row: FieldDraft;
  kind: Collection["kind"];
  creating: boolean;
  targets: readonly string[];
  issues: SchemaIssue[];
  onChange: (row: FieldDraft) => void;
  onRemove: () => void;
}) {
  const { field, existing, key } = row;
  const auth =
    kind === "auth" &&
    ["email", "password", "password_verifier"].includes(field.name);
  const managed = existing && (field.name === "id" || auth);
  const timestampDefault =
    field.generated ??
    (row.defaultText === "null" ? "null" : row.defaultText ? "fixed" : "");
  const setField = (change: Partial<CollectionField>) =>
    onChange({ ...row, field: { ...field, ...change } });
  return (
    <details className="schema-row" open={!existing || issues.length > 0}>
      <summary>
        <code>{field.name || "Unnamed field"}</code>
        <span>
          {field.type} · {field.required ? "Required" : "Nullable"}
          {field.hidden ? " · Hidden" : ""}
        </span>
      </summary>
      <div className="schema-row-body">
        <IssueList issues={issues} />
        <div className="schema-grid">
          <label>
            Field name{" "}
            <input
              value={field.name}
              readOnly={existing}
              onChange={(event) => setField({ name: event.target.value })}
            />
          </label>
          <label>
            Field type
            <select
              aria-label="Field type"
              disabled={existing}
              value={field.type}
              onChange={(event) => {
                const type = event.target.value as CollectionField["type"];
                onChange({
                  ...row,
                  defaultText: "",
                  checks: checksDraft(),
                  field: {
                    ...field,
                    type,
                    target: undefined,
                    onDelete: undefined,
                    generated: undefined,
                  },
                });
              }}
            >
              {fieldTypes.map((type) => (
                <option key={type}>{type}</option>
              ))}
            </select>
          </label>
          <label className="inline-check">
            <input
              type="checkbox"
              disabled={existing || !creating}
              checked={field.required}
              onChange={(event) => {
                const required = event.target.checked;
                setField({
                  required,
                  onDelete:
                    required && field.onDelete === "setNull"
                      ? "restrict"
                      : field.onDelete,
                });
              }}
            />{" "}
            Required
          </label>
          <label className="inline-check">
            <input
              type="checkbox"
              disabled={managed}
              checked={field.hidden}
              onChange={(event) => setField({ hidden: event.target.checked })}
            />{" "}
            Hidden
          </label>
          {field.type === "relation" && (
            <>
              <label>
                Relation target
                <input
                  list={`targets-${key}`}
                  value={field.target ?? ""}
                  readOnly={existing}
                  onChange={(event) => setField({ target: event.target.value })}
                />
                <datalist id={`targets-${key}`}>
                  {targets.map((target) => (
                    <option key={target} value={target} />
                  ))}
                </datalist>
              </label>
              <label>
                On delete
                <select
                  aria-label="On delete"
                  disabled={existing}
                  value={field.onDelete ?? "restrict"}
                  onChange={(event) =>
                    setField({
                      onDelete: event.target
                        .value as CollectionField["onDelete"],
                    })
                  }
                >
                  <option value="restrict">Block deletion</option>
                  {!field.required && (
                    <option value="setNull">Clear the link</option>
                  )}
                  <option value="cascade">Delete referencing records</option>
                </select>
              </label>
            </>
          )}
          {field.type === "timestamp" && (
            <label>
              Default
              <select
                aria-label="Default"
                disabled={existing && Boolean(field.generated)}
                value={timestampDefault}
                onChange={(event) => {
                  const mode = event.target.value;
                  const generated =
                    mode === "onCreate" || mode === "onCreateAndUpdate"
                      ? mode
                      : undefined;
                  onChange({
                    ...row,
                    field: { ...field, generated },
                    defaultText:
                      mode === "fixed"
                        ? JSON.stringify("")
                        : mode === "null"
                          ? "null"
                          : "",
                    checks: generated ? checksDraft() : row.checks,
                  });
                }}
              >
                <option value="">None</option>
                <option value="fixed">Fixed timestamp</option>
                {(!field.required || timestampDefault === "null") && (
                  <option value="null">Null</option>
                )}
                {(!existing || field.generated) && (
                  <>
                    <option value="onCreate">On create</option>
                    <option value="onCreateAndUpdate">
                      On create and update
                    </option>
                  </>
                )}
              </select>
            </label>
          )}
          {field.type === "timestamp" && timestampDefault === "fixed" && (
            <label>
              Default timestamp (UTC)
              <input
                placeholder="2026-12-25T10:15:00.000Z"
                value={JSON.parse(row.defaultText) as string}
                onChange={(event) =>
                  onChange({
                    ...row,
                    defaultText: JSON.stringify(event.target.value),
                  })
                }
              />
            </label>
          )}
        </div>
        {!managed && (
          <label>
            Description{" "}
            <input
              value={field.description ?? ""}
              onChange={(event) =>
                setField({ description: event.target.value || undefined })
              }
            />
          </label>
        )}
        {field.type !== "relation" &&
          !field.generated &&
          (!managed || field.name === "password") && (
            <>
              {!managed && field.type !== "timestamp" && (
                <label>
                  Default (JSON)
                  <input
                    placeholder={'e.g. "draft"'}
                    value={row.defaultText}
                    onChange={(event) =>
                      onChange({ ...row, defaultText: event.target.value })
                    }
                  />
                </label>
              )}
              <SchemaChecks
                type={field.type}
                password={auth && field.name === "password"}
                readOnly={existing && !(auth && field.name === "password")}
                draft={row.checks}
                onChange={(checks) => onChange({ ...row, checks })}
              />
            </>
          )}
        {!managed && (
          <button type="button" className="danger-outline" onClick={onRemove}>
            {field.name ? `Remove ${field.name}` : "Remove field"}
          </button>
        )}
      </div>
    </details>
  );
}

export function SchemaIndex({
  row,
  issues,
  onChange,
  onRemove,
}: {
  row: IndexDraft;
  issues: SchemaIssue[];
  onChange: (row: IndexDraft) => void;
  onRemove: () => void;
}) {
  return (
    <details className="schema-row" open={!row.existing || issues.length > 0}>
      <summary>
        <code>{row.name || "Unnamed index"}</code>
        <span>{row.unique ? "Unique" : "Index"}</span>
      </summary>
      <div className="schema-row-body">
        <IssueList issues={issues} />
        <label>
          Index name{" "}
          <input
            readOnly={row.existing}
            value={row.name}
            onChange={(event) => onChange({ ...row, name: event.target.value })}
          />
        </label>
        <label>
          Index fields{" "}
          <input
            readOnly={row.existing}
            placeholder="field_one, field_two"
            value={row.fieldsText}
            onChange={(event) =>
              onChange({ ...row, fieldsText: event.target.value })
            }
          />
        </label>
        <p className="muted">
          Enter field names in index order, separated by commas.
        </p>
        <label className="inline-check">
          <input
            type="checkbox"
            disabled={row.existing}
            checked={row.unique}
            onChange={(event) =>
              onChange({ ...row, unique: event.target.checked })
            }
          />{" "}
          Unique
        </label>
        {!row.existing && (
          <button type="button" onClick={onRemove}>
            Remove index
          </button>
        )}
      </div>
    </details>
  );
}

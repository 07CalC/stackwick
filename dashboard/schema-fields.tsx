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
  const nameId = `schema-field-name-${key}`;
  const typeId = `schema-field-type-${key}`;
  return (
    <details className="schema-row" open={!existing || issues.length > 0}>
      <summary>
        <span className="schema-summary-title">
          <code>{field.name || "Unnamed field"}</code>
        </span>
        <span className="schema-summary-meta">
          <span className="badge">{field.type}</span>
          {field.required && <span className="badge positive">Required</span>}
          {field.hidden && <span className="badge">Hidden</span>}
        </span>
      </summary>
      <div className="schema-row-body">
        <IssueList issues={issues} />
        <div className="schema-grid">
          <div className="field">
            <label htmlFor={nameId}>Field name</label>
            <input
              id={nameId}
              value={field.name}
              readOnly={existing}
              placeholder="e.g. title"
              onChange={(event) => setField({ name: event.target.value })}
            />
          </div>
          <div className="field">
            <label htmlFor={typeId}>Field type</label>
            <select
              id={typeId}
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
          </div>
          {field.type === "relation" && (
            <>
              <div className="field">
                <label htmlFor={`schema-field-target-${key}`}>
                  Relation target
                </label>
                <input
                  id={`schema-field-target-${key}`}
                  list={`targets-${key}`}
                  value={field.target ?? ""}
                  readOnly={existing}
                  placeholder="Collection name"
                  onChange={(event) => setField({ target: event.target.value })}
                />
                <datalist id={`targets-${key}`}>
                  {targets.map((target) => (
                    <option key={target} value={target} />
                  ))}
                </datalist>
              </div>
              <div className="field">
                <label htmlFor={`schema-field-on-delete-${key}`}>
                  On delete
                </label>
                <select
                  id={`schema-field-on-delete-${key}`}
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
              </div>
            </>
          )}
          {field.type === "timestamp" && (
            <div className="field">
              <label htmlFor={`schema-field-timestamp-default-${key}`}>
                Default
              </label>
              <select
                id={`schema-field-timestamp-default-${key}`}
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
            </div>
          )}
          {field.type === "timestamp" && timestampDefault === "fixed" && (
            <div className="field">
              <label htmlFor={`schema-field-timestamp-value-${key}`}>
                Default timestamp (UTC)
              </label>
              <input
                id={`schema-field-timestamp-value-${key}`}
                placeholder="2026-12-25T10:15:00.000Z"
                value={JSON.parse(row.defaultText) as string}
                onChange={(event) =>
                  onChange({
                    ...row,
                    defaultText: JSON.stringify(event.target.value),
                  })
                }
              />
            </div>
          )}
        </div>
        <div className="schema-options">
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
        </div>
        {!managed && (
          <div className="field">
            <label htmlFor={`schema-field-description-${key}`}>
              Description
            </label>
            <input
              id={`schema-field-description-${key}`}
              placeholder="Help text shown with this field"
              value={field.description ?? ""}
              onChange={(event) =>
                setField({ description: event.target.value || undefined })
              }
            />
          </div>
        )}
        {field.type !== "relation" &&
          !field.generated &&
          (!managed || field.name === "password") && (
            <>
              {!managed && field.type !== "timestamp" && (
                <div className="field">
                  <label htmlFor={`schema-field-default-${key}`}>
                    Default (JSON)
                  </label>
                  <input
                    id={`schema-field-default-${key}`}
                    placeholder={'e.g. "draft"'}
                    value={row.defaultText}
                    onChange={(event) =>
                      onChange({ ...row, defaultText: event.target.value })
                    }
                  />
                </div>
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
          <div className="schema-row-actions">
            <button type="button" className="danger-outline" onClick={onRemove}>
              {field.name ? `Remove ${field.name}` : "Remove field"}
            </button>
          </div>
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
  const nameId = `schema-index-name-${row.key}`;
  const fieldsId = `schema-index-fields-${row.key}`;
  return (
    <details className="schema-row" open={!row.existing || issues.length > 0}>
      <summary>
        <span className="schema-summary-title">
          <code>{row.name || "Unnamed index"}</code>
        </span>
        <span className="schema-summary-meta">
          <span className="badge">{row.unique ? "Unique" : "Index"}</span>
        </span>
      </summary>
      <div className="schema-row-body">
        <IssueList issues={issues} />
        <div className="schema-grid">
          <div className="field">
            <label htmlFor={nameId}>Index name</label>
            <input
              id={nameId}
              readOnly={row.existing}
              value={row.name}
              placeholder="e.g. idx_notes_title"
              onChange={(event) =>
                onChange({ ...row, name: event.target.value })
              }
            />
          </div>
          <div className="field">
            <label htmlFor={fieldsId}>Index fields</label>
            <input
              id={fieldsId}
              readOnly={row.existing}
              placeholder="field_one, field_two"
              value={row.fieldsText}
              onChange={(event) =>
                onChange({ ...row, fieldsText: event.target.value })
              }
            />
          </div>
        </div>
        <p className="field-help">
          Enter field names in index order, separated by commas.
        </p>
        <div className="schema-options">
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
        </div>
        {!row.existing && (
          <div className="schema-row-actions">
            <button type="button" className="danger-outline" onClick={onRemove}>
              Remove index
            </button>
          </div>
        )}
      </div>
    </details>
  );
}

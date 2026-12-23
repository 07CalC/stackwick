import { type FormEvent, useState } from "react";
import {
  type Collection,
  type CollectionDefinition,
  type Field,
  type FieldType,
  type Index,
  messageFor,
} from "./api";
import { Notice } from "./components";

const fieldTypes: FieldType[] = ["text", "integer", "real", "boolean"];
type Draft<T> = T & { key: string; existing: boolean };

export function SchemaForm({
  collection,
  onSave,
  onCancel,
}: {
  collection?: Collection;
  onSave: (definition: CollectionDefinition) => Promise<void>;
  onCancel?: () => void;
}) {
  const [name, setName] = useState(collection?.name ?? "");
  const [kind, setKind] = useState<CollectionDefinition["kind"]>(
    collection?.kind ?? "base",
  );
  const [fields, setFields] = useState<Draft<Field>[]>(
    () =>
      collection?.fields.map((field) => ({
        ...field,
        key: field.name,
        existing: true,
      })) ?? [],
  );
  const [indexes, setIndexes] = useState<Draft<Index>[]>(
    () =>
      collection?.indexes.map((index) => ({
        ...index,
        key: index.name,
        existing: true,
      })) ?? [],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const readOnly =
    !!collection && (collection.isSystem || collection.kind === "auth");
  const indexedFields = [
    ...new Set([
      "id",
      "created_at",
      "updated_at",
      ...fields.map((field) => field.name.trim()).filter(Boolean),
    ]),
  ];

  function changeField(key: string, changes: Partial<Field>) {
    setFields((current) =>
      current.map((field) =>
        field.key === key ? { ...field, ...changes } : field,
      ),
    );
  }

  function changeIndex(key: string, changes: Partial<Index>) {
    setIndexes((current) =>
      current.map((index) =>
        index.key === key ? { ...index, ...changes } : index,
      ),
    );
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (readOnly) return;
    setBusy(true);
    setError("");
    try {
      await onSave({
        name: name.trim(),
        kind,
        fields: fields.map(({ key: _key, existing: _existing, ...field }) => ({
          ...field,
          name: field.name.trim(),
        })),
        indexes: indexes.map(
          ({ key: _key, existing: _existing, ...index }) => ({
            ...index,
            name: index.name.trim(),
          }),
        ),
      });
    } catch (failure) {
      setError(messageFor(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="schema-form" onSubmit={save}>
      <fieldset disabled={busy} className="form-stack">
        {!collection && (
          <div className="form-columns">
            <label>
              Collection name
              <input
                name="collection-name"
                placeholder="e.g. project_notes"
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
              />
            </label>
            <label>
              Type
              <select
                value={kind}
                onChange={(event) =>
                  setKind(event.target.value === "auth" ? "auth" : "base")
                }
              >
                <option value="base">Base</option>
                <option value="auth">Auth</option>
              </select>
            </label>
          </div>
        )}
        {readOnly && (
          <Notice>
            {collection?.isSystem
              ? "System schema is read-only."
              : "Auth schema is read-only in this view."}
          </Notice>
        )}

        <section className="schema-section" aria-label="Fields">
          <div className="section-heading">
            <h2>
              Fields <span className="count">{fields.length}</span>
            </h2>
            {!readOnly && (
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setFields((current) => [
                    ...current,
                    {
                      key: crypto.randomUUID(),
                      existing: false,
                      name: "",
                      type: "text",
                      required: false,
                      hidden: false,
                    },
                  ]);
                }}
              >
                + Add field
              </button>
            )}
          </div>
          {fields.length === 0 && (
            <p className="muted">No application fields.</p>
          )}
          {fields.map((field) => (
            <div className="field-row" key={field.key}>
              <label>
                Field name
                <input
                  value={field.name}
                  onChange={(event) =>
                    changeField(field.key, { name: event.target.value })
                  }
                  readOnly={field.existing || readOnly}
                  required
                />
              </label>
              <label>
                Type
                <select
                  value={field.type}
                  onChange={(event) =>
                    changeField(field.key, {
                      type: event.target.value as FieldType,
                    })
                  }
                  disabled={field.existing || readOnly}
                >
                  {fieldTypes.map((type) => (
                    <option key={type}>{type}</option>
                  ))}
                </select>
              </label>
              <label className="check-field">
                <input
                  type="checkbox"
                  checked={field.required}
                  disabled={!!collection || readOnly}
                  onChange={(event) =>
                    changeField(field.key, { required: event.target.checked })
                  }
                />{" "}
                Required
              </label>
              <label className="check-field">
                <input
                  type="checkbox"
                  checked={field.hidden}
                  disabled={readOnly}
                  onChange={(event) =>
                    changeField(field.key, { hidden: event.target.checked })
                  }
                />{" "}
                Hidden
              </label>
              {!field.existing && (
                <button
                  type="button"
                  className="quiet close-button"
                  aria-label="Remove field"
                  onClick={() =>
                    setFields((current) =>
                      current.filter((entry) => entry.key !== field.key),
                    )
                  }
                >
                  ×
                </button>
              )}
            </div>
          ))}
        </section>

        <section className="schema-section" aria-label="Indexes">
          <div className="section-heading">
            <h2>
              Indexes <span className="count">{indexes.length}</span>
            </h2>
            {!readOnly && (
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setIndexes((current) => [
                    ...current,
                    {
                      key: crypto.randomUUID(),
                      existing: false,
                      name: "",
                      fields: [],
                      unique: false,
                    },
                  ]);
                }}
              >
                + Add index
              </button>
            )}
          </div>
          {indexes.length === 0 && <p className="muted">No managed indexes.</p>}
          {indexes.map((index) => (
            <div className="index-row" key={index.key}>
              <label>
                Index name
                <input
                  value={index.name}
                  onChange={(event) =>
                    changeIndex(index.key, { name: event.target.value })
                  }
                  readOnly={index.existing || readOnly}
                  required
                />
              </label>
              <div className="index-fields">
                <span className="input-label">Fields in order</span>
                <div className="chips">
                  {index.fields.map((field) => (
                    <span className="chip" key={field}>
                      {field}
                      {!index.existing && (
                        <button
                          type="button"
                          className="quiet"
                          aria-label={`Remove ${field} from index`}
                          onClick={() =>
                            changeIndex(index.key, {
                              fields: index.fields.filter(
                                (entry) => entry !== field,
                              ),
                            })
                          }
                        >
                          ×
                        </button>
                      )}
                    </span>
                  ))}
                </div>
                {!index.existing && (
                  <select
                    aria-label="Add field to index"
                    value=""
                    onChange={(event) => {
                      if (event.target.value)
                        changeIndex(index.key, {
                          fields: [...index.fields, event.target.value],
                        });
                    }}
                  >
                    <option value="">Add a field…</option>
                    {indexedFields
                      .filter((field) => !index.fields.includes(field))
                      .map((field) => (
                        <option key={field}>{field}</option>
                      ))}
                  </select>
                )}
              </div>
              <label className="check-field">
                <input
                  type="checkbox"
                  checked={index.unique}
                  disabled={index.existing || readOnly}
                  onChange={(event) =>
                    changeIndex(index.key, { unique: event.target.checked })
                  }
                />{" "}
                Unique
              </label>
              {!index.existing && (
                <button
                  type="button"
                  className="quiet close-button"
                  aria-label="Remove index"
                  onClick={() =>
                    setIndexes((current) =>
                      current.filter((entry) => entry.key !== index.key),
                    )
                  }
                >
                  ×
                </button>
              )}
            </div>
          ))}
        </section>

        {error && <Notice error>{error}</Notice>}
        {!readOnly && (
          <div className="dialog-actions">
            {onCancel && (
              <button type="button" className="secondary" onClick={onCancel}>
                Cancel
              </button>
            )}
            <button type="submit">
              {busy ? "Saving…" : collection ? "Save" : "Create collection"}
            </button>
          </div>
        )}
      </fieldset>
    </form>
  );
}

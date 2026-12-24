import { type FormEvent, useRef, useState } from "react";
import {
  ApiError,
  type Collection,
  collectionPath,
  collectionsPath,
  describeError,
  type Field,
  type FieldType,
  type Index,
  type Operation,
  operations,
  type RequestApi,
} from "./api";

const fieldTypes: FieldType[] = ["text", "integer", "real", "boolean"];

export function CollectionSchema({
  api,
  collection,
  revision,
  onSaved,
  onRefresh,
}: {
  api: RequestApi;
  collection?: Collection;
  revision: string;
  onSaved: (name: string) => void;
  onRefresh?: () => void;
}) {
  const [name, setName] = useState(collection?.name ?? "");
  const [kind, setKind] = useState(collection?.kind ?? "base");
  const [fields, setFields] = useState<Field[]>(collection?.fields ?? []);
  const [indexes, setIndexes] = useState<Index[]>(collection?.indexes ?? []);
  const [field, setField] = useState<Field>({
    name: "",
    type: "text",
    required: false,
    hidden: false,
  });
  const [indexName, setIndexName] = useState("");
  const [indexFields, setIndexFields] = useState<string[]>([]);
  const [unique, setUnique] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [indexError, setIndexError] = useState("");
  const [pending, setPending] = useState(false);
  const readonly = collection?.isSystem === true;
  const existingFields = new Set(collection?.fields.map((entry) => entry.name));
  const existingIndexes = new Set(
    collection?.indexes.map((entry) => entry.name),
  );
  const dirty =
    collection !== undefined &&
    (JSON.stringify(fields) !== JSON.stringify(collection.fields) ||
      JSON.stringify(indexes) !== JSON.stringify(collection.indexes));

  function resetLocal() {
    setFields(collection?.fields ?? []);
    setIndexes(collection?.indexes ?? []);
    setField({ name: "", type: "text", required: false, hidden: false });
    setIndexName("");
    setIndexFields([]);
    setUnique(false);
    setSaveError("");
    setFieldError("");
    setIndexError("");
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || readonly) return;
    setPending(true);
    setSaveError("");
    const definition = {
      id: crypto.randomUUID(),
      parentRevision: revision,
      fields,
      indexes,
    };
    try {
      if (collection)
        await api(collectionPath(collection.name), {
          method: "PATCH",
          body: definition,
        });
      else
        await api(collectionsPath, {
          method: "POST",
          body: { ...definition, name, kind },
        });
      // The parent reloads the catalog and remounts this form with the new revision.
      onSaved(collection?.name ?? name);
    } catch (failure) {
      setSaveError(describeError(failure));
    } finally {
      setPending(false);
    }
  }

  function addField(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (fields.some((entry) => entry.name === field.name)) {
      setFieldError(`Field ${field.name} already exists.`);
      return;
    }
    setFields([...fields, field]);
    setField({ name: "", type: "text", required: false, hidden: false });
    setFieldError("");
  }

  function addIndex(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!indexFields.length) {
      setIndexError("Choose at least one field for the index.");
      return;
    }
    if (indexes.some((entry) => entry.name === indexName)) {
      setIndexError(`Index ${indexName} already exists.`);
      return;
    }
    setIndexes([...indexes, { name: indexName, fields: indexFields, unique }]);
    setIndexName("");
    setIndexFields([]);
    setUnique(false);
    setIndexError("");
  }

  return (
    <section className="editor">
      <form id="save-schema" onSubmit={save}>
        {collection ? (
          <h2>Schema</h2>
        ) : (
          <>
            <h1>New collection</h1>
            <div className="inline">
              <label>
                Name{" "}
                <input
                  required
                  autoCapitalize="off"
                  spellCheck={false}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              </label>
              <label>
                Kind{" "}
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
          </>
        )}
      </form>
      {readonly ? (
        <p className="muted">System collection definitions are read-only.</p>
      ) : (
        collection && (
          <p className="muted">
            Add nullable fields or indexes, or change field visibility. Existing
            definitions cannot be removed.
          </p>
        )
      )}
      <h3>Fields</h3>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Type</th>
              <th scope="col">Nullability</th>
              <th scope="col">Hidden</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {fields.map((entry) => (
              <tr key={entry.name}>
                <th scope="row">
                  <code>{entry.name}</code>
                </th>
                <td>{entry.type}</td>
                <td>{entry.required ? "Required" : "Nullable"}</td>
                <td>
                  <input
                    type="checkbox"
                    checked={entry.hidden}
                    disabled={readonly || pending}
                    aria-label={`Hide ${entry.name}`}
                    onChange={(event) =>
                      setFields(
                        fields.map((item) =>
                          item === entry
                            ? { ...item, hidden: event.target.checked }
                            : item,
                        ),
                      )
                    }
                  />
                </td>
                <td>
                  {!readonly && !existingFields.has(entry.name) && (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => {
                        setFields(fields.filter((item) => item !== entry));
                        setIndexes(
                          indexes.filter(
                            (item) => !item.fields.includes(entry.name),
                          ),
                        );
                        setIndexFields(
                          indexFields.filter((name) => name !== entry.name),
                        );
                      }}
                    >
                      Remove {entry.name}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!fields.length && (
        <p className="muted">
          No application fields. Records include <code>id</code>,{" "}
          <code>created_at</code>, and <code>updated_at</code>.
        </p>
      )}
      {!readonly && (
        <form onSubmit={addField}>
          <fieldset disabled={pending}>
            <legend>Add field</legend>
            <div className="inline">
              <label>
                Field name{" "}
                <input
                  required
                  autoCapitalize="off"
                  spellCheck={false}
                  value={field.name}
                  onChange={(event) => {
                    setField({ ...field, name: event.target.value });
                    setFieldError("");
                  }}
                />
              </label>
              <label>
                Type{" "}
                <select
                  value={field.type}
                  onChange={(event) =>
                    setField({
                      ...field,
                      type: event.target.value as FieldType,
                    })
                  }
                >
                  {fieldTypes.map((type) => (
                    <option key={type}>{type}</option>
                  ))}
                </select>
              </label>
              {!collection && (
                <label className="check">
                  <input
                    type="checkbox"
                    checked={field.required}
                    onChange={(event) =>
                      setField({ ...field, required: event.target.checked })
                    }
                  />{" "}
                  Required
                </label>
              )}
              <button type="submit">Add field</button>
            </div>
            {fieldError && (
              <p role="alert" className="error">
                {fieldError}
              </p>
            )}
          </fieldset>
        </form>
      )}
      <h3>Indexes</h3>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Fields</th>
              <th scope="col">Unique</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {indexes.map((entry: Index) => (
              <tr key={entry.name}>
                <th scope="row">
                  <code>{entry.name}</code>
                </th>
                <td>
                  <code>{entry.fields.join(", ")}</code>
                </td>
                <td>{entry.unique ? "Yes" : "No"}</td>
                <td>
                  {!readonly && !existingIndexes.has(entry.name) && (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() =>
                        setIndexes(indexes.filter((item) => item !== entry))
                      }
                    >
                      Remove {entry.name}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!indexes.length && <p className="muted">No managed indexes.</p>}
      {!readonly && (
        <form onSubmit={addIndex}>
          <fieldset disabled={pending}>
            <legend>Add index</legend>
            <div className="inline">
              <label>
                Index name{" "}
                <input
                  required
                  autoCapitalize="off"
                  spellCheck={false}
                  value={indexName}
                  onChange={(event) => {
                    setIndexName(event.target.value);
                    setIndexError("");
                  }}
                />
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={unique}
                  onChange={(event) => setUnique(event.target.checked)}
                />{" "}
                Unique
              </label>
            </div>
            <fieldset className="inline field-options">
              <legend>Index fields</legend>
              {[
                "id",
                "created_at",
                "updated_at",
                ...fields.map(({ name }) => name),
              ].map((name) => (
                <label key={name} className="check">
                  <input
                    type="checkbox"
                    checked={indexFields.includes(name)}
                    onChange={(event) => {
                      setIndexFields(
                        event.target.checked
                          ? [...indexFields, name]
                          : indexFields.filter((item) => item !== name),
                      );
                      setIndexError("");
                    }}
                  />
                  <code>{name}</code>
                </label>
              ))}
            </fieldset>
            <p className="muted">
              Index field order: {indexFields.join(", ") || "none selected"}
            </p>
            <button type="submit" disabled={!indexFields.length}>
              Add index
            </button>
            {indexError && (
              <p role="alert" className="error">
                {indexError}
              </p>
            )}
          </fieldset>
        </form>
      )}
      {saveError && (
        <p role="alert" className="error">
          {saveError}{" "}
          {onRefresh && (
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                setSaveError("");
                onRefresh();
              }}
            >
              Reload catalog
            </button>
          )}
        </p>
      )}
      {!readonly && (
        <div className="inline">
          <button
            type="submit"
            form="save-schema"
            className="primary"
            disabled={pending || (collection !== undefined && !dirty)}
          >
            {pending
              ? "Saving…"
              : collection
                ? "Save schema"
                : "Create collection"}
          </button>
          {collection && (
            <button
              type="button"
              disabled={pending || !dirty}
              onClick={() => {
                resetLocal();
                onRefresh?.();
              }}
            >
              Discard changes and reload
            </button>
          )}
        </div>
      )}
    </section>
  );
}

export function RuleEditor({
  api,
  collection,
  revision,
  onRefresh,
  onSaved,
}: {
  api: RequestApi;
  collection: Collection;
  revision: string;
  onRefresh?: () => void;
  onSaved: () => void;
}) {
  const [rules, setRules] = useState<Partial<Record<Operation, string | null>>>(
    { ...collection.rules },
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [invalid, setInvalid] = useState<Operation>();
  const changed = operations.filter(
    (op) => (rules[op] ?? null) !== (collection.rules?.[op] ?? null),
  );

  function updateRule(op: Operation, source: string | null) {
    setRules({ ...rules, [op]: source });
    if (invalid === op) {
      setInvalid(undefined);
      setError("");
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || collection.isSystem || !changed.length) return;
    setPending(true);
    setError("");
    setInvalid(undefined);
    try {
      await api(collectionPath(collection.name), {
        method: "PATCH",
        body: {
          id: crypto.randomUUID(),
          parentRevision: revision,
          fields: collection.fields,
          indexes: collection.indexes,
          rules: Object.fromEntries(
            changed.map((op) => [op, rules[op] ?? null]),
          ),
        },
      });
      // The parent reloads the catalog and remounts the editor at the new revision.
      onSaved();
    } catch (failure) {
      if (
        failure instanceof ApiError &&
        failure.code === "invalid_rule" &&
        changed.length === 1
      )
        setInvalid(changed[0]);
      setError(describeError(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="editor" onSubmit={save}>
      <h2>API rules</h2>
      <p className="muted">
        {collection.isSystem
          ? "System rules are read-only. System operations currently require a live superuser."
          : "Unset rules require a live superuser. Superusers bypass application rules."}
      </p>
      {operations.map((op) => {
        const source = rules[op];
        const isSet = source != null;
        return (
          <fieldset key={op} disabled={collection.isSystem || pending}>
            <legend>
              <code>{op}</code>{" "}
              <span className="tag">{isSet ? "set" : "unset"}</span>
            </legend>
            {collection.isSystem ? (
              <pre>{isSet ? source : "Unset"}</pre>
            ) : (
              <>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={isSet}
                    onChange={(event) =>
                      updateRule(op, event.target.checked ? "" : null)
                    }
                  />{" "}
                  Set {op} rule
                </label>
                {isSet ? (
                  <label>
                    {op} rule source
                    <textarea
                      className="code-input"
                      rows={3}
                      value={source}
                      spellCheck={false}
                      aria-invalid={invalid === op || undefined}
                      placeholder="@auth.is_admin = true"
                      onChange={(event) => updateRule(op, event.target.value)}
                    />
                  </label>
                ) : (
                  <p className="muted">
                    Unset: only a live superuser can run {op}.
                  </p>
                )}
                {invalid === op && (
                  <p className="error" role="alert">
                    {error}
                  </p>
                )}
              </>
            )}
          </fieldset>
        );
      })}
      {error && invalid === undefined && (
        <p className="error" role="alert">
          {error}{" "}
          {onRefresh && (
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                setError("");
                onRefresh();
              }}
            >
              Reload catalog
            </button>
          )}
        </p>
      )}
      {!collection.isSystem && (
        <button
          type="submit"
          className="primary"
          disabled={pending || !changed.length}
        >
          {pending ? "Saving…" : "Save rules"}
        </button>
      )}
    </form>
  );
}

export function Snapshots({
  api,
  revision,
  onRefresh,
  onApplied,
}: {
  api: RequestApi;
  revision: string;
  onRefresh?: () => void;
  onApplied: () => void;
}) {
  const [file, setFile] = useState<File>();
  const [prepared, setPrepared] = useState<{
    name: string;
    snapshot: unknown;
  }>();
  const [pending, setPending] = useState<"export" | "prepare" | "import">();
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const path = `${collectionsPath}?format=snapshot`;

  async function exportSnapshot() {
    if (pending) return;
    setPending("export");
    setError("");
    setMessage("");
    try {
      const snapshot = await api<unknown>(path);
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(snapshot, null, 2)], {
          type: "application/json",
        }),
      );
      const download = document.createElement("a");
      download.href = url;
      download.download = "stackwick-schema.json";
      document.body.append(download);
      download.click();
      download.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage("Schema snapshot exported as stackwick-schema.json.");
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setPending(undefined);
    }
  }

  async function prepareImport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || pending) return;
    setPending("prepare");
    setError("");
    setMessage("");
    try {
      if (file.size > 1024 * 1024)
        throw new Error("Snapshot file exceeds the 1 MiB request limit.");
      let snapshot: unknown;
      try {
        snapshot = JSON.parse(await file.text());
      } catch {
        throw new Error("Snapshot file is not valid JSON.");
      }
      setPrepared({ name: file.name, snapshot });
    } catch (failure) {
      setPrepared(undefined);
      setError(describeError(failure));
    } finally {
      setPending(undefined);
    }
  }

  async function confirmImport() {
    if (!prepared || pending) return;
    setPending("import");
    setError("");
    setMessage("");
    try {
      const result = await api<{ applied: boolean }>(path, {
        method: "POST",
        body: {
          id: crypto.randomUUID(),
          parentRevision: revision,
          snapshot: prepared.snapshot,
        },
      });
      setMessage(
        result.applied
          ? "Schema snapshot applied."
          : "No schema changes needed.",
      );
      setPrepared(undefined);
      setFile(undefined);
      if (fileInput.current) fileInput.current.value = "";
      if (result.applied) onApplied();
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setPending(undefined);
    }
  }

  return (
    <section className="editor">
      <h1>Schema snapshots</h1>
      <p className="muted">
        Snapshots contain application collection definitions, fields, and
        indexes. They do not include records, accounts, or API rules.
      </p>
      <button
        type="button"
        disabled={pending !== undefined}
        onClick={exportSnapshot}
      >
        {pending === "export" ? "Exporting…" : "Export snapshot"}
      </button>
      <form onSubmit={prepareImport}>
        <label>
          Snapshot file{" "}
          <input
            ref={fileInput}
            className="snapshots-file"
            type="file"
            accept="application/json,.json"
            disabled={pending !== undefined || prepared !== undefined}
            onChange={(event) => {
              setFile(event.currentTarget.files?.[0]);
              setPrepared(undefined);
              setError("");
              setMessage("");
            }}
          />
        </label>
        <button
          type="submit"
          className="primary"
          disabled={!file || pending !== undefined || prepared !== undefined}
        >
          {pending === "prepare" ? "Reading…" : "Apply snapshot"}
        </button>
      </form>
      {prepared && (
        <fieldset className="confirm">
          <legend>Confirm snapshot import</legend>
          <p>
            Apply schema snapshot from <strong>{prepared.name}</strong> to this
            instance?
          </p>
          <p className="muted">
            Missing collections, fields, and indexes are added. Existing records
            and destination-only definitions are preserved.
          </p>
          <div className="inline">
            <button
              type="button"
              className="primary"
              disabled={pending !== undefined}
              onClick={confirmImport}
            >
              {pending === "import" ? "Applying…" : "Confirm import"}
            </button>
            <button
              type="button"
              disabled={pending !== undefined}
              onClick={() => {
                setPrepared(undefined);
                setError("");
              }}
            >
              Cancel
            </button>
          </div>
        </fieldset>
      )}
      {message && <p role="status">{message}</p>}
      {error && (
        <p role="alert" className="error">
          {error}{" "}
          {onRefresh && (
            <button
              type="button"
              disabled={pending !== undefined}
              onClick={() => {
                setError("");
                onRefresh();
              }}
            >
              Reload catalog
            </button>
          )}
        </p>
      )}
    </section>
  );
}

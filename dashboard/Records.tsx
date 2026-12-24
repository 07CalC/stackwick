import {
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  type Collection,
  describeError,
  type Field,
  type RecordPage,
  type RequestApi,
  type Row,
  recordPath,
  type Scalar,
} from "./api";
import { useRequest } from "./use-request";

const serverManaged = new Set(["id", "created_at", "updated_at"]);
const authManaged = new Set(["email", "password", "password_verifier"]);

interface FieldDraft {
  included: boolean;
  isNull: boolean;
  value: string | boolean;
}

function editableFields(collection: Collection) {
  return collection.fields.filter(
    (field) =>
      !serverManaged.has(field.name) &&
      !(collection.kind === "auth" && authManaged.has(field.name)),
  );
}

function initialDraft(field: Field, record?: Row): FieldDraft {
  if (!record) {
    const value = field.type === "boolean" ? false : "";
    return { included: true, isNull: !field.required, value };
  }
  if (!Object.hasOwn(record, field.name) || record[field.name] === undefined) {
    return {
      included: false,
      isNull: false,
      value: field.type === "boolean" ? false : "",
    };
  }
  const value = record[field.name];
  if (value === null) {
    return {
      included: true,
      isNull: true,
      value: field.type === "boolean" ? false : "",
    };
  }
  return {
    included: true,
    isNull: false,
    value: field.type === "boolean" ? value === true : String(value),
  };
}

function draftEquals(left: FieldDraft, right: FieldDraft) {
  if (left.included !== right.included) return false;
  if (!left.included) return true;
  if (left.isNull !== right.isNull) return false;
  return left.isNull || left.value === right.value;
}

function parseDraftValue(field: Field, draft: FieldDraft) {
  if (field.type === "text") return { value: String(draft.value) };
  if (field.type === "boolean") return { value: draft.value === true };
  const raw = String(draft.value).trim();
  if (raw === "") return { error: `Enter a value or null for ${field.name}.` };
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    return { error: `Enter a number for ${field.name}.` };
  }
  if (field.type === "integer" && !Number.isSafeInteger(value)) {
    return { error: `Enter a safe whole number for ${field.name}.` };
  }
  return { value };
}

async function copyText(text: string) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Fall back for browsers that expose the API without granting it here.
    }
  }
  const active = document.activeElement as HTMLElement | null;
  const area = document.createElement("textarea");
  area.value = text;
  area.readOnly = true;
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.append(area);
  let copied = false;
  try {
    area.select();
    copied = document.execCommand("copy");
  } finally {
    area.remove();
    active?.focus();
  }
  if (!copied) throw new Error("Clipboard unavailable.");
}

function formatValue(value: Scalar | undefined) {
  if (value === undefined) return "—";
  if (value === null) return "null";
  if (value === "") return '""';
  return String(value);
}

export function Records({
  api,
  collection,
}: {
  api: RequestApi;
  collection: Collection;
}) {
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string>();
  const [creating, setCreating] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const listing = useRequest<RecordPage>(
    api,
    `${recordPath(collection.name)}?page=${page}&perPage=25`,
  );
  const columns = [
    "id",
    ...collection.fields
      .filter(({ hidden }) => !hidden)
      .map(({ name }) => name),
    "updated_at",
  ];
  const open = creating || selected !== undefined;

  function close() {
    setCreating(false);
    setSelected(undefined);
    if (opener.current?.isConnected) opener.current.focus();
    else heading.current?.focus();
  }

  function reloadList() {
    listing.reload();
  }

  function deleted() {
    close();
    if (listing.data?.items.length === 1 && page > 1) setPage(page - 1);
    else listing.reload();
    heading.current?.focus();
  }

  function handleRowKey(event: ReactKeyboardEvent<HTMLButtonElement>) {
    const current = event.currentTarget;
    const table = current.closest("table");
    if (!table) return;
    let next: HTMLButtonElement | null | undefined;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const index = Number(current.dataset.rowIndex);
      next = table.querySelector<HTMLButtonElement>(
        `button[data-row-index="${event.key === "ArrowDown" ? index + 1 : index - 1}"]`,
      );
    } else if (event.key === "Home" || event.key === "End") {
      const buttons =
        table.querySelectorAll<HTMLButtonElement>("tbody .record-link");
      next = event.key === "Home" ? buttons[0] : buttons[buttons.length - 1];
    }
    if (next && next !== current) {
      event.preventDefault();
      next.focus();
    }
  }

  return (
    <div className={`record-layout${open ? " has-detail" : ""}`}>
      <section className="records" aria-label="Records">
        <div className="toolbar">
          <h2 ref={heading} tabIndex={-1}>
            Records
          </h2>
          <span className="muted">
            {listing.data !== undefined
              ? `${listing.data.totalItems} total`
              : ""}
          </span>
          <button
            type="button"
            onClick={listing.reload}
            disabled={listing.loading}
          >
            Refresh
          </button>
          <button
            type="button"
            className="primary"
            onClick={(event) => {
              opener.current = event.currentTarget;
              setSelected(undefined);
              setCreating(true);
            }}
          >
            New record
          </button>
        </div>
        {listing.error && (
          <p role="alert" className="notice error">
            {listing.error}{" "}
            <button type="button" onClick={listing.reload}>
              Retry
            </button>
          </p>
        )}
        {!listing.data ? (
          !listing.error && (
            <p role="status" className="notice">
              Loading records…
            </p>
          )
        ) : listing.data.items.length === 0 ? (
          <p className="notice">
            {listing.data.totalItems === 0
              ? "No records in this collection."
              : "No records on this page."}
          </p>
        ) : (
          <div className="table-scroll">
            <table aria-label={`${collection.name} records`}>
              <thead>
                <tr>
                  {columns.map((name) => (
                    <th key={name} scope="col">
                      <code>{name}</code>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {listing.data.items.map((row, index) => (
                  <tr
                    key={row.id}
                    className={selected === row.id ? "selected" : undefined}
                  >
                    <th scope="row">
                      <button
                        type="button"
                        className="record-link"
                        data-row-index={index}
                        aria-label={`Inspect record ${row.id}`}
                        onKeyDown={handleRowKey}
                        onClick={(event) => {
                          opener.current = event.currentTarget;
                          setCreating(false);
                          setSelected(row.id);
                        }}
                      >
                        <code>{row.id}</code>
                      </button>
                    </th>
                    {columns.slice(1).map((name) => {
                      const value = formatValue(row[name]);
                      return (
                        <td
                          key={name}
                          title={value}
                          className={row[name] == null ? "muted" : undefined}
                        >
                          {value}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <nav aria-label="Record pages" className="pagination">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => {
              setCreating(false);
              setSelected(undefined);
              setPage(page - 1);
            }}
          >
            Previous
          </button>
          <span aria-live="polite">
            Page {page}
            {listing.data && listing.data.totalPages > 0
              ? ` of ${listing.data.totalPages}`
              : ""}
          </span>
          <button
            type="button"
            disabled={!listing.data || page >= listing.data.totalPages}
            onClick={() => {
              setCreating(false);
              setSelected(undefined);
              setPage(page + 1);
            }}
          >
            Next
          </button>
        </nav>
      </section>
      {selected && (
        <RecordInspector
          key={selected}
          api={api}
          collection={collection}
          id={selected}
          onClose={close}
          onDeleted={deleted}
          onSaved={reloadList}
        />
      )}
      {creating && (
        <Inspector title="New record" onClose={close}>
          <RecordEditor
            api={api}
            collection={collection}
            onSaved={() => {
              close();
              listing.reload();
            }}
            onCancel={close}
          />
        </Inspector>
      )}
    </div>
  );
}

function Inspector({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  return (
    <aside className="inspector" aria-label={title}>
      <div className="toolbar">
        <h2 ref={heading} tabIndex={-1}>
          {title}
        </h2>
        <button type="button" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="pane-body">{children}</div>
    </aside>
  );
}

function RecordInspector({
  api,
  collection,
  id,
  onClose,
  onDeleted,
  onSaved,
}: {
  api: RequestApi;
  collection: Collection;
  id: string;
  onClose: () => void;
  onDeleted: () => void;
  onSaved: () => void;
}) {
  const path = recordPath(collection.name, id);
  const record = useRequest<Row>(api, path);
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  const [confirm, setConfirm] = useState(false);

  async function remove() {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      await api(path, { method: "DELETE" });
      onDeleted();
    } catch (failure) {
      setError(describeError(failure));
      setPending(false);
    }
  }

  return (
    <Inspector title="Record details" onClose={onClose}>
      <div className="inline id-row">
        <input
          className="id-value break"
          readOnly
          spellCheck={false}
          value={id}
          aria-label="Record ID"
          title="Focus to select the record ID"
          onFocus={(event) => event.currentTarget.select()}
        />
        <button
          type="button"
          onClick={async () => {
            try {
              await copyText(id);
              setCopyStatus("ID copied.");
            } catch {
              setCopyStatus(
                "Clipboard unavailable. Focus the ID and copy the selection.",
              );
            }
          }}
        >
          Copy ID
        </button>
      </div>
      {copyStatus && (
        <p className="muted" role="status">
          {copyStatus}
        </p>
      )}
      {record.error ? (
        <p role="alert" className="error">
          {record.error}{" "}
          <button type="button" onClick={record.reload}>
            Retry
          </button>
        </p>
      ) : !record.data ? (
        <p role="status">Loading record…</p>
      ) : (
        <>
          <dl>
            {Object.entries(record.data).map(([field, value]) => (
              <div key={field}>
                <dt>
                  <code>{field}</code>
                </dt>
                <dd>
                  <code>
                    {typeof value === "string"
                      ? JSON.stringify(value)
                      : formatValue(value)}
                  </code>
                </dd>
              </div>
            ))}
          </dl>
          {editing ? (
            <RecordEditor
              api={api}
              collection={collection}
              id={id}
              record={record.data}
              onSaved={() => {
                setEditing(false);
                record.reload();
                onSaved();
              }}
              onCancel={() => setEditing(false)}
            />
          ) : (
            <div className="inline">
              <button
                type="button"
                onClick={() => {
                  setConfirm(false);
                  setEditing(true);
                }}
              >
                Edit record
              </button>
              <button
                type="button"
                className="danger"
                onClick={() => setConfirm(true)}
              >
                Delete record
              </button>
            </div>
          )}
          {confirm && (
            <div className="confirm">
              <p>
                Delete record <code className="break">{id}</code> from{" "}
                <code>{collection.name}</code>?
              </p>
              <div className="inline">
                <button
                  type="button"
                  className="danger"
                  disabled={pending}
                  onClick={remove}
                >
                  {pending ? "Deleting…" : "Confirm delete"}
                </button>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => {
                    setConfirm(false);
                    setError("");
                  }}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
        </>
      )}
    </Inspector>
  );
}

function RecordEditor({
  api,
  collection,
  id,
  record,
  onSaved,
  onCancel,
}: {
  api: RequestApi;
  collection: Collection;
  id?: string;
  record?: Row;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const fields = useMemo(() => editableFields(collection), [collection]);
  const [initialDrafts] = useState<Record<string, FieldDraft>>(() =>
    Object.fromEntries(
      fields.map((field) => [field.name, initialDraft(field, record)]),
    ),
  );
  const [drafts, setDrafts] = useState(initialDrafts);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const entries = fields.map((field) => ({
    field,
    draft: drafts[field.name],
    initial: initialDrafts[field.name],
  }));
  const changed = entries.filter(
    ({ draft, initial }) => !draftEquals(draft, initial),
  );
  const hasChanges =
    record !== undefined &&
    (changed.length > 0 || email !== "" || password !== "");

  function updateDraft(name: string, next: FieldDraft) {
    setDrafts((current) => ({ ...current, [name]: next }));
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const body: Record<string, unknown> = {};
      for (const { field, draft } of record ? changed : entries) {
        if (!draft.included) continue;
        if (draft.isNull) {
          body[field.name] = null;
          continue;
        }
        const parsed = parseDraftValue(field, draft);
        if ("error" in parsed) throw new Error(parsed.error);
        body[field.name] = parsed.value;
      }
      if (collection.kind === "auth") {
        if (!record) {
          if (email === "" || password === "")
            throw new Error("Enter an email and password for the account.");
          body.email = email;
          body.password = password;
        } else {
          if (email !== "") body.email = email;
          if (password !== "") body.password = password;
        }
      }
      if (record && Object.keys(body).length === 0) {
        throw new Error("No changes to save.");
      }
      await api(recordPath(collection.name, record?.id ?? id), {
        method: record ? "PATCH" : "POST",
        body,
      });
      onSaved();
    } catch (failure) {
      setError(describeError(failure));
      setPending(false);
    }
  }

  return (
    <form onSubmit={save}>
      {collection.kind === "auth" && (
        <fieldset className="account-fields">
          <legend>Account credentials</legend>
          <label>
            {record ? "New email (optional)" : "Email"}
            <input
              type="text"
              inputMode="email"
              autoComplete="off"
              value={email}
              disabled={pending}
              required={!record}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          <label>
            {record ? "New password (optional)" : "Password"}
            <input
              type="password"
              autoComplete="new-password"
              value={password}
              disabled={pending}
              required={!record}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          <p className="muted field-help">
            {record
              ? "Leave blank to keep the current credentials."
              : "The account is identified by email and password."}
          </p>
        </fieldset>
      )}
      {entries.length > 0 ? (
        <div className="field-grid">
          {entries.map(({ field }) => {
            const draft = drafts[field.name];
            const inputId = `record-${field.name}`;
            const hiddenUnchanged =
              record !== undefined && field.hidden && !draft.included;
            const disabled = pending || draft.isNull || !draft.included;
            return (
              <div className="record-field" key={field.name}>
                <div className="field-heading">
                  <label htmlFor={inputId}>
                    <code>{field.name}</code>
                  </label>
                  <span className="tag">{field.type}</span>
                  {field.required && <span className="tag">required</span>}
                  {field.hidden && <span className="tag">hidden</span>}
                </div>
                {record && field.hidden && (
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={draft.included}
                      disabled={pending}
                      onChange={(event) =>
                        updateDraft(field.name, {
                          ...draft,
                          included: event.target.checked,
                        })
                      }
                    />{" "}
                    Update hidden field
                  </label>
                )}
                {!hiddenUnchanged && (
                  <div className="field-controls">
                    {field.type === "boolean" ? (
                      <>
                        <input
                          id={inputId}
                          type="checkbox"
                          checked={draft.value === true}
                          disabled={disabled}
                          onChange={(event) =>
                            updateDraft(field.name, {
                              ...draft,
                              value: event.target.checked,
                            })
                          }
                        />
                        <span className="muted" aria-hidden="true">
                          {draft.value === true ? "true" : "false"}
                        </span>
                      </>
                    ) : (
                      <input
                        id={inputId}
                        type={field.type === "text" ? "text" : "number"}
                        step={
                          field.type === "integer"
                            ? "1"
                            : field.type === "real"
                              ? "any"
                              : undefined
                        }
                        inputMode={
                          field.type === "integer"
                            ? "numeric"
                            : field.type === "real"
                              ? "decimal"
                              : "text"
                        }
                        value={String(draft.value)}
                        disabled={disabled}
                        required={field.required && draft.included}
                        autoComplete="off"
                        onChange={(event) =>
                          updateDraft(field.name, {
                            ...draft,
                            value: event.target.value,
                          })
                        }
                      />
                    )}
                    {!field.required && (
                      <label className="check">
                        <input
                          type="checkbox"
                          checked={draft.isNull}
                          disabled={pending || !draft.included}
                          aria-label={`Set ${field.name} to null`}
                          onChange={(event) =>
                            updateDraft(field.name, {
                              ...draft,
                              isNull: event.target.checked,
                            })
                          }
                        />{" "}
                        null
                      </label>
                    )}
                  </div>
                )}
                {field.hidden && (
                  <p className="muted field-help">
                    {record
                      ? draft.included
                        ? "Set a value to replace the stored hidden value."
                        : "Hidden values are not returned. Leave off to keep the stored value."
                      : "This field is hidden from record responses."}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        collection.kind !== "auth" && (
          <p className="muted">
            This collection has no application fields. The record stores its
            server-managed fields.
          </p>
        )
      )}
      <p className="muted field-help">
        Built-in fields <code>id</code>, <code>created_at</code>, and{" "}
        <code>updated_at</code> are server-managed.
      </p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="inline">
        <button
          type="submit"
          className="primary"
          disabled={pending || (record !== undefined && !hasChanges)}
        >
          {pending ? "Saving…" : record ? "Save changes" : "Create record"}
        </button>
        <button type="button" disabled={pending} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

import { type FormEvent, useEffect, useId, useState } from "react";
import {
  type Collection,
  collectionPath,
  type Field,
  messageFor,
  type RecordData,
  type RecordPage,
  type RecordValue,
  type Request,
} from "./api";
import { Modal, Notice } from "./components";

export function Records({
  collection,
  request,
}: {
  collection: Collection;
  request: Request;
}) {
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [data, setData] = useState<RecordPage | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const path = `${collectionPath(collection.name)}/records`;
  const columns = [
    "id",
    ...collection.fields
      .filter((field) => !field.hidden)
      .map((field) => field.name),
    "created_at",
    "updated_at",
  ];

  // biome-ignore lint/correctness/useExhaustiveDependencies: Refresh explicitly reloads the current page.
  useEffect(() => {
    const controller = new AbortController();
    request<RecordPage>(`${path}?page=${page}`, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setData(result);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(messageFor(failure));
      });
    return () => controller.abort();
  }, [path, request, page, refresh]);

  function load(targetPage: number) {
    setData(null);
    setError("");
    setPage(targetPage);
    setRefresh((value) => value + 1);
  }

  return (
    <section className="records-panel" aria-label="Collection records">
      <div className="panel-toolbar">
        <div className="panel-summary">
          <h2>Records</h2>
          {data && (
            <span className="count">{data.totalItems.toLocaleString()}</span>
          )}
        </div>
        <div className="actions">
          <button
            type="button"
            className="secondary"
            onClick={() => load(page)}
          >
            Refresh
          </button>
          <button type="button" onClick={() => setCreating(true)}>
            + New record
          </button>
        </div>
      </div>
      {error ? (
        <Notice error>{error}</Notice>
      ) : !data ? (
        <Notice>Loading records…</Notice>
      ) : (
        <>
          <div className="table-scroll">
            <table aria-label={`${collection.name} records`}>
              <thead>
                <tr>
                  {columns.map((column) => (
                    <th scope="col" key={column}>
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.items.map((record) => (
                  <tr key={record.id}>
                    {columns.map((column) => (
                      <td key={column}>
                        {column === "id" ? (
                          <button
                            type="button"
                            className="record-link"
                            onClick={() => setSelected(record.id)}
                            aria-label={`View record ${record.id}`}
                          >
                            {record.id}
                          </button>
                        ) : (
                          <Cell value={record[column]} />
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
                {data.items.length === 0 && (
                  <tr>
                    <td colSpan={columns.length} className="empty">
                      {data.totalItems
                        ? "No records on this page."
                        : "This collection has no records."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <footer className="pagination">
            <span>
              {data.totalItems
                ? `Page ${data.page} of ${data.totalPages}`
                : "0 records"}
            </span>
            <div className="actions">
              <button
                type="button"
                className="secondary"
                disabled={page <= 1}
                onClick={() => load(page - 1)}
              >
                Previous
              </button>
              <button
                type="button"
                className="secondary"
                disabled={page >= data.totalPages}
                onClick={() => load(page + 1)}
              >
                Next
              </button>
            </div>
          </footer>
        </>
      )}
      {selected && (
        <RecordDetail
          key={selected}
          path={`${path}/${encodeURIComponent(selected)}`}
          request={request}
          onClose={() => setSelected(null)}
        />
      )}
      {creating && (
        <CreateRecord
          collection={collection}
          path={path}
          request={request}
          onClose={() => setCreating(false)}
          onCreated={() => {
            setCreating(false);
            load(1);
          }}
        />
      )}
    </section>
  );
}

function Cell({ value }: { value: RecordValue | undefined }) {
  if (value === null || value === undefined)
    return <span className="muted mono">null</span>;
  if (typeof value === "boolean")
    return <span className="boolean-value">{String(value)}</span>;
  return <span>{String(value)}</span>;
}

function RecordDetail({
  path,
  request,
  onClose,
}: {
  path: string;
  request: Request;
  onClose: () => void;
}) {
  const [record, setRecord] = useState<RecordData | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    request<RecordData>(path, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setRecord(result);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(messageFor(failure));
      });
    return () => controller.abort();
  }, [path, request]);
  return (
    <Modal title="Record details" onClose={onClose}>
      {error && <Notice error>{error}</Notice>}
      {!error && !record && <Notice>Loading record…</Notice>}
      {record && (
        <dl className="record-details">
          {Object.entries(record).map(([key, value]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>
                <Cell value={value} />
              </dd>
            </div>
          ))}
        </dl>
      )}
    </Modal>
  );
}

function FieldInput({ field }: { field: Field }) {
  const id = useId();
  return (
    <label htmlFor={id}>
      <span>
        {field.name}
        {field.required && <span className="required"> *</span>}
        {field.hidden && <span className="label-hint">Hidden</span>}
      </span>
      {field.type === "boolean" ? (
        <select
          id={id}
          name={field.name}
          required={field.required}
          defaultValue=""
        >
          <option value="">{field.required ? "Choose a value" : "None"}</option>
          <option value="true">True</option>
          <option value="false">False</option>
        </select>
      ) : (
        <input
          id={id}
          name={field.name}
          type={field.type === "text" ? "text" : "number"}
          required={field.required}
          step={field.type === "integer" ? 1 : "any"}
        />
      )}
    </label>
  );
}

function CreateRecord({
  collection,
  path,
  request,
  onClose,
  onCreated,
}: {
  collection: Collection;
  path: string;
  request: Request;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const auth = collection.kind === "auth";
  const fields = collection.fields.filter(
    (field) => !auth || field.name !== "email",
  );

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const values: [string, RecordValue][] = [];
    for (const field of fields) {
      const value = String(form.get(field.name) ?? "");
      if (value === "") continue;
      const parsed =
        field.type === "text"
          ? value
          : field.type === "boolean"
            ? value === "true"
            : Number(value);
      values.push([field.name, parsed]);
    }
    if (auth)
      values.push(
        ["email", String(form.get("email"))],
        ["password", String(form.get("password"))],
      );
    setBusy(true);
    setError("");
    try {
      await request<RecordData>(path, {
        method: "POST",
        body: Object.fromEntries(values),
      });
      onCreated();
    } catch (failure) {
      setError(messageFor(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="New record" onClose={onClose}>
      <form className="form-stack" onSubmit={submit}>
        <fieldset className="form-stack" disabled={busy}>
          {auth && (
            <>
              <label>
                Email
                <input name="email" type="email" autoComplete="off" required />
              </label>
              <label>
                Password
                <input
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  required
                />
              </label>
            </>
          )}
          {fields.map((field) => (
            <FieldInput field={field} key={field.name} />
          ))}
          {!auth && fields.length === 0 && (
            <p className="muted">This collection uses only built-in fields.</p>
          )}
          {error && <Notice error>{error}</Notice>}
          <div className="dialog-actions">
            <button type="button" className="secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit">
              {busy ? "Creating…" : "Create record"}
            </button>
          </div>
        </fieldset>
      </form>
    </Modal>
  );
}

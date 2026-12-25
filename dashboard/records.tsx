import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import {
  type Collection,
  type CollectionRecord,
  collectionsPath,
  type RecordPage,
  type RecordValue,
  request,
} from "./api";
import { RecordForm } from "./record-form";

export function Records({
  collection,
  token,
}: {
  collection: Collection;
  token: string;
}) {
  const [page, setPage] = useState(1);
  const [record, setRecord] = useState<CollectionRecord | null>(null);
  const [creating, setCreating] = useState(false);
  const client = useQueryClient();
  const path = `${collectionsPath}/${encodeURIComponent(collection.name)}/records`;
  const recordPages = ["records", collection.name];
  const result = useQuery({
    queryKey: [...recordPages, page],
    queryFn: ({ signal }) =>
      request<RecordPage>(`${path}?page=${page}`, { signal, token }),
    placeholderData: keepPreviousData,
  });
  const visible = collection.fields.filter(({ hidden }) => !hidden);
  const data = result.data;

  return (
    <>
      <div className="collection-toolbar">
        <h1>
          <span>Collections / </span>
          {collection.name}
        </h1>
        <div className="toolbar-actions">
          <button
            type="button"
            onClick={() => result.refetch()}
            disabled={result.isFetching}
          >
            Refresh
          </button>
          <button
            type="button"
            className="primary"
            onClick={() => setCreating(true)}
          >
            New record
          </button>
        </div>
      </div>
      {result.isPending && (
        <p role="status" className="notice">
          Loading records…
        </p>
      )}
      {result.isError && (
        <p role="alert" className="notice">
          {result.error.message}
        </p>
      )}
      <div className="table-scroll">
        {data?.items.length ? (
          <table
            aria-label={`${collection.name} records`}
            aria-busy={result.isPlaceholderData}
          >
            <thead>
              <tr>
                {visible.map(({ name, type }) => (
                  <th key={name} scope="col" title={type}>
                    {name}
                  </th>
                ))}
                <th scope="col">Inspect</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((item) => (
                <tr key={item.id}>
                  {visible.map(({ name }) => (
                    <td key={name}>
                      {name === "id" ? (
                        <CopyId id={item.id} />
                      ) : (
                        <Value
                          value={
                            Object.hasOwn(item, name) ? item[name] : undefined
                          }
                        />
                      )}
                    </td>
                  ))}
                  <td>
                    <button
                      type="button"
                      className="inspect"
                      aria-label={`Inspect record ${item.id}`}
                      disabled={result.isPlaceholderData}
                      onClick={() => setRecord(item)}
                    >
                      →
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          data && (
            <p className="notice">
              {data.totalItems
                ? "No records on this page."
                : "No records in this collection yet."}
            </p>
          )
        )}
      </div>
      {data && (
        <footer className="pagination">
          <span>Total: {data.totalItems}</span>
          <nav aria-label="Record pages">
            <button
              type="button"
              aria-label="Previous page"
              disabled={page <= 1 || result.isPlaceholderData}
              onClick={() => setPage(page - 1)}
            >
              ‹
            </button>
            <span aria-live="polite">
              {data.totalPages
                ? `Page ${data.page} of ${data.totalPages}`
                : "No pages"}
            </span>
            <button
              type="button"
              aria-label="Next page"
              disabled={page >= data.totalPages || result.isPlaceholderData}
              onClick={() => setPage(page + 1)}
            >
              ›
            </button>
          </nav>
        </footer>
      )}
      {(record || creating) && (
        <RecordDrawer
          collection={collection}
          record={record}
          token={token}
          path={path}
          onClose={() => {
            setRecord(null);
            setCreating(false);
          }}
          onSaved={(saved) => {
            setCreating(false);
            setRecord(saved);
            client.setQueriesData<RecordPage>(
              { queryKey: recordPages },
              (previous) =>
                previous && {
                  ...previous,
                  items: previous.items.map((item) =>
                    item.id === saved.id ? saved : item,
                  ),
                },
            );
            void client.invalidateQueries({ queryKey: recordPages });
          }}
        />
      )}
    </>
  );
}

function RecordDrawer({
  collection,
  record,
  path,
  token,
  onClose,
  onSaved,
}: {
  collection: Collection;
  record: CollectionRecord | null;
  path: string;
  token: string;
  onClose: () => void;
  onSaved: (record: CollectionRecord) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState(false);
  const heading = record
    ? editing
      ? "Edit record"
      : "Inspect record"
    : "New record";
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="drawer"
      aria-labelledby="record-heading"
      onClose={onClose}
      onCancel={(event) => {
        if (pending) event.preventDefault();
      }}
    >
      <header>
        <div>
          <p>{collection.name}</p>
          <h2
            id="record-heading"
            key={heading}
            ref={(node) => node?.focus()}
            tabIndex={-1}
          >
            {heading}
          </h2>
        </div>
        <div className="toolbar-actions">
          {record && !editing && (
            <button type="button" onClick={() => setEditing(true)}>
              Edit
            </button>
          )}
          <button
            type="button"
            disabled={pending}
            onClick={() => dialog.current?.close()}
          >
            Close
          </button>
        </div>
      </header>
      {!record || editing ? (
        <RecordForm
          collection={collection}
          record={record}
          path={path}
          token={token}
          onCancel={() =>
            record ? setEditing(false) : dialog.current?.close()
          }
          onPending={setPending}
          onSaved={(saved) => {
            onSaved(saved);
            setEditing(false);
          }}
        />
      ) : (
        <dl>
          {collection.fields
            .filter(({ hidden }) => !hidden)
            .map(({ name, type }) => (
              <div key={name}>
                <dt>
                  <code>{name}</code>
                  <span>{type}</span>
                </dt>
                <dd>
                  {name === "id" ? (
                    <CopyId id={record.id} />
                  ) : (
                    <Value
                      value={
                        Object.hasOwn(record, name) ? record[name] : undefined
                      }
                    />
                  )}
                </dd>
              </div>
            ))}
        </dl>
      )}
    </dialog>
  );
}

function Value({ value }: { value: RecordValue | undefined }) {
  if (value === undefined) return <span className="muted">Not present</span>;
  if (value === null) return <code className="muted">null</code>;
  if (value === "") return <span className="muted">Empty string</span>;
  if (typeof value === "boolean")
    return (
      <span className={`badge ${value ? "positive" : ""}`}>
        {String(value)}
      </span>
    );
  return <span className="value">{value}</span>;
}

function CopyId({ id }: { id: string }) {
  const [status, setStatus] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(id);
      setStatus("Copied");
    } catch {
      setStatus("Could not copy");
    }
  }

  return (
    <span className="copy-id">
      <button
        type="button"
        className="id-button"
        aria-label={`Copy ID ${id}`}
        onClick={copy}
      >
        <span aria-hidden="true">⧉</span> <code>{id}</code>
      </button>
      <small role="status">{status}</small>
    </span>
  );
}

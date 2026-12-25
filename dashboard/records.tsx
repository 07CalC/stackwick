import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import {
  type Collection,
  type CollectionRecord,
  collectionsPath,
  type RecordPage,
  type RecordValue,
  request,
} from "./api";

export function Records({
  collection,
  token,
}: {
  collection: Collection;
  token: string;
}) {
  const [page, setPage] = useState(1);
  const [record, setRecord] = useState<CollectionRecord | null>(null);
  const result = useQuery({
    queryKey: ["records", collection.name, page],
    queryFn: ({ signal }) =>
      request<RecordPage>(
        `${collectionsPath}/${encodeURIComponent(collection.name)}/records?page=${page}`,
        { signal, token },
      ),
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
        <button
          type="button"
          onClick={() => result.refetch()}
          disabled={result.isFetching}
        >
          Refresh
        </button>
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
      {record && (
        <Inspector
          collection={collection}
          record={record}
          onClose={() => setRecord(null)}
        />
      )}
    </>
  );
}

function Inspector({
  collection,
  record,
  onClose,
}: {
  collection: Collection;
  record: CollectionRecord;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="drawer"
      aria-labelledby="record-heading"
      onClose={onClose}
    >
      <header>
        <div>
          <p>{collection.name}</p>
          <h2 id="record-heading">Inspect record</h2>
        </div>
        <button type="button" onClick={() => dialog.current?.close()}>
          Close
        </button>
      </header>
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

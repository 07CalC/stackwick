import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { type Collection, collectionsPath, request } from "./api";

interface AuthSession {
  id: string;
  recordId: string;
  email: string;
  createdAt: number;
  expiresAt: number;
  current: boolean;
}

interface SessionPage {
  page: number;
  totalPages: number;
  totalItems: number;
  items: AuthSession[];
}

function timestamp(seconds: number) {
  return new Date(seconds * 1000).toISOString();
}

export function Sessions({
  collection,
  token,
  onClose,
  onCurrentRevoked,
}: {
  collection: Collection;
  token: string;
  onClose: () => void;
  onCurrentRevoked: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const client = useQueryClient();
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<AuthSession | null>(null);
  const path = `${collectionsPath}/${encodeURIComponent(collection.name)}/auth/sessions`;
  const sessions = useQuery({
    queryKey: ["sessions", collection.name, page],
    queryFn: ({ signal }) =>
      request<SessionPage>(`${path}?page=${page}`, { token, signal }),
    staleTime: 0,
  });
  const revoke = useMutation({
    gcTime: 0,
    mutationFn: (session: AuthSession) =>
      request<null>(`${path}/${encodeURIComponent(session.id)}`, {
        method: "DELETE",
        token,
      }),
    onSuccess(_result, session) {
      if (session.current) onCurrentRevoked();
      else {
        setSelected(null);
        void client.invalidateQueries({
          queryKey: ["sessions", collection.name],
        });
      }
    },
  });
  const data = sessions.data;
  const availablePage = data ? Math.max(1, data.totalPages) : page;
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  useEffect(() => {
    if (page > availablePage) setPage(availablePage);
  }, [availablePage, page]);

  return (
    <dialog
      ref={dialog}
      className="drawer"
      aria-labelledby="sessions-heading"
      onClose={onClose}
      onCancel={(event) => {
        if (revoke.isPending) event.preventDefault();
      }}
    >
      <header>
        <div>
          <p>{collection.name}</p>
          <h2 id="sessions-heading">Sessions</h2>
        </div>
        <button
          type="button"
          disabled={revoke.isPending}
          onClick={() => dialog.current?.close()}
        >
          Close
        </button>
      </header>
      {selected ? (
        <div className="notice delete-notice">
          <p>
            Revoke the session for <strong>{selected.email}</strong>?
          </p>
          <p>
            The account remains. The next request using this session will be
            denied.
            {selected.current &&
              " This is your current session, so you will be signed out."}
          </p>
          {revoke.error && (
            <p className="errors" role="alert">
              {revoke.error.message}
            </p>
          )}
          <footer className="drawer-actions">
            <button
              type="button"
              disabled={revoke.isPending}
              onClick={() => {
                revoke.reset();
                setSelected(null);
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="danger"
              disabled={revoke.isPending}
              onClick={() => revoke.mutate(selected)}
            >
              {revoke.isPending ? "Revoking…" : "Revoke session"}
            </button>
          </footer>
        </div>
      ) : (
        <>
          <div className="snapshot-section">
            <p>
              Live sessions for this auth collection. Session secrets stay on
              the server.
            </p>
            <button
              type="button"
              disabled={sessions.isFetching}
              onClick={() => sessions.refetch()}
            >
              Refresh
            </button>
          </div>
          {sessions.isPending && (
            <p className="notice" role="status">
              Loading sessions…
            </p>
          )}
          {sessions.isError && (
            <p className="notice" role="alert">
              {sessions.error.message}
            </p>
          )}
          {data?.items.length ? (
            <div className="table-scroll">
              <table aria-label={`${collection.name} sessions`}>
                <thead>
                  <tr>
                    <th scope="col">Account</th>
                    <th scope="col">Expires</th>
                    <th scope="col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((session) => (
                    <tr key={session.id}>
                      <td>
                        <span className="value">{session.email}</span>
                        {session.current && (
                          <small className="rule-status">
                            {" "}
                            Current session
                          </small>
                        )}
                        <br />
                        <code>{session.id}</code>
                      </td>
                      <td>
                        <time dateTime={timestamp(session.expiresAt)}>
                          {timestamp(session.expiresAt)}
                        </time>
                      </td>
                      <td>
                        <button
                          type="button"
                          onClick={() => setSelected(session)}
                        >
                          Revoke
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            data && <p className="notice">No live sessions.</p>
          )}
          {data && data.totalPages > 1 && (
            <footer className="pagination">
              <span>Total: {data.totalItems}</span>
              <nav aria-label="Session pages">
                <button
                  type="button"
                  aria-label="Previous page"
                  disabled={page <= 1}
                  onClick={() => setPage(page - 1)}
                >
                  ‹
                </button>
                <span>
                  Page {data.page} of {data.totalPages}
                </span>
                <button
                  type="button"
                  aria-label="Next page"
                  disabled={page >= data.totalPages}
                  onClick={() => setPage(page + 1)}
                >
                  ›
                </button>
              </nav>
            </footer>
          )}
        </>
      )}
    </dialog>
  );
}

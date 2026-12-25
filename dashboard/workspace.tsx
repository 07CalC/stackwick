import {
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  ApiError,
  adminPath,
  type Collection,
  collectionsPath,
  request,
  type Session,
} from "./api";
import { Records } from "./records";

export function SessionWorkspace({
  session,
  onExit,
}: {
  session: Session;
  onExit: () => void;
}) {
  const [client] = useState(
    () =>
      new QueryClient({
        queryCache: new QueryCache({
          onError(error) {
            if (error instanceof ApiError && error.status === 401) onExit();
          },
        }),
        mutationCache: new MutationCache({
          onError(error) {
            if (error instanceof ApiError && error.status === 401) onExit();
          },
        }),
        defaultOptions: { queries: { retry: false, staleTime: 20_000 } },
      }),
  );

  useEffect(() => {
    const timer = window.setTimeout(
      onExit,
      Math.max(0, session.expiresAt * 1000 - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [onExit, session.expiresAt]);
  useEffect(() => () => client.clear(), [client]);

  return (
    <QueryClientProvider client={client}>
      <Workspace token={session.token} onExit={onExit} />
    </QueryClientProvider>
  );
}

function Workspace({ token, onExit }: { token: string; onExit: () => void }) {
  const [selected, setSelected] = useState("");
  const [search, setSearch] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const catalog = useQuery({
    queryKey: ["collections"],
    queryFn: ({ signal }) =>
      request<{ collections: Collection[] }>(collectionsPath, {
        token,
        signal,
      }),
  });
  const collections = catalog.data?.collections ?? [];
  const current =
    collections.find(({ name }) => name === selected) ??
    collections.find(({ isSystem }) => !isSystem) ??
    collections[0];
  const matching = collections.filter(({ name }) =>
    name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const application = matching.filter(({ isSystem }) => !isSystem);
  const system = matching.filter(({ isSystem }) => isSystem);

  async function signOut() {
    setSigningOut(true);
    setLogoutError("");
    try {
      await request(`${adminPath}/auth/logout`, { method: "POST", token });
      onExit();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onExit();
      else setLogoutError("Could not sign out. Try again.");
    } finally {
      setSigningOut(false);
    }
  }

  function collectionItem(collection: Collection) {
    return (
      <li key={collection.name}>
        <button
          type="button"
          className="collection-link"
          aria-current={current?.name === collection.name ? "true" : undefined}
          onClick={() => setSelected(collection.name)}
        >
          {collection.name}
        </button>
      </li>
    );
  }

  return (
    <>
      <header className="topbar">
        <strong>Stackwick</strong>
        <span className="section-name">Collections</span>
        <button type="button" disabled={signingOut} onClick={signOut}>
          {signingOut ? "Signing out…" : "Sign out"}
        </button>
      </header>
      {logoutError && (
        <p role="alert" className="banner">
          {logoutError}
        </p>
      )}
      <div className="workspace">
        <aside className="sidebar" aria-label="Collections">
          <input
            aria-label="Search collections"
            placeholder="Search collections…"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <nav aria-label="Collection list">
            <h2>Collections</h2>
            <ul>{application.map(collectionItem)}</ul>
            {system.length > 0 && (
              <details
                open={
                  Boolean(search.trim()) ||
                  !collections.some(({ isSystem }) => !isSystem)
                }
              >
                <summary>System</summary>
                <ul>{system.map(collectionItem)}</ul>
              </details>
            )}
            {catalog.data && matching.length === 0 && (
              <p>No matching collections.</p>
            )}
          </nav>
        </aside>
        <main className="collection-main">
          {catalog.isPending && (
            <p role="status" className="notice">
              Loading collections…
            </p>
          )}
          {catalog.isError && (
            <div className="notice">
              <p role="alert">{catalog.error.message}</p>
              <button type="button" onClick={() => catalog.refetch()}>
                Retry
              </button>
            </div>
          )}
          {current && (
            <Records key={current.name} collection={current} token={token} />
          )}
        </main>
      </div>
    </>
  );
}

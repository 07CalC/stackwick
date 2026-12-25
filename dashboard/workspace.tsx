import {
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  ApiError,
  adminPath,
  type Collection,
  type CollectionCatalog,
  collectionsPath,
  request,
  type Session,
} from "./api";
import { CollectionSettings } from "./collection-settings";
import { Records } from "./records";
import { SchemaSnapshots } from "./schema-snapshots";
import { Sessions } from "./sessions";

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
  const [settings, setSettings] = useState<{
    collection: Collection | null;
    revision: string;
  } | null>(null);
  const [snapshotRevision, setSnapshotRevision] = useState<string | null>(null);
  const [sessionCollection, setSessionCollection] = useState<string | null>(
    null,
  );
  const client = useQueryClient();
  const catalog = useQuery({
    queryKey: ["collections"],
    queryFn: ({ signal }) =>
      request<CollectionCatalog>(collectionsPath, {
        token,
        signal,
      }),
  });
  const collections = catalog.data?.collections ?? [];
  const current =
    collections.find(({ name }) => name === selected) ??
    collections.find(({ isSystem }) => !isSystem) ??
    collections[0];
  const currentName = current?.name;
  useEffect(() => {
    if (!selected && currentName) setSelected(currentName);
  }, [currentName, selected]);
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

  function refreshSchema() {
    void client.invalidateQueries({ queryKey: ["collections"] });
    void client.invalidateQueries({ queryKey: ["records"] });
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
            <div className="sidebar-heading">
              <h2>Collections</h2>
              <button
                type="button"
                aria-label="Refresh collections"
                disabled={catalog.isFetching}
                onClick={() => catalog.refetch()}
              >
                ↻
              </button>
            </div>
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
          {catalog.data && (
            <>
              <button
                type="button"
                className="new-collection"
                onClick={() =>
                  setSettings({
                    collection: null,
                    revision: catalog.data.revision,
                  })
                }
              >
                New collection
              </button>
              <button
                type="button"
                className="new-collection"
                onClick={() => setSnapshotRevision(catalog.data.revision)}
              >
                Schema snapshots
              </button>
            </>
          )}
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
            <Records
              key={current.name}
              collection={current}
              token={token}
              onSettings={() => {
                if (catalog.data)
                  setSettings({
                    collection: current,
                    revision: catalog.data.revision,
                  });
              }}
              onSessions={
                current.kind === "auth"
                  ? () => setSessionCollection(current.name)
                  : undefined
              }
            />
          )}
        </main>
      </div>
      {settings && (
        <CollectionSettings
          collection={settings.collection}
          revision={settings.revision}
          catalog={collections}
          token={token}
          onClose={() => setSettings(null)}
          onApplied={({ revision, collection }) => {
            client.setQueryData<CollectionCatalog>(
              ["collections"],
              (previous) => {
                if (!previous || previous.revision !== settings.revision)
                  return previous;
                return {
                  revision,
                  collections: [
                    ...previous.collections.filter(
                      ({ name }) => name !== collection.name,
                    ),
                    { ...collection, isSystem: false },
                  ].sort((left, right) => left.name.localeCompare(right.name)),
                };
              },
            );
            if (!settings.collection) {
              setSelected(collection.name);
              setSearch("");
            }
            refreshSchema();
          }}
        />
      )}
      {sessionCollection &&
        current?.name === sessionCollection &&
        current.kind === "auth" && (
          <Sessions
            collection={current}
            token={token}
            onClose={() => setSessionCollection(null)}
            onCurrentRevoked={onExit}
          />
        )}
      {snapshotRevision !== null && (
        <SchemaSnapshots
          token={token}
          revision={snapshotRevision}
          onClose={() => setSnapshotRevision(null)}
          onCatalogChanged={refreshSchema}
        />
      )}
    </>
  );
}

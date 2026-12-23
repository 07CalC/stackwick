import {
  type ChangeEvent,
  type FormEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ApiError,
  adminPath,
  apiRequest,
  type Catalog,
  type Collection,
  type CollectionDefinition,
  collectionPath,
  collectionsPath,
  messageFor,
  type Request,
  type Session,
  snapshotPath,
} from "./api";
import { Brand, Modal, Notice } from "./components";
import { Records } from "./Records";
import { SchemaForm } from "./Schema";

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [expired, setExpired] = useState(false);
  const request = useMemo<Request>(() => {
    const send = apiRequest(session?.token);
    return async (path, options) => {
      try {
        return await send(path, options);
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          setExpired(true);
          setSession(null);
        }
        throw error;
      }
    };
  }, [session]);

  if (!session)
    return (
      <SignIn
        expired={expired}
        onSignedIn={(current) => {
          setExpired(false);
          setSession(current);
        }}
      />
    );
  return <Workspace request={request} onSignedOut={() => setSession(null)} />;
}

function SignIn({
  expired,
  onSignedIn,
}: {
  expired: boolean;
  onSignedIn: (session: Session) => void;
}) {
  const [setup, setSetup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const credentials = {
      email: String(values.get("email")),
      password: String(values.get("password")),
    };
    setBusy(true);
    setError("");
    try {
      if (setup) {
        await apiRequest(String(values.get("secret")))(`${adminPath}/records`, {
          method: "POST",
          body: { ...credentials, name: String(values.get("name")) },
        });
        setSetup(false);
      }
      onSignedIn(
        await apiRequest()<Session>(`${adminPath}/auth-with-password`, {
          method: "POST",
          body: credentials,
        }),
      );
    } catch (failure) {
      setError(
        setup && failure instanceof ApiError && failure.status === 409
          ? "An admin already exists. Sign in with an existing admin account."
          : messageFor(failure),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="sign-in">
      <section className="access-panel" aria-label="Dashboard access">
        <Brand />
        <div className="access-heading">
          <h1>
            {setup ? "Create the first admin" : "Sign in to your dashboard"}
          </h1>
          {setup && (
            <p className="muted">
              Use the setup secret configured on this Worker.
            </p>
          )}
        </div>
        {expired && !setup && (
          <Notice>Your session expired. Sign in again.</Notice>
        )}
        <form className="form-stack" onSubmit={submit}>
          <fieldset disabled={busy} className="form-stack">
            {setup && (
              <label>
                Name
                <input name="name" autoComplete="name" required />
              </label>
            )}
            <label>
              Email
              <input
                type="email"
                name="email"
                autoComplete="username"
                required
                placeholder="you@example.com"
              />
            </label>
            <label>
              Password
              <input
                type="password"
                name="password"
                autoComplete={setup ? "new-password" : "current-password"}
                aria-describedby={
                  setup ? "setup-password-requirements" : undefined
                }
                required
              />
              {setup && (
                <small id="setup-password-requirements" className="muted">
                  At least 15 characters.
                </small>
              )}
            </label>
            {setup && (
              <label>
                Setup secret
                <input
                  type="password"
                  name="secret"
                  autoComplete="off"
                  required
                />
              </label>
            )}
            {error && <Notice error>{error}</Notice>}
            <button type="submit">
              {busy ? "Connecting…" : setup ? "Create admin" : "Sign in"}
            </button>
          </fieldset>
        </form>
        <button
          className="quiet access-switch"
          type="button"
          disabled={busy}
          onClick={() => {
            setSetup(!setup);
            setError("");
          }}
        >
          {setup ? "Back to sign in" : "Set up the first admin"}
        </button>
      </section>
    </main>
  );
}

function route() {
  const [name, tab] = location.hash.slice(1).split("/");
  return { name, tab: tab === "schema" ? "schema" : "records" };
}

function href(name: string, tab = "records") {
  return `#${encodeURIComponent(name)}/${tab}`;
}

function Workspace({
  request,
  onSignedOut,
}: {
  request: Request;
  onSignedOut: () => void;
}) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [locationRoute, setLocationRoute] = useState(route);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const navigate = () => setLocationRoute(route());
    window.addEventListener("hashchange", navigate);
    return () => window.removeEventListener("hashchange", navigate);
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Refresh explicitly reloads the same catalog URL.
  useEffect(() => {
    const controller = new AbortController();
    request<Catalog>(collectionsPath, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setCatalog(result);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(messageFor(failure));
      });
    return () => controller.abort();
  }, [request, refresh]);

  const active =
    catalog?.collections.find(
      (item) => encodeURIComponent(item.name) === locationRoute.name,
    ) ??
    catalog?.collections.find((item) => !item.isSystem) ??
    catalog?.collections[0];
  const tab = locationRoute.tab;

  async function saveSchema(
    definition: CollectionDefinition,
    collection?: Collection,
  ) {
    if (!catalog) return;
    const change = {
      id: crypto.randomUUID(),
      parentRevision: catalog.revision,
    };
    if (collection) {
      await request(collectionPath(collection.name), {
        method: "PATCH",
        body: {
          ...change,
          fields: definition.fields,
          indexes: definition.indexes,
        },
      });
      setStatus("Schema saved.");
    } else {
      await request(collectionsPath, {
        method: "POST",
        body: { ...change, ...definition },
      });
      setCreating(false);
      location.hash = href(definition.name);
      setStatus(`Created ${definition.name}.`);
    }
    setRefresh((value) => value + 1);
  }

  async function workspaceAction(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setStatus("");
    try {
      await action();
    } catch (failure) {
      setError(messageFor(failure));
    } finally {
      setBusy(false);
    }
  }

  function exportSchema() {
    return workspaceAction(async () => {
      const snapshot = await request<unknown>(snapshotPath);
      const url = URL.createObjectURL(
        new Blob([`${JSON.stringify(snapshot, null, 2)}\n`], {
          type: "application/json",
        }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = "stackwick-schema.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }

  function importSchema(event: ChangeEvent<HTMLInputElement>) {
    const snapshotFile = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!snapshotFile || !catalog) return;
    void workspaceAction(async () => {
      let snapshot: unknown;
      try {
        snapshot = JSON.parse(await snapshotFile.text());
      } catch {
        throw new ApiError(400, "invalid_snapshot");
      }
      const result = await request<{ applied: boolean }>(snapshotPath, {
        method: "POST",
        body: {
          id: crypto.randomUUID(),
          parentRevision: catalog.revision,
          snapshot,
        },
      });
      setRefresh((value) => value + 1);
      setStatus(
        result.applied
          ? "Schema imported."
          : "The schema is already up to date.",
      );
    });
  }

  return (
    <div className="workspace">
      <aside className="sidebar">
        <Brand />
        <nav aria-label="Collections" className="collection-nav">
          <div className="nav-heading">
            <h2>Collections</h2>
            <button
              type="button"
              className="quiet add-collection"
              aria-label="New collection"
              title="New collection"
              disabled={!catalog}
              onClick={() => setCreating(true)}
            >
              +
            </button>
          </div>
          {catalog?.collections
            .filter((item) => !item.isSystem)
            .map((item) => (
              <CollectionLink
                key={item.name}
                collection={item}
                active={active?.name === item.name}
              />
            ))}
          {catalog?.collections.some((item) => item.isSystem) && (
            <div className="system-group">
              <h2>System</h2>
              {catalog.collections
                .filter((item) => item.isSystem)
                .map((item) => (
                  <CollectionLink
                    key={item.name}
                    collection={item}
                    active={active?.name === item.name}
                  />
                ))}
            </div>
          )}
        </nav>
      </aside>

      <main className="workspace-main">
        <header className="topbar">
          <div className="breadcrumb">
            <span>Collections</span>
            {active && (
              <>
                <span aria-hidden="true">/</span>
                <span>{active.name}</span>
              </>
            )}
          </div>
          <div className="actions top-actions">
            <button
              type="button"
              className="quiet"
              disabled={busy || !catalog}
              onClick={() => file.current?.click()}
            >
              Import schema
            </button>
            <input
              type="file"
              ref={file}
              accept="application/json,.json"
              onChange={importSchema}
              hidden
            />
            <button
              type="button"
              className="quiet"
              disabled={busy || !catalog}
              onClick={exportSchema}
            >
              Export schema
            </button>
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() =>
                workspaceAction(async () => {
                  await request(`${adminPath}/auth/logout`, { method: "POST" });
                  onSignedOut();
                })
              }
            >
              Sign out
            </button>
          </div>
        </header>

        <div className="workspace-content">
          {error && (
            <div className="workspace-notice">
              <Notice error>{error}</Notice>
              <button
                className="secondary"
                type="button"
                onClick={() => {
                  setError("");
                  setRefresh((value) => value + 1);
                }}
              >
                Refresh catalog
              </button>
            </div>
          )}
          {status && <Notice>{status}</Notice>}
          {active && (
            <>
              <div className="collection-heading">
                <h1>{active.name}</h1>
                <span className="type-label">
                  {active.isSystem
                    ? "System auth"
                    : active.kind === "auth"
                      ? "Auth"
                      : "Base"}
                </span>
              </div>
              <nav className="view-tabs" aria-label="Collection view">
                <a
                  href={href(active.name)}
                  aria-current={tab === "records" ? "page" : undefined}
                >
                  Records
                </a>
                <a
                  href={href(active.name, "schema")}
                  aria-current={tab === "schema" ? "page" : undefined}
                >
                  Schema
                </a>
              </nav>
              {tab === "records" ? (
                <Records
                  key={active.name}
                  collection={active}
                  request={request}
                />
              ) : (
                <div className="panel schema-panel">
                  <SchemaForm
                    key={`${active.name}:${catalog?.revision}`}
                    collection={active}
                    onSave={(definition) => saveSchema(definition, active)}
                  />
                </div>
              )}
            </>
          )}
          {!active && !error && (
            <Notice>
              {catalog ? "No collections yet." : "Loading collections…"}
            </Notice>
          )}
        </div>
      </main>
      {creating && (
        <Modal title="New collection" onClose={() => setCreating(false)}>
          <SchemaForm onSave={saveSchema} onCancel={() => setCreating(false)} />
        </Modal>
      )}
    </div>
  );
}

function CollectionLink({
  collection,
  active,
}: {
  collection: Collection;
  active: boolean;
}) {
  return (
    <a
      className="collection-link"
      aria-current={active ? "page" : undefined}
      href={href(collection.name)}
    >
      <span
        className={
          collection.kind === "auth" ? "item-icon auth-icon" : "item-icon"
        }
        aria-hidden="true"
      />
      <span>{collection.name}</span>
    </a>
  );
}

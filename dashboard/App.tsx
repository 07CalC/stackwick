import { type FormEvent, useMemo, useState } from "react";
import {
  ApiError,
  adminPath,
  type Catalog,
  collectionsPath,
  describeError,
  type RequestApi,
  requestApi,
} from "./api";
import { Records } from "./Records";
import { CollectionSchema, RuleEditor, Snapshots } from "./Schema";
import { useRequest } from "./use-request";

type Tab = "records" | "schema" | "rules";

export function App() {
  const [token, setToken] = useState<string>();
  const [notice, setNotice] = useState("");
  const api = useMemo(
    () =>
      requestApi(token, () => {
        setToken((current) => (current === token ? undefined : current));
        setNotice("Your session ended. Sign in again.");
      }),
    [token],
  );

  if (!token)
    return (
      <SignIn
        notice={notice}
        onSignIn={(next) => {
          setNotice("");
          setToken(next);
        }}
      />
    );
  return (
    <Workspace
      api={api}
      onSignOut={(message) => {
        setNotice(message);
        setToken(undefined);
      }}
    />
  );
}

function SignIn({
  notice,
  onSignIn,
}: {
  notice: string;
  onSignIn: (token: string) => void;
}) {
  const [mode, setMode] = useState<"sign-in" | "first-admin">("sign-in");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const firstAdmin = mode === "first-admin";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "");
    const password = String(form.get("password") ?? "");
    setPending(true);
    setError("");
    let createdAdmin = false;
    try {
      if (firstAdmin) {
        await requestApi()(`${adminPath}/records`, {
          method: "POST",
          body: { name: form.get("name"), email, password },
        });
        createdAdmin = true;
      }
      const result = await requestApi()<{ token: string }>(
        `${adminPath}/auth-with-password`,
        { method: "POST", body: { email, password } },
      );
      onSignIn(result.token);
    } catch (failure) {
      if (createdAdmin) {
        setMode("sign-in");
        setError("Admin created. Sign in with the new account.");
      } else if (firstAdmin && failure instanceof ApiError) {
        if (failure.status === 401) {
          setError(
            "The first admin already exists, or system rules have not been seeded.",
          );
        } else if (failure.status === 400) {
          setError(
            "Check the name, email, and password. Use a valid email and a password of at least 15 characters.",
          );
        } else {
          setError(describeError(failure));
        }
      } else if (
        !firstAdmin &&
        failure instanceof ApiError &&
        failure.status === 401
      ) {
        setError("Email or password is incorrect.");
      } else {
        setError(describeError(failure));
      }
    } finally {
      setPending(false);
    }
  }

  function switchMode() {
    setMode(firstAdmin ? "sign-in" : "first-admin");
    setError("");
  }

  return (
    <main className="sign-in">
      <p className="wordmark">Stackwick</p>
      <h1>{firstAdmin ? "Create first admin" : "Sign in"}</h1>
      <p className="muted">
        {firstAdmin
          ? "Create the initial admin account. Setup closes once an admin exists."
          : "Use your admin account to open this instance."}
      </p>
      {notice && <p role="status">{notice}</p>}
      <form onSubmit={submit}>
        {firstAdmin && (
          <label>
            Name <input name="name" type="text" autoComplete="name" required />
          </label>
        )}
        <label>
          Email{" "}
          <input name="email" type="email" autoComplete="username" required />
        </label>
        <label>
          Password{" "}
          <input
            name="password"
            type="password"
            autoComplete={firstAdmin ? "new-password" : "current-password"}
            required
          />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="primary" type="submit" disabled={pending}>
          {pending
            ? firstAdmin
              ? "Creating admin…"
              : "Signing in…"
            : firstAdmin
              ? "Create admin"
              : "Sign in"}
        </button>
      </form>
      <p className="sign-in-switch">
        <button type="button" onClick={switchMode} disabled={pending}>
          {firstAdmin ? "Sign in instead" : "Create first admin"}
        </button>
      </p>
    </main>
  );
}

function Workspace({
  api,
  onSignOut,
}: {
  api: RequestApi;
  onSignOut: (message: string) => void;
}) {
  const catalog = useRequest<Catalog>(api, collectionsPath);
  const [name, setName] = useState<string>();
  const [tab, setTab] = useState<Tab>("records");
  const [screen, setScreen] = useState<"collection" | "new" | "snapshots">(
    "collection",
  );
  const [signingOut, setSigningOut] = useState(false);
  const selected =
    catalog.data?.collections.find((item) => item.name === name) ??
    catalog.data?.collections.find((item) => !item.isSystem) ??
    catalog.data?.collections[0];

  async function signOut() {
    setSigningOut(true);
    let message = "Signed out.";
    try {
      await api(`${adminPath}/auth/logout`, { method: "POST" });
    } catch (failure) {
      if (!(failure instanceof ApiError && failure.status === 401)) {
        message =
          "Signed out locally. The server did not confirm session revocation.";
      }
    }
    onSignOut(message);
  }

  function select(next: string) {
    setName(next);
    setTab("records");
    setScreen("collection");
  }

  return (
    <div className="workspace">
      <header className="topbar">
        <span className="wordmark">Stackwick</span>
        <span className="host muted">{window.location.host}</span>
        <div className="topbar-actions">
          <button
            type="button"
            onClick={catalog.reload}
            disabled={catalog.loading}
          >
            {catalog.loading && catalog.data ? "Reloading…" : "Reload catalog"}
          </button>
          <button type="button" onClick={signOut} disabled={signingOut}>
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
        </div>
      </header>
      <aside className="sidebar" aria-label="Workspace">
        <div className="section-label">Collections</div>
        <nav aria-label="Collections">
          {catalog.data?.collections.map((item) => (
            <button
              type="button"
              key={item.name}
              aria-current={
                screen === "collection" && selected?.name === item.name
                  ? "page"
                  : undefined
              }
              onClick={() => select(item.name)}
            >
              <code>{item.name}</code>
              {item.isSystem && <small>system</small>}
            </button>
          ))}
        </nav>
        <button type="button" onClick={() => setScreen("new")}>
          New collection
        </button>
        <button type="button" onClick={() => setScreen("snapshots")}>
          Schema snapshots
        </button>
      </aside>
      <main className="main">
        {catalog.error && (
          <div role="alert" className="notice error">
            {catalog.error}{" "}
            <button type="button" onClick={catalog.reload}>
              Retry
            </button>
          </div>
        )}
        {!catalog.data ? (
          !catalog.error && (
            <p role="status" className="notice">
              Loading collections…
            </p>
          )
        ) : screen === "new" ? (
          <CollectionSchema
            key="new"
            api={api}
            revision={catalog.data.revision}
            onRefresh={catalog.reload}
            onSaved={(next) => {
              select(next);
              catalog.reload();
            }}
          />
        ) : screen === "snapshots" ? (
          <Snapshots
            api={api}
            revision={catalog.data.revision}
            onRefresh={catalog.reload}
            onApplied={catalog.reload}
          />
        ) : selected ? (
          <>
            <header className="section-heading">
              <h1>
                <code>{selected.name}</code>
              </h1>
              <span className="tag">
                {selected.isSystem
                  ? `system · ${selected.kind}`
                  : selected.kind}
              </span>
              <nav aria-label="Collection sections" className="sections">
                {(["records", "schema", "rules"] as const).map((item) => (
                  <button
                    type="button"
                    aria-current={tab === item ? "page" : undefined}
                    key={item}
                    onClick={() => setTab(item)}
                  >
                    {
                      {
                        records: "Records",
                        schema: "Schema",
                        rules: "API rules",
                      }[item]
                    }
                  </button>
                ))}
              </nav>
            </header>
            {tab === "records" && (
              <Records
                key={`${selected.name}:${catalog.data.revision}`}
                api={api}
                collection={selected}
              />
            )}
            {tab === "schema" && (
              <CollectionSchema
                key={`${selected.name}:${catalog.data.revision}`}
                api={api}
                collection={selected}
                revision={catalog.data.revision}
                onSaved={catalog.reload}
                onRefresh={catalog.reload}
              />
            )}
            {tab === "rules" && (
              <RuleEditor
                key={`${selected.name}:${catalog.data.revision}`}
                api={api}
                collection={selected}
                revision={catalog.data.revision}
                onRefresh={catalog.reload}
                onSaved={catalog.reload}
              />
            )}
          </>
        ) : (
          <p className="notice">No collections yet.</p>
        )}
      </main>
    </div>
  );
}

import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  type AccountCreateInput,
  type AccountCredentials,
  type AccountUpdateInput,
  createAuthAccount,
  readCollectionIdentity,
  updateAuthAccount,
} from "../auth/accounts";
import {
  type AdminCreateInput,
  createAdmin,
  matchesSetupSecret,
  resolveAdminSession,
} from "../auth/admins";
import {
  loginCollectionAccount,
  logoutCollectionSession,
} from "../auth/sessions";
import {
  applyCollection,
  type CollectionSchemaDatabase,
  importCollectionSnapshot,
  updateCollection,
} from "../schema/apply-collection";
import {
  hasOnlyKeys,
  parseCollectionCreate,
  parseCollectionUpdate,
} from "../schema/collection-definition";
import {
  createSchemaSnapshot,
  parseCollectionSnapshotImport,
} from "../schema/snapshot";
import {
  readApplicationCollection,
  readCollectionCatalog,
  readWritableRecordCollection,
} from "./catalog";
import { listCollectionRecords, viewCollectionRecord } from "./read-records";
import { parseRecordPage } from "./record-pagination";
import { projectCollectionRecord } from "./record-projection";
import {
  type CreateRecordResult,
  createBaseRecord,
  deleteCollectionRecord,
  updateBaseRecord,
} from "./write-records";

export type CollectionBindings = {
  DB: CollectionSchemaDatabase;
  STACKWICK_SETUP_SECRET?: string;
};

function readBearerToken(
  authorization: string | undefined,
): string | undefined {
  return /^Bearer ([^\s]+)$/i.exec(authorization ?? "")?.[1];
}

interface CredentialInputError {
  field: "body" | "name" | "email" | "password";
  message: string;
}

function parseEmail(value: unknown): string | CredentialInputError {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return {
      field: "email",
      message:
        "Enter an email address with a domain such as example.com. The address can be up to 254 characters.",
    };
  }
  return email;
}

function parsePassword(value: unknown): string | CredentialInputError {
  if (typeof value !== "string" || [...value].length < 15) {
    return {
      field: "password",
      message: "Use a password with at least 15 characters.",
    };
  }
  if (new TextEncoder().encode(value).length > 1024) {
    return {
      field: "password",
      message: "Use a password with at most 1,024 UTF-8 bytes.",
    };
  }
  return value;
}

function parseCredentials(
  body: unknown,
): AccountCredentials | CredentialInputError {
  if (!hasOnlyKeys(body, ["email", "password"])) {
    return {
      field: "body",
      message: "Send email and password in a JSON object.",
    };
  }

  const email = parseEmail(body.email);
  if (typeof email !== "string") return email;
  const password = parsePassword(body.password);
  if (typeof password !== "string") return password;
  return { email, password };
}

function parseAdminCreateInput(
  body: unknown,
): AdminCreateInput | CredentialInputError {
  if (!hasOnlyKeys(body, ["name", "email", "password"])) {
    return {
      field: "body",
      message: "Send name, email, and password in a JSON object.",
    };
  }
  const { name, ...loginFields } = body;
  const trimmedName = typeof name === "string" ? name.trim() : "";
  if (!trimmedName)
    return { field: "name", message: "Enter a non-blank name." };
  const credentials = parseCredentials(loginFields);
  return "field" in credentials
    ? credentials
    : { ...credentials, name: trimmedName };
}

function parseAccountCreateInput(body: unknown): AccountCreateInput | null {
  if (
    typeof body !== "object" ||
    body === null ||
    !("email" in body) ||
    !("password" in body)
  ) {
    return null;
  }
  const { email, password, ...fields } = body;
  const credentials = parseCredentials({ email, password });
  return "field" in credentials ? null : { credentials, fields };
}

function parseAccountUpdateInput(body: unknown): AccountUpdateInput | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return null;
  }
  const { email, password, ...fields } = body as Record<string, unknown>;
  const credentials: AccountUpdateInput["credentials"] = {};
  if (Object.hasOwn(body, "email")) {
    const parsed = parseEmail(email);
    if (typeof parsed !== "string") return null;
    credentials.email = parsed;
  }
  if (Object.hasOwn(body, "password")) {
    const parsed = parsePassword(password);
    if (typeof parsed !== "string") return null;
    credentials.password = parsed;
  }
  return { credentials, fields };
}

const collectionRoutes = new Hono<{ Bindings: CollectionBindings }>();

collectionRoutes.get("/:collection?", async (context) => {
  context.header("Cache-Control", "no-store");
  const token = readBearerToken(context.req.header("Authorization"));
  try {
    const session = token
      ? await resolveAdminSession(context.env.DB, token)
      : null;
    if (!session) {
      context.header("WWW-Authenticate", "Bearer");
      return context.json({ error: "unauthorized" }, 401);
    }

    const name = context.req.param("collection");
    const catalog = await readCollectionCatalog(context.env.DB, name);
    if (name === undefined) {
      if (context.req.query("format") === "snapshot") {
        return context.json(createSchemaSnapshot(catalog.collections));
      }
      return context.json(catalog);
    }
    const [collection] = catalog.collections;
    if (!collection)
      return context.json({ error: "collection_not_found" }, 404);
    return context.json({ revision: catalog.revision, collection });
  } catch {
    return context.json({ error: "schema_unavailable" }, 503);
  }
});

const limitCreateBody = bodyLimit({ maxSize: 8192 });
const limitSnapshotBody = bodyLimit({ maxSize: 1024 * 1024 });

collectionRoutes.post(
  "/",
  (context, next) =>
    context.req.query("format") === "snapshot"
      ? limitSnapshotBody(context, next)
      : limitCreateBody(context, next),
  async (context) => {
    context.header("Cache-Control", "no-store");
    const token = readBearerToken(context.req.header("Authorization"));
    try {
      const session = token
        ? await resolveAdminSession(context.env.DB, token)
        : null;
      if (!session) {
        context.header("WWW-Authenticate", "Bearer");
        return context.json({ error: "unauthorized" }, 401);
      }

      const body: unknown = await context.req.json().catch(() => null);
      if (context.req.query("format") === "snapshot") {
        const snapshot = parseCollectionSnapshotImport(body);
        if (!snapshot) return context.json({ error: "invalid_snapshot" }, 400);
        const result = await importCollectionSnapshot(
          context.env.DB,
          snapshot,
          session.id,
        );
        if (result.status === "complete") {
          return context.json({
            revision: result.revision,
            applied: result.applied,
          });
        }
        if (result.status === "unauthorized") {
          context.header("WWW-Authenticate", "Bearer");
          return context.json({ error: "unauthorized" }, 401);
        }
        return context.json({ error: "schema_conflict" }, 409);
      }

      const collection = parseCollectionCreate(body);
      if (!collection)
        return context.json({ error: "invalid_collection" }, 400);

      const result = await applyCollection(
        context.env.DB,
        collection,
        session.id,
      );
      if (result === "conflict")
        return context.json({ error: "schema_conflict" }, 409);
      if (result === "unauthorized") {
        context.header("WWW-Authenticate", "Bearer");
        return context.json({ error: "unauthorized" }, 401);
      }
      const { id, parentRevision: _parentRevision, ...definition } = collection;
      return context.json({ collection: definition, revision: id }, 201);
    } catch {
      return context.json({ error: "schema_unavailable" }, 503);
    }
  },
);

collectionRoutes.patch(
  "/:collection",
  bodyLimit({ maxSize: 8192 }),
  async (context) => {
    context.header("Cache-Control", "no-store");
    const token = readBearerToken(context.req.header("Authorization"));
    try {
      const session = token
        ? await resolveAdminSession(context.env.DB, token)
        : null;
      if (!session) {
        context.header("WWW-Authenticate", "Bearer");
        return context.json({ error: "unauthorized" }, 401);
      }

      const name = context.req.param("collection");
      const catalog = await readCollectionCatalog(context.env.DB, name);
      const desired = parseCollectionUpdate(
        name,
        await context.req.json().catch(() => null),
        catalog.collections[0]?.kind ?? "base",
      );
      if (!desired) return context.json({ error: "invalid_collection" }, 400);

      const result = await updateCollection(
        context.env.DB,
        desired,
        session.id,
      );
      switch (result.status) {
        case "updated": {
          const {
            id,
            parentRevision: _parentRevision,
            ...definition
          } = result.collection;
          return context.json({ collection: definition, revision: id });
        }
        case "conflict":
          return context.json({ error: "schema_conflict" }, 409);
        case "invalid":
          return context.json({ error: "invalid_collection" }, 400);
        case "missing":
          return context.json({ error: "collection_not_found" }, 404);
        case "unauthorized":
          context.header("WWW-Authenticate", "Bearer");
          return context.json({ error: "unauthorized" }, 401);
      }
    } catch {
      return context.json({ error: "schema_unavailable" }, 503);
    }
  },
);

collectionRoutes.get("/:collection/records", async (context) => {
  context.header("Cache-Control", "no-store");
  const token = readBearerToken(context.req.header("Authorization"));
  try {
    if (!token || !(await resolveAdminSession(context.env.DB, token))) {
      context.header("WWW-Authenticate", "Bearer");
      return context.json({ error: "unauthorized" }, 401);
    }
    const page = parseRecordPage(
      context.req.query("page"),
      context.req.query("perPage"),
    );
    if (!page) return context.json({ error: "invalid_pagination" }, 400);
    const records = await listCollectionRecords(
      context.env.DB,
      context.req.param("collection"),
      page,
    );
    if (records === "schema_conflict")
      return context.json({ error: "schema_conflict" }, 409);
    if (!records) return context.json({ error: "collection_not_found" }, 404);
    return context.json(records);
  } catch {
    return context.json({ error: "list_unavailable" }, 503);
  }
});

collectionRoutes.get("/:collection/records/:id", async (context) => {
  context.header("Cache-Control", "no-store");
  const token = readBearerToken(context.req.header("Authorization"));
  try {
    const { DB: db } = context.env;
    if (!token || !(await resolveAdminSession(db, token))) {
      context.header("WWW-Authenticate", "Bearer");
      return context.json({ error: "unauthorized" }, 401);
    }

    const result = await viewCollectionRecord(
      db,
      context.req.param("collection"),
      context.req.param("id"),
    );
    if (result === "schema_conflict")
      return context.json({ error: result }, 409);
    if (typeof result === "string") return context.json({ error: result }, 404);
    return context.json(result);
  } catch {
    return context.json({ error: "view_unavailable" }, 503);
  }
});

collectionRoutes.patch(
  "/:collection/records/:id",
  bodyLimit({ maxSize: 8192 }),
  async (context) => {
    context.header("Cache-Control", "no-store");
    const { DB: db } = context.env;
    const token = readBearerToken(context.req.header("Authorization"));
    try {
      const session = token ? await resolveAdminSession(db, token) : null;
      if (!session) {
        context.header("WWW-Authenticate", "Bearer");
        return context.json({ error: "unauthorized" }, 401);
      }

      const body: unknown = await context.req.json().catch(() => null);
      const target = await readWritableRecordCollection(
        db,
        context.req.param("collection"),
      );
      if (!target) return context.json({ error: "collection_not_found" }, 404);

      const id = context.req.param("id");
      const result =
        target.kind === "auth"
          ? await (async () => {
              const input = parseAccountUpdateInput(body);
              if (!input) return { status: "invalid" as const };
              return updateAuthAccount(db, target, id, input, session.id);
            })()
          : await updateBaseRecord(db, target, id, body, session.id);
      switch (result.status) {
        case "updated":
          return context.json(result.record);
        case "missing":
          return context.json({ error: "collection_not_found" }, 404);
        case "record_missing":
          return context.json({ error: "record_not_found" }, 404);
        case "invalid":
          return context.json({ error: "invalid_record" }, 400);
        case "conflict":
          return context.json({ error: "update_conflict" }, 409);
        case "unauthorized":
          context.header("WWW-Authenticate", "Bearer");
          return context.json({ error: "unauthorized" }, 401);
      }
    } catch {
      return context.json({ error: "update_unavailable" }, 503);
    }
  },
);

collectionRoutes.delete("/:collection/records/:id", async (context) => {
  context.header("Cache-Control", "no-store");
  const { DB: db } = context.env;
  const token = readBearerToken(context.req.header("Authorization"));
  try {
    const session = token ? await resolveAdminSession(db, token) : null;
    const result = session
      ? await deleteCollectionRecord(
          db,
          context.req.param("collection"),
          context.req.param("id"),
          session.id,
        )
      : "unauthorized";

    switch (result) {
      case "deleted":
        return context.body(null, 204);
      case "missing":
        return context.json({ error: "collection_not_found" }, 404);
      case "record_missing":
        return context.json({ error: "record_not_found" }, 404);
      case "conflict":
        return context.json({ error: "schema_conflict" }, 409);
      case "unauthorized":
        context.header("WWW-Authenticate", "Bearer");
        return context.json({ error: "unauthorized" }, 401);
    }
  } catch {
    return context.json({ error: "delete_unavailable" }, 503);
  }
});

collectionRoutes.post(
  "/:collection/records",
  bodyLimit({ maxSize: 8192 }),
  async (context) => {
    context.header("Cache-Control", "no-store");
    const collection = context.req.param("collection");
    const { DB: db, STACKWICK_SETUP_SECRET: secret } = context.env;
    const token = readBearerToken(context.req.header("Authorization"));

    try {
      const session = token ? await resolveAdminSession(db, token) : null;
      const isSetup =
        collection === "__admins" &&
        !!token &&
        !!secret &&
        matchesSetupSecret(token, secret);
      if (session && collection !== "__admins") {
        const applied = await readApplicationCollection(db, collection);
        if (!applied)
          return context.json({ error: "collection_not_found" }, 404);

        const body: unknown = await context.req.json().catch(() => null);
        let result: CreateRecordResult;
        if (applied.collection.kind === "auth") {
          const input = parseAccountCreateInput(body);
          if (!input)
            return context.json({ error: "invalid_credentials" }, 400);
          result = await createAuthAccount(db, applied, input, session.id);
        } else {
          result = await createBaseRecord(db, applied, body, session.id);
        }
        switch (result.status) {
          case "created":
            return context.json(result.record, 201);
          case "missing":
            return context.json({ error: "collection_not_found" }, 404);
          case "invalid":
            return context.json({ error: "invalid_record" }, 400);
          case "conflict":
            return context.json({ error: "create_conflict" }, 409);
          case "unauthorized":
            context.header("WWW-Authenticate", "Bearer");
            return context.json({ error: "unauthorized" }, 401);
        }
      }
      if (!session && !isSetup) {
        context.header("WWW-Authenticate", "Bearer");
        return context.json({ error: "unauthorized" }, 401);
      }

      const input = parseAdminCreateInput(
        await context.req.json().catch(() => null),
      );
      if ("field" in input)
        return context.json({ error: "invalid_credentials", ...input }, 400);

      const created = await createAdmin(
        db,
        input,
        session ? { sessionId: session.id } : { setup: true },
      );
      if (!created) return context.json({ error: "create_conflict" }, 409);
      const { fields, ...record } = created;
      return context.json(
        projectCollectionRecord(JSON.parse(fields), record),
        201,
      );
    } catch {
      return context.json({ error: "create_unavailable" }, 503);
    }
  },
);

collectionRoutes.post(
  "/:collection/auth-with-password",
  bodyLimit({ maxSize: 8192 }),
  async (context) => {
    context.header("Cache-Control", "no-store");
    const credentials = parseCredentials(
      await context.req.json().catch(() => null),
    );
    if ("field" in credentials)
      return context.json({ error: "invalid_credentials" }, 400);

    try {
      const session = await loginCollectionAccount(
        context.env.DB,
        context.req.param("collection"),
        credentials,
      );
      if (session === "collection_not_found")
        return context.json({ error: "collection_not_found" }, 404);
      if (!session) return context.json({ error: "invalid_credentials" }, 401);
      return context.json(session);
    } catch {
      return context.json({ error: "login_unavailable" }, 503);
    }
  },
);

collectionRoutes.get("/:collection/auth/me", async (context) => {
  context.header("Cache-Control", "no-store");
  const token = readBearerToken(context.req.header("Authorization"));
  try {
    const identity = await readCollectionIdentity(
      context.env.DB,
      context.req.param("collection"),
      token,
    );
    if (identity === "collection_not_found")
      return context.json({ error: identity }, 404);
    if (identity === "schema_conflict")
      return context.json({ error: identity }, 409);
    if (identity) return context.json(identity);
    context.header("WWW-Authenticate", "Bearer");
    return context.json({ error: "unauthorized" }, 401);
  } catch {
    return context.json({ error: "identity_unavailable" }, 503);
  }
});

collectionRoutes.post("/:collection/auth/logout", async (context) => {
  context.header("Cache-Control", "no-store");
  const token = readBearerToken(context.req.header("Authorization"));
  try {
    const result = await logoutCollectionSession(
      context.env.DB,
      context.req.param("collection"),
      token,
    );
    if (result === "collection_not_found")
      return context.json({ error: result }, 404);
    if (result === "revoked") return context.body(null, 204);
    context.header("WWW-Authenticate", "Bearer");
    return context.json({ error: "unauthorized" }, 401);
  } catch {
    return context.json({ error: "logout_unavailable" }, 503);
  }
});

export { collectionRoutes };

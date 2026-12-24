import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { parseCredentials } from "../auth/account-input";
import { readCollectionIdentity } from "../auth/accounts";
import { resolveAdminSession } from "../auth/admins";
import { readBearerToken } from "../auth/request-session";
import {
  loginCollectionAccount,
  logoutCollectionSession,
} from "../auth/sessions";
import { recordRoutes } from "../records/routes";
import {
  applyCollection,
  importCollectionSnapshot,
  updateCollection,
} from "../schema/apply-collection";
import {
  parseCollectionCreate,
  parseCollectionUpdate,
} from "../schema/collection-definition";
import {
  createSchemaSnapshot,
  parseCollectionSnapshotImport,
} from "../schema/snapshot";
import type { CollectionBindings } from "./bindings";
import { readCollectionCatalog } from "./catalog";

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
      if (catalog.collections[0]?.isSystem)
        return context.json({ error: "invalid_collection" }, 400);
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
          const rules =
            Object.keys(result.rules).length > 0 ? { rules: result.rules } : {};
          return context.json({
            collection: { ...definition, ...rules },
            revision: id,
          });
        }
        case "conflict":
          return context.json({ error: "schema_conflict" }, 409);
        case "invalid":
          return context.json({ error: "invalid_collection" }, 400);
        case "invalid_rule":
          return context.json(
            {
              error: "invalid_rule",
              offset: result.offset,
              message: result.message,
            },
            400,
          );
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

collectionRoutes.route("/", recordRoutes);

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

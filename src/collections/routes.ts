import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  type AdminCreateInput,
  type AdminCredentials,
  type AdminDatabase,
  createAdmin,
  loginAdmin,
  logoutAdmin,
  matchesSetupSecret,
  readAdminIdentity,
  resolveAdminSession,
} from "../auth/admins";
import { projectCollectionRecord } from "./record-projection";

export type CollectionBindings = {
  DB: AdminDatabase;
  STACKWICK_SETUP_SECRET?: string;
};

function readBearerToken(
  authorization: string | undefined,
): string | undefined {
  return /^Bearer ([^\s]+)$/i.exec(authorization ?? "")?.[1];
}

function parseAdminCredentials(body: unknown): AdminCredentials | null {
  if (
    typeof body !== "object" ||
    body === null ||
    !("email" in body) ||
    !("password" in body) ||
    Object.keys(body).length !== 2 ||
    typeof body.email !== "string" ||
    typeof body.password !== "string"
  ) {
    return null;
  }

  const email = body.email.trim().toLowerCase();
  const { password } = body;
  if (
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    [...password].length < 15 ||
    new TextEncoder().encode(password).length > 1024
  ) {
    return null;
  }
  return { email, password };
}

function parseAdminCreateInput(body: unknown): AdminCreateInput | null {
  if (typeof body !== "object" || body === null) return null;
  const { name, ...loginFields } =
    "name" in body ? body : { ...body, name: null };
  const credentials = parseAdminCredentials(loginFields);
  if (!credentials || (name !== null && typeof name !== "string")) return null;

  const trimmedName = name?.trim() ?? null;
  if (trimmedName === "") return null;
  return { ...credentials, name: trimmedName };
}

const collectionRoutes = new Hono<{ Bindings: CollectionBindings }>();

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
      if (!session && !isSetup) {
        context.header("WWW-Authenticate", "Bearer");
        return context.json({ error: "unauthorized" }, 401);
      }

      if (collection !== "__admins") {
        return context.json({ error: "collection_not_found" }, 404);
      }
      const input = parseAdminCreateInput(
        await context.req.json().catch(() => null),
      );
      if (!input) return context.json({ error: "invalid_credentials" }, 400);

      const created = await createAdmin(
        db,
        input,
        session ? { sessionId: session.id } : { setup: true },
      );
      if (!created) return context.json({ error: "create_conflict" }, 409);
      return context.json({ created: true }, 201);
    } catch {
      return context.json({ error: "create_unavailable" }, 503);
    }
  },
);

collectionRoutes.post(
  "/:collection/auth/login",
  bodyLimit({ maxSize: 8192 }),
  async (context) => {
    context.header("Cache-Control", "no-store");
    if (context.req.param("collection") !== "__admins") {
      return context.json({ error: "collection_not_found" }, 404);
    }
    const credentials = parseAdminCredentials(
      await context.req.json().catch(() => null),
    );
    if (!credentials)
      return context.json({ error: "invalid_credentials" }, 400);

    try {
      const session = await loginAdmin(context.env.DB, credentials);
      if (!session) return context.json({ error: "invalid_credentials" }, 401);
      return context.json(session);
    } catch {
      return context.json({ error: "login_unavailable" }, 503);
    }
  },
);

collectionRoutes.get("/:collection/auth/me", async (context) => {
  context.header("Cache-Control", "no-store");
  if (context.req.param("collection") !== "__admins") {
    return context.json({ error: "collection_not_found" }, 404);
  }

  const token = readBearerToken(context.req.header("Authorization"));
  try {
    const identity = token
      ? await readAdminIdentity(context.env.DB, token)
      : null;
    if (identity) {
      const { fields, ...record } = identity;
      return context.json(projectCollectionRecord(fields, record));
    }
    context.header("WWW-Authenticate", "Bearer");
    return context.json({ error: "unauthorized" }, 401);
  } catch {
    return context.json({ error: "identity_unavailable" }, 503);
  }
});

collectionRoutes.post("/:collection/auth/logout", async (context) => {
  context.header("Cache-Control", "no-store");
  if (context.req.param("collection") !== "__admins") {
    return context.json({ error: "collection_not_found" }, 404);
  }

  const token = readBearerToken(context.req.header("Authorization"));
  try {
    if (token && (await logoutAdmin(context.env.DB, token))) {
      return context.body(null, 204);
    }
    context.header("WWW-Authenticate", "Bearer");
    return context.json({ error: "unauthorized" }, 401);
  } catch {
    return context.json({ error: "logout_unavailable" }, 503);
  }
});

export { collectionRoutes };

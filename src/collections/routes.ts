import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  type AdminCredentials,
  type AdminDatabase,
  createAdmin,
  loginAdmin,
  matchesSetupSecret,
  resolveAdminSession,
} from "../auth/admins";

export type CollectionBindings = {
  DB: AdminDatabase;
  STACKWICK_SETUP_SECRET?: string;
};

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

const collectionRoutes = new Hono<{ Bindings: CollectionBindings }>();

collectionRoutes.post(
  "/:collection/records",
  bodyLimit({ maxSize: 8192 }),
  async (context) => {
    context.header("Cache-Control", "no-store");
    const collection = context.req.param("collection");
    const { DB: db, STACKWICK_SETUP_SECRET: secret } = context.env;
    const token = /^Bearer ([^\s]+)$/i.exec(
      context.req.header("Authorization") ?? "",
    )?.[1];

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
      const credentials = parseAdminCredentials(
        await context.req.json().catch(() => null),
      );
      if (!credentials)
        return context.json({ error: "invalid_credentials" }, 400);

      const created = await createAdmin(
        db,
        credentials,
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

export { collectionRoutes };

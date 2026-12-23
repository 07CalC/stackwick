import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  createFirstAdmin,
  type FirstAdminDatabase,
  matchesSetupSecret,
} from "./first-admin";

export type SetupBindings = {
  DB: FirstAdminDatabase;
  STACKWICK_SETUP_SECRET?: string;
};

const setupRoutes = new Hono<{ Bindings: SetupBindings }>();

setupRoutes.post("/admin", bodyLimit({ maxSize: 8192 }), async (context) => {
  context.header("Cache-Control", "no-store");
  const secret = context.env.STACKWICK_SETUP_SECRET;
  if (!secret) return context.json({ error: "setup_unavailable" }, 503);

  const token = /^Bearer ([^\s]+)$/i.exec(
    context.req.header("Authorization") ?? "",
  )?.[1];
  if (!token || !matchesSetupSecret(token, secret)) {
    context.header("WWW-Authenticate", "Bearer");
    return context.json({ error: "unauthorized" }, 401);
  }

  let body: unknown;
  try {
    body = await context.req.json();
  } catch {
    return context.json({ error: "invalid_credentials" }, 400);
  }
  if (
    typeof body !== "object" ||
    body === null ||
    !("email" in body) ||
    !("password" in body) ||
    Object.keys(body).length !== 2 ||
    typeof body.email !== "string" ||
    typeof body.password !== "string"
  ) {
    return context.json({ error: "invalid_credentials" }, 400);
  }

  const email = body.email.trim().toLowerCase();
  const { password } = body;
  if (
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    [...password].length < 15 ||
    new TextEncoder().encode(password).length > 1024
  ) {
    return context.json({ error: "invalid_credentials" }, 400);
  }

  try {
    const created = await createFirstAdmin(context.env.DB, { email, password });
    if (!created) return context.json({ error: "admin_already_exists" }, 409);
    return context.json({ created: true }, 201);
  } catch {
    return context.json({ error: "setup_unavailable" }, 503);
  }
});

export { setupRoutes };

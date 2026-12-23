import { Hono } from "hono";
import { type SetupBindings, setupRoutes } from "./auth/setup-routes";
import { bootstrapIsReady } from "./readiness/bootstrap";

const app = new Hono<{ Bindings: SetupBindings }>();

app.get("/api/health", (context) => {
  context.header("Cache-Control", "no-store");
  return context.json({ status: "ok" });
});

app.get("/ready", async (context) => {
  context.header("Cache-Control", "no-store");
  const ready = await bootstrapIsReady(context.env.DB);
  return context.json({ ready }, ready ? 200 : 503);
});

app.route("/api/setup", setupRoutes);

export default app;

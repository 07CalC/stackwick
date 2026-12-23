import { Hono } from "hono";
import type { CollectionBindings } from "./collections/bindings";
import { collectionRoutes } from "./collections/routes";
import { dashboardRoutes } from "./dashboard";
import { bootstrapIsReady } from "./readiness/bootstrap";

const app = new Hono<{ Bindings: CollectionBindings }>();

app.get("/api/health", (context) => {
  context.header("Cache-Control", "no-store");
  return context.json({ status: "ok" });
});

app.get("/ready", async (context) => {
  context.header("Cache-Control", "no-store");
  const ready = await bootstrapIsReady(context.env.DB);
  return context.json({ ready }, ready ? 200 : 503);
});

app.route("/api/collections", collectionRoutes);
app.route("/", dashboardRoutes);

export default app;

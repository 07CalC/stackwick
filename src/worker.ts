import { Hono } from "hono";
import type { CollectionBindings } from "./collections/bindings";
import { collectionRoutes } from "./collections/routes";
import { dashboardRoutes } from "./dashboard";
import { apiError, apiSuccess } from "./http/responses";
import { bootstrapIsReady } from "./readiness/bootstrap";

const app = new Hono<{ Bindings: CollectionBindings }>();
app.onError((_error, context) => apiError(context, "internal_error"));
app.notFound((context) => apiError(context, "not_found"));

app.get("/api/health", (context) => {
  context.header("Cache-Control", "no-store");
  return apiSuccess(context, { status: "ok" });
});

app.get("/ready", async (context) => {
  context.header("Cache-Control", "no-store");
  const ready = await bootstrapIsReady(context.env.DB);
  return ready
    ? apiSuccess(context, { ready })
    : apiError(context, "not_ready");
});

app.route("/api/collections", collectionRoutes);
app.route("/", dashboardRoutes);

export default app;

import { Hono } from "hono";
import {
  bootstrapIsReady,
  type ReadinessDatabase,
} from "./readiness/bootstrap";

const app = new Hono<{ Bindings: { DB: ReadinessDatabase } }>();

app.get("/api/health", (context) => {
  context.header("Cache-Control", "no-store");
  return context.json({ status: "ok" });
});

app.get("/ready", async (context) => {
  context.header("Cache-Control", "no-store");
  const ready = await bootstrapIsReady(context.env.DB);
  return context.json({ ready }, ready ? 200 : 503);
});

export default app;

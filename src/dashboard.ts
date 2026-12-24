import { Hono } from "hono";
import index from "../dashboard/build/index.html";

const dashboardRoutes = new Hono();

dashboardRoutes.get("/_", (context) => context.redirect("/_/", 308));

dashboardRoutes.get("/_/", (context) => {
  context.header("Cache-Control", "no-cache");
  context.header("X-Content-Type-Options", "nosniff");
  context.header("Referrer-Policy", "no-referrer");
  context.header(
    "Content-Security-Policy",
    "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  );
  return context.html(index);
});

export { dashboardRoutes };

import { Hono } from "hono";
import styles from "../dashboard/build/dashboard.css";
import script from "../dashboard/build/dashboard.js";
import index from "../dashboard/build/index.html";

const dashboardRoutes = new Hono();

dashboardRoutes.get("/_", (context) => context.redirect("/_/", 308));

dashboardRoutes.get("/_/", (context) => {
  context.header("Cache-Control", "no-cache");
  context.header("X-Content-Type-Options", "nosniff");
  context.header("Referrer-Policy", "no-referrer");
  context.header(
    "Content-Security-Policy",
    "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  );
  return context.html(index);
});

dashboardRoutes.get("/_/dashboard.js", (context) => {
  context.header("Content-Type", "text/javascript; charset=utf-8");
  context.header("X-Content-Type-Options", "nosniff");
  context.header("Cache-Control", "no-cache");
  return context.body(script);
});

dashboardRoutes.get("/_/dashboard.css", (context) => {
  context.header("Content-Type", "text/css; charset=utf-8");
  context.header("X-Content-Type-Options", "nosniff");
  context.header("Cache-Control", "no-cache");
  return context.body(styles);
});

export { dashboardRoutes };

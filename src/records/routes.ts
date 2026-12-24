import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  readBearerToken,
  resolveRequestSession,
} from "../auth/request-session";
import type { CollectionBindings } from "../collections/bindings";
import {
  type CollectionRequestContext,
  createCollectionRecord,
  deleteCollectionRecord,
  listCollectionRecords,
  type RecordApiError,
  type RecordApiResult,
  updateCollectionRecord,
  viewCollectionRecord,
} from "./api";
import { parseRecordPage } from "./pagination";

interface RecordRouteEnvironment {
  Bindings: CollectionBindings;
  Variables: {
    recordRequest: CollectionRequestContext | null;
  };
}

const recordRoutes = new Hono<RecordRouteEnvironment>();

recordRoutes.use("*", async (context, next) => {
  context.header("Cache-Control", "no-store");
  try {
    const authorization = context.req.header("Authorization");
    const token = readBearerToken(authorization);
    const session = token
      ? await resolveRequestSession(context.env.DB, token)
      : null;
    if (authorization !== undefined && !session) {
      context.header("WWW-Authenticate", "Bearer");
      return context.json({ error: "unauthorized" }, 401);
    }
    context.set("recordRequest", { db: context.env.DB, session });
  } catch {
    context.set("recordRequest", null);
  }
  await next();
});

function getRecordRequest(
  context: Context<RecordRouteEnvironment>,
): CollectionRequestContext {
  const request = context.get("recordRequest");
  if (!request) throw new Error("Record request context is unavailable");
  return request;
}

const errorStatus: Record<RecordApiError, 400 | 401 | 404 | 409> = {
  collection_not_found: 404,
  record_not_found: 404,
  invalid_record: 400,
  invalid_credentials: 400,
  invalid_pagination: 400,
  create_conflict: 409,
  update_conflict: 409,
  schema_conflict: 409,
  last_admin: 409,
  unauthorized: 401,
};

function respond<T>(
  context: Context<RecordRouteEnvironment>,
  result: RecordApiResult<T>,
) {
  if (result.status === "deleted") return context.body(null, 204);
  if (result.status === "error") {
    if (result.error === "unauthorized") {
      context.header("WWW-Authenticate", "Bearer");
    }
    return context.json({ error: result.error }, errorStatus[result.error]);
  }
  return context.json(result.value, result.created ? 201 : 200);
}

recordRoutes.get("/:collection/records", async (context) => {
  try {
    const page = parseRecordPage(
      context.req.query("page"),
      context.req.query("perPage"),
    );
    if (!page) {
      return respond(context, { status: "error", error: "invalid_pagination" });
    }
    const result = await listCollectionRecords(
      getRecordRequest(context),
      context.req.param("collection"),
      page,
    );
    return respond(context, result);
  } catch {
    return context.json({ error: "list_unavailable" }, 503);
  }
});

recordRoutes.get("/:collection/records/:id", async (context) => {
  try {
    const result = await viewCollectionRecord(
      getRecordRequest(context),
      context.req.param("collection"),
      context.req.param("id"),
    );
    return respond(context, result);
  } catch {
    return context.json({ error: "view_unavailable" }, 503);
  }
});

recordRoutes.post(
  "/:collection/records",
  bodyLimit({ maxSize: 8192 }),
  async (context) => {
    try {
      const body: unknown = await context.req.json().catch(() => null);
      const result = await createCollectionRecord(
        getRecordRequest(context),
        context.req.param("collection"),
        body,
      );
      return respond(context, result);
    } catch {
      return context.json({ error: "create_unavailable" }, 503);
    }
  },
);

recordRoutes.patch(
  "/:collection/records/:id",
  bodyLimit({ maxSize: 8192 }),
  async (context) => {
    try {
      const body: unknown = await context.req.json().catch(() => null);
      const result = await updateCollectionRecord(
        getRecordRequest(context),
        context.req.param("collection"),
        context.req.param("id"),
        body,
      );
      return respond(context, result);
    } catch {
      return context.json({ error: "update_unavailable" }, 503);
    }
  },
);

recordRoutes.delete("/:collection/records/:id", async (context) => {
  try {
    const result = await deleteCollectionRecord(
      getRecordRequest(context),
      context.req.param("collection"),
      context.req.param("id"),
    );
    return respond(context, result);
  } catch {
    return context.json({ error: "delete_unavailable" }, 503);
  }
});

export { recordRoutes };

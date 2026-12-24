import {
  parseAccountCreateInput,
  parseAccountUpdateInput,
} from "../auth/account-input";
import { createAuthAccount, updateAuthAccount } from "../auth/accounts";
import type { RequestSession } from "../auth/request-session";
import {
  type CompiledRecordRule,
  compileRecordOperationRule,
  type RecordOperation,
  resolveRecordPolicy,
} from "../authorization/record-rules";
import {
  readRecordCollectionWithRule,
  readWritableRecordCollection,
} from "../collections/catalog";
import type { CollectionSchemaDatabase } from "../schema/apply-collection";
import type { RecordPage } from "./pagination";
import type { RecordColumns } from "./projection";
import {
  type RecordList,
  viewCollectionRecord as readCollectionRecord,
  listCollectionRecords as readCollectionRecords,
} from "./read";
import {
  type CreateRecordResult,
  createBaseRecord,
  type DeleteRecordResult,
  deleteCollectionRecord as deleteRecord,
  type UpdateRecordResult,
  updateBaseRecord,
} from "./write";

export interface CollectionRequestContext {
  db: CollectionSchemaDatabase;
  session: RequestSession | null;
}

export type RecordApiError =
  | "collection_not_found"
  | "record_not_found"
  | "invalid_record"
  | "invalid_credentials"
  | "invalid_pagination"
  | "create_conflict"
  | "update_conflict"
  | "schema_conflict"
  | "unauthorized";

export type RecordApiResult<T> =
  | { status: "ok"; value: T; created?: boolean }
  | { status: "deleted" }
  | { status: "error"; error: RecordApiError };

export type CollectionRecord = RecordColumns & Record<string, unknown>;

function failure<T>(error: RecordApiError): RecordApiResult<T> {
  return { status: "error", error };
}

function authorize(
  request: CollectionRequestContext,
  collectionName: string,
  operation: RecordOperation,
): CompiledRecordRule | null {
  const decision = compileRecordOperationRule({
    session: request.session,
    collection: { name: collectionName },
    operation,
  });
  return decision.allowed ? decision.predicate : null;
}

export async function createCollectionRecord(
  request: CollectionRequestContext,
  collectionName: string,
  body: unknown,
): Promise<RecordApiResult<CollectionRecord>> {
  const target = await readRecordCollectionWithRule(
    request.db,
    collectionName,
    "create",
  );
  if (!target)
    return failure(
      authorize(request, collectionName, "create")
        ? "collection_not_found"
        : "unauthorized",
    );
  const policy = resolveRecordPolicy(request.session, target);
  if (!policy) return failure("unauthorized");
  const { gate, filter } = policy;
  const rule = {
    sql: `(${gate.sql}) AND (${filter.sql})`,
    bindings: [...gate.bindings, ...filter.bindings],
  };

  let result: CreateRecordResult;
  if (target.kind === "auth") {
    const input = parseAccountCreateInput(body);
    if (!input) return failure("invalid_credentials");
    result = await createAuthAccount(request.db, target, input, rule);
  } else {
    result = await createBaseRecord(request.db, target, body, rule);
  }
  switch (result.status) {
    case "created":
      return { status: "ok", value: result.record, created: true };
    case "missing":
      return failure("collection_not_found");
    case "invalid":
      return failure("invalid_record");
    case "conflict":
      return failure("create_conflict");
    case "unauthorized":
      return failure("unauthorized");
  }
}

export async function listCollectionRecords(
  request: CollectionRequestContext,
  collectionName: string,
  page: RecordPage,
): Promise<RecordApiResult<RecordList>> {
  const target = await readRecordCollectionWithRule(
    request.db,
    collectionName,
    "list",
  );
  if (!target)
    return failure(
      authorize(request, collectionName, "list")
        ? "collection_not_found"
        : "unauthorized",
    );
  const rule = resolveRecordPolicy(request.session, target);
  if (!rule) return failure("unauthorized");

  const result = await readCollectionRecords(request.db, target, page, rule);
  if (result === "schema_conflict") return failure("schema_conflict");
  if (result === "unauthorized") return failure("unauthorized");
  return { status: "ok", value: result };
}

export async function viewCollectionRecord(
  request: CollectionRequestContext,
  collectionName: string,
  id: string,
): Promise<RecordApiResult<CollectionRecord>> {
  const target = await readRecordCollectionWithRule(
    request.db,
    collectionName,
    "view",
  );
  if (!target)
    return failure(
      authorize(request, collectionName, "view")
        ? "collection_not_found"
        : "unauthorized",
    );
  const rule = resolveRecordPolicy(request.session, target);
  if (!rule) return failure("unauthorized");

  const result = await readCollectionRecord(request.db, target, id, rule);
  if (result === "schema_conflict") return failure("schema_conflict");
  if (result === "unauthorized") return failure("unauthorized");
  if (result === "record_not_found") return failure("record_not_found");
  return { status: "ok", value: result };
}

export async function updateCollectionRecord(
  request: CollectionRequestContext,
  collectionName: string,
  id: string,
  body: unknown,
): Promise<RecordApiResult<CollectionRecord>> {
  const rule = authorize(request, collectionName, "update");
  if (!rule) return failure("unauthorized");
  const target = await readWritableRecordCollection(request.db, collectionName);
  if (!target) return failure("collection_not_found");

  let result: UpdateRecordResult;
  if (target.kind === "auth") {
    const input = parseAccountUpdateInput(body);
    result = input
      ? await updateAuthAccount(request.db, target, id, input, rule)
      : { status: "invalid" };
  } else {
    result = await updateBaseRecord(request.db, target, id, body, rule);
  }
  switch (result.status) {
    case "updated":
      return { status: "ok", value: result.record };
    case "missing":
      return failure("collection_not_found");
    case "record_missing":
      return failure("record_not_found");
    case "invalid":
      return failure("invalid_record");
    case "conflict":
      return failure("update_conflict");
    case "unauthorized":
      return failure("unauthorized");
  }
}

export async function deleteCollectionRecord(
  request: CollectionRequestContext,
  collectionName: string,
  id: string,
): Promise<RecordApiResult<CollectionRecord>> {
  const rule = authorize(request, collectionName, "delete");
  if (!rule) return failure("unauthorized");
  const target = await readWritableRecordCollection(request.db, collectionName);
  if (!target) return failure("collection_not_found");

  const result: DeleteRecordResult = await deleteRecord(
    request.db,
    target,
    id,
    rule,
  );
  switch (result) {
    case "deleted":
      return { status: "deleted" };
    case "missing":
      return failure("collection_not_found");
    case "record_missing":
      return failure("record_not_found");
    case "conflict":
      return failure("schema_conflict");
    case "unauthorized":
      return failure("unauthorized");
  }
}

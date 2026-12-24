import { liveAdminSessions } from "../auth/admins";
import type { RequestSession } from "../auth/request-session";
import { liveSessionConditionsSql } from "../auth/sessions";
import { isCatalogTableName } from "../schema/collection-definition";
import { decodeReadRule } from "./read-rule-storage";

export type RecordOperation = "list" | "view" | "create" | "update" | "delete";

export interface CompiledRecordRule {
  sql: string;
  bindings: readonly (string | number | null)[];
}

export interface RecordReadPolicy {
  gate: CompiledRecordRule;
  filter: CompiledRecordRule;
}

const allow: CompiledRecordRule = { sql: "1", bindings: [] };

export function resolveReadPolicy(
  session: RequestSession | null,
  target: { isSystem: boolean; rule: string | null },
): RecordReadPolicy | null {
  const admin = liveAdminPredicate(session);
  if (admin) return { gate: admin, filter: allow };
  if (target.isSystem || target.rule === null) return null;
  const rule = decodeReadRule(target.rule);
  const bindings = rule.bindings.map((binding) => {
    if (binding.kind === "literal") {
      const { value } = binding;
      if (
        value === null ||
        typeof value === "string" ||
        (typeof value === "number" && Number.isFinite(value))
      )
        return value;
    } else if (binding.kind === "auth") {
      switch (binding.field) {
        case "id":
          return session?.recordId ?? null;
        case "collection":
          return session?.collectionName ?? null;
        case "is_admin":
          return 0;
      }
    }
    throw new Error("Unsupported stored read rule binding");
  });
  let gate = allow;
  if (session) {
    const { collectionName, recordId, id, isSystem } = session;
    if (!isCatalogTableName(collectionName, isSystem))
      throw new Error("Invalid auth collection");
    gate = {
      sql: `EXISTS (SELECT 1 FROM __sessions AS sessions
        JOIN "${collectionName}" AS account ON account.id = sessions.record_id
        JOIN __collections AS catalog ON catalog.name = sessions.collection_name
        WHERE sessions.id = ? AND sessions.collection_name = ? AND sessions.record_id = ?
          AND catalog.kind = 'auth' AND catalog.is_system = ? AND ${liveSessionConditionsSql})`,
      bindings: [id, collectionName, recordId, Number(isSystem)],
    };
  }
  return { gate, filter: { sql: rule.sql, bindings } };
}

export interface RecordRuleDecision {
  allowed: boolean;
  predicate: CompiledRecordRule;
}

export interface RecordRuleContext {
  session: RequestSession | null;
  collection: { name: string };
  operation: RecordOperation;
}

function liveAdminPredicate(
  session: RequestSession | null,
): CompiledRecordRule | null {
  if (session?.collectionName !== "__admins" || session.isSystem !== true)
    return null;
  return {
    sql: `EXISTS (${liveAdminSessions} AND sessions.id = ?)`,
    bindings: [session.id],
  };
}

export function compileRecordOperationRule({
  session,
}: RecordRuleContext): RecordRuleDecision {
  // Record mutations still require a live admin session.
  const predicate = liveAdminPredicate(session);
  return predicate
    ? { allowed: true, predicate }
    : { allowed: false, predicate: { sql: "0", bindings: [] } };
}

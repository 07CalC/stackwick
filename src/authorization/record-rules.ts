import { liveAdminSessions } from "../auth/admins";
import type { RequestSession } from "../auth/request-session";

export type RecordOperation = "list" | "view" | "create" | "update" | "delete";

export interface CompiledRecordRule {
  sql: string;
  bindings: readonly (string | number | null)[];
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

export function compileRecordOperationRule({
  session,
}: RecordRuleContext): RecordRuleDecision {
  // Placeholder until collection rules are stored and compiled to SQL.
  // Preserve the current admin-only record access rule.
  if (session?.collectionName !== "__admins" || session.isSystem !== true) {
    return {
      allowed: false,
      predicate: { sql: "0", bindings: [] },
    };
  }
  return {
    allowed: true,
    predicate: {
      sql: `EXISTS (${liveAdminSessions} AND sessions.id = ?)`,
      bindings: [session.id],
    },
  };
}

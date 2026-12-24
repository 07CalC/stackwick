import type { CompiledApiRule } from "./api-rule-compiler";

export const editableRuleColumns = {
  list: "list_rule",
  view: "view_rule",
  create: "create_rule",
  update: "update_rule",
  delete: "delete_rule",
} as const;
export const editableRuleOperations = [
  "list",
  "view",
  "create",
  "update",
  "delete",
] as const;
export type EditableRuleOperation = (typeof editableRuleOperations)[number];
export type RuleSources = Partial<Record<EditableRuleOperation, string>>;
export type RuleEdits = Partial<Record<EditableRuleOperation, string | null>>;

export function decodeStoredRule(raw: string): CompiledApiRule {
  const { source, compiled } = JSON.parse(raw);
  if (
    typeof source !== "string" ||
    compiled?.compilerVersion !== 1 ||
    typeof compiled.sql !== "string" ||
    !compiled.sql ||
    !Array.isArray(compiled.bindings) ||
    !Array.isArray(compiled.dependencies)
  ) {
    throw new Error("Unsupported stored API rule");
  }
  return compiled;
}

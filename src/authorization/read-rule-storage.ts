import type { CompiledApiRule } from "./api-rule-compiler";

export const readRuleColumns = {
  list: "list_rule",
  view: "view_rule",
} as const;
export type ReadOperation = keyof typeof readRuleColumns;
export type ReadRuleSources = Partial<Record<ReadOperation, string>>;
export type ReadRuleEdits = Partial<Record<ReadOperation, string | null>>;

export function decodeReadRule(raw: string): CompiledApiRule {
  const { source, compiled } = JSON.parse(raw);
  if (
    typeof source !== "string" ||
    compiled?.compilerVersion !== 1 ||
    typeof compiled.sql !== "string" ||
    !compiled.sql ||
    !Array.isArray(compiled.bindings) ||
    !Array.isArray(compiled.dependencies)
  ) {
    throw new Error("Unsupported stored read rule");
  }
  return compiled;
}

import type { RequestSession } from "../auth/request-session";
import { resolveRecordPolicy } from "../authorization/record-rules";
import type { CollectionSchemaDatabase } from "../schema/apply-collection";
import {
  type FieldDefinition,
  isCatalogTableName,
} from "../schema/collection-definition";
import { currentSchemaRevisionSql } from "../schema/revision";
import type { InputIssue } from "../validation";
import type { RecordFieldValue } from "./values";

interface RelationChecks {
  fields: string[];
  guard: string;
  select: string;
  input: [string];
}

export async function prepareRelationChecks(
  db: CollectionSchemaDatabase,
  fields: readonly FieldDefinition[],
  changes: ReadonlyMap<string, RecordFieldValue[1]>,
  revision: string,
  session: RequestSession | null,
): Promise<RelationChecks | "conflict" | null> {
  const references = fields.flatMap((field) => {
    const id = changes.get(field.name);
    return field.type === "relation" && typeof id === "string"
      ? [{ field, id }]
      : [];
  });
  if (references.length === 0) return null;

  const { results } = await db
    .prepare(`
      SELECT name, kind, view_rule, ${currentSchemaRevisionSql} AS revision
      FROM __collections
      WHERE is_system = 0 AND name IN (SELECT value FROM json_each(?))
    `)
    .bind(
      JSON.stringify([...new Set(references.map(({ field }) => field.target))]),
    )
    .all<{
      name: string;
      kind: "base" | "auth";
      view_rule: string | null;
      revision: string;
    }>();
  if (results.some((target) => target.revision !== revision)) return "conflict";
  const targets = new Map(results.map((target) => [target.name, target]));
  const bindings: (string | number | null)[] = [];

  function bind(value: string | number | null): string {
    const index = bindings.push(value) - 1;
    return `json_extract((SELECT bindings FROM __relation_input), '$[${index}]')`;
  }

  const predicates = references.map(({ field, id }) => {
    const target = targets.get(field.target);
    if (!target || !isCatalogTableName(target.name, false)) return "0";
    const policy = resolveRecordPolicy(
      session,
      {
        name: target.name,
        kind: target.kind,
        isSystem: false,
        rule: target.view_rule,
      },
      "view",
    );
    if (!policy) return "0";
    // Rule SQL contains only validated identifiers, SQL operators, and
    // positional placeholders. Pack their values to stay within D1's bind limit.
    const packed = ({ sql, bindings }: typeof policy.gate) => {
      let index = 0;
      const predicate = sql.replace(/\?/g, () => bind(bindings[index++]));
      if (index !== bindings.length)
        throw new Error("Invalid relation rule bindings");
      return predicate;
    };
    return `EXISTS (
      SELECT 1 FROM "${target.name}" AS rule_record
      WHERE rule_record.id = ${bind(id)} AND (${packed(policy.gate)}) AND (${packed(policy.filter)})
    )`;
  });
  return {
    fields: references.map(({ field }) => field.name),
    guard: `AND (${predicates.join(") AND (")})`,
    select: predicates
      .map((predicate, index) => `(${predicate}) AS relation_${index}`)
      .join(", "),
    input: [JSON.stringify(bindings)],
  };
}

export const relationInputSql = ", __relation_input(bindings) AS (VALUES (?))";

export function relationIssues(
  checks: RelationChecks | null,
  result: { results: unknown[] } | undefined,
): InputIssue[] {
  const row = result?.results[0] as Record<string, number> | undefined;
  if (!checks || !row) return [];
  return checks.fields.flatMap((field, index) =>
    row[`relation_${index}`]
      ? []
      : [
          {
            field,
            code: "invalid_reference",
            message: `${field.charAt(0).toUpperCase()}${field.slice(1)} must reference an available record.`,
          },
        ],
  );
}

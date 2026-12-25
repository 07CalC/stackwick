import {
  type CollectionRules,
  type RuleOperation,
  ruleOperations,
} from "./api";
import { IssueList, type SchemaIssue } from "./schema-fields";

const operationLabels: Record<RuleOperation, string> = {
  list: "List",
  view: "View",
  create: "Create",
  update: "Update",
  delete: "Delete",
};

export function CollectionRulesEditor({
  rules,
  issues,
  onChange,
}: {
  rules: CollectionRules;
  issues: SchemaIssue[];
  onChange?: (operation: RuleOperation, source: string) => void;
}) {
  return (
    <section className="schema-group" aria-label="API rules">
      <p className="muted">
        An unset rule requires a superuser. Use <code>true</code> or{" "}
        <code>false</code> to explicitly allow or deny an operation for other
        callers.
      </p>
      {ruleOperations.map((operation) => {
        const source = rules[operation] ?? "";
        const errors = issues.filter(
          ({ field }) => field === `rules.${operation}`,
        );
        const id = `rule-${operation}`;
        return (
          <div className="record-input" key={operation}>
            <label htmlFor={id}>{operationLabels[operation]} rule</label>
            <p className="muted" id={`${id}-state`}>
              {source.trim() ? "Rule set" : "Unset"}
            </p>
            <textarea
              id={id}
              className="rule-source"
              spellCheck={false}
              rows={3}
              readOnly={!onChange}
              aria-invalid={errors.length > 0 || undefined}
              aria-describedby={
                errors.length ? `${id}-state ${id}-issues` : `${id}-state`
              }
              value={source}
              onChange={(event) => onChange?.(operation, event.target.value)}
            />
            {errors.length > 0 && (
              <div id={`${id}-issues`}>
                <IssueList
                  issues={errors.map((issue) => ({
                    ...issue,
                    message:
                      issue.offset === undefined
                        ? issue.message
                        : `${issue.message} (character ${issue.offset + 1})`,
                  }))}
                />
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}

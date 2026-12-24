import { compileApiRule } from "../src/authorization/api-rule-compiler.ts";

const field = (name, type, hidden = false) => ({
  name,
  type,
  required: false,
  hidden,
});
const collection = (name, fields, kind = "base", isSystem = false) => ({
  name,
  kind,
  isSystem,
  fields,
});

const notes = collection("notes", [field("project_id", "text")]);
const members = collection("project_members", [
  field("project_id", "text"),
  field("user_id", "text"),
]);
const context = {
  operation: "list",
  collection: "notes",
  catalog: [notes, members],
};

const source = `@auth.collection = "users" &&
    exists(project_members, project_members.project_id = @record.project_id &&
      project_members.user_id = @auth.id) &&
      empty(notes)`;

const compiled = compileApiRule(source, context);

console.log(source);
console.log(compiled);

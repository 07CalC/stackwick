import { execFile } from "node:child_process";
import { parseArgs, promisify } from "node:util";
import { compileApiRule } from "../src/authorization/api-rule-compiler.ts";

const { values } = parseArgs({
  options: {
    local: { type: "boolean" },
    remote: { type: "boolean" },
    config: { type: "string" },
    "persist-to": { type: "string" },
  },
});
if (
  !!values.local === !!values.remote ||
  (values.remote && values["persist-to"])
) {
  throw new Error(
    "Choose exactly one of --local or --remote; --persist-to is local only",
  );
}

const collection = "__admins";
const catalog = [
  { name: collection, kind: "auth", isSystem: true, fields: [] },
];
const adminOnly = "@auth.is_admin = true";
const sources = {
  list: adminOnly,
  view: adminOnly,
  create: `${adminOnly} || empty(__admins)`,
  update: adminOnly,
  delete: adminOnly,
};

// Wrangler's --command has no parameter interface. Only serialize the fixed,
// compiler-owned policies here; no input from the CLI is interpolated into SQL.
const rules = Object.entries(sources).map(([operation, source]) => {
  const compiled = compileApiRule(source, { operation, collection, catalog });
  const json = JSON.stringify({ source, compiled });
  return [`${operation}_rule`, `'${json.replaceAll("'", "''")}'`];
});
const assignments = rules.map(([column, value]) => `${column} = ${value}`);
const unset = rules.map(([column]) => `${column} IS NULL`);
const sql = `UPDATE __collections SET ${assignments.join(", ")}
  WHERE name = '__admins' AND kind = 'auth' AND is_system = 1
    AND ((${unset.join(" AND ")}) OR (${assignments.join(" AND ")}))
  RETURNING name`;

const args = [
  "d1",
  "execute",
  "DB",
  values.local ? "--local" : "--remote",
  "--json",
  "--command",
  sql,
];
if (values.config) args.push("--config", values.config);
if (values["persist-to"]) args.push("--persist-to", values["persist-to"]);

const run = promisify(execFile);
const { stdout } = await run("wrangler", args);
const [result] = JSON.parse(stdout);
if (!result?.success || result.results?.[0]?.name !== collection) {
  throw new Error(
    "The system admin collection is missing or its existing rules differ from the bootstrap policy",
  );
}
console.log("System admin rules are seeded.");

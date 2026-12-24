import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { compileApiRule } from "../src/authorization/api-rule-compiler.ts";

test("upgrading the catalog preserves collections and stores operation rules independently", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const migrations = new URL("../migrations/", import.meta.url);
  const apply = (name) =>
    db.exec(readFileSync(new URL(name, migrations), "utf8"));
  for (const name of readdirSync(migrations).sort()) {
    if (/^000[1-6]_.*\.sql$/.test(name)) apply(name);
  }
  db.exec("INSERT INTO __collections (name, kind) VALUES ('notes', 'base')");

  apply("0007_collection_rules.sql");

  const select = db.prepare(`
    SELECT list_rule, view_rule, create_rule, update_rule, delete_rule
    FROM __collections WHERE name = ?
  `);
  for (const name of ["__admins", "notes"]) {
    assert.deepEqual(Object.values(select.get(name)), Array(5).fill(null));
  }

  const catalog = [
    { name: "notes", kind: "base", isSystem: false, fields: [] },
  ];
  const stored = (source, operation) =>
    JSON.stringify({
      source,
      compiled: compileApiRule(source, {
        operation,
        collection: "notes",
        catalog,
      }),
    });
  const setList = db.prepare(
    "UPDATE __collections SET list_rule = ? WHERE name = 'notes'",
  );
  const setView = db.prepare(
    "UPDATE __collections SET view_rule = ? WHERE name = 'notes'",
  );
  const list = stored("false", "list");
  const view = stored("@auth.id is not null", "view");
  setList.run(list);
  setView.run(view);
  assert.deepEqual(Object.values(select.get("notes")), [
    list,
    view,
    null,
    null,
    null,
  ]);
  assert.throws(() => setView.run("[]"), /CHECK constraint failed/);
  assert.throws(() => setView.run("invalid JSON"), /malformed JSON/);
  assert.equal(select.get("notes").view_rule, view);
  setView.run(null);
  assert.deepEqual(Object.values(select.get("notes")), [
    list,
    null,
    null,
    null,
    null,
  ]);
});

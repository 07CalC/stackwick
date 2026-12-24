import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { compileApiRule } from "../src/authorization/api-rule-compiler.ts";

const run = promisify(execFile);

test("the deployment seed installs only the fixed admin rules and can be rerun", async (t) => {
  const persist = await mkdtemp(join(tmpdir(), "stackwick-rule-seed-"));
  t.after(() => rm(persist, { recursive: true, force: true }));
  const target = ["--local", "--persist-to", persist];
  const execute = async (sql) => {
    const { stdout } = await run("wrangler", [
      "d1",
      "execute",
      "DB",
      ...target,
      "--json",
      "--command",
      sql,
    ]);
    return JSON.parse(stdout)[0].results;
  };
  await run("wrangler", ["d1", "migrations", "apply", "DB", ...target]);
  await execute(
    "INSERT INTO __collections (name, kind) VALUES ('notes', 'base')",
  );

  const read = () =>
    execute(`SELECT name, list_rule, view_rule, create_rule, update_rule, delete_rule
    FROM __collections ORDER BY name`);
  const before = await read();
  assert.equal(before[0].create_rule, null);
  const seed = () =>
    run(process.execPath, ["scripts/seed-system-rules.mjs", ...target]);
  await seed();

  const [admins, notes] = await read();
  assert.deepEqual(notes, before[1]);
  const collection = "__admins";
  const catalog = [
    { name: collection, kind: "auth", isSystem: true, fields: [] },
  ];
  for (const operation of ["list", "view", "create", "update", "delete"]) {
    const source =
      operation === "create"
        ? "@auth.is_admin = true || empty(__admins)"
        : "@auth.is_admin = true";
    assert.deepEqual(JSON.parse(admins[`${operation}_rule`]), {
      source,
      compiled: compileApiRule(source, { operation, collection, catalog }),
    });
  }
  assert.deepEqual(await execute("SELECT count(*) AS count FROM __admins"), [
    { count: 0 },
  ]);
  await seed();
  assert.deepEqual(await read(), [admins, notes]);
  for (const sql of [
    "UPDATE __collections SET fields = '[]' WHERE name = '__admins'",
    "UPDATE __collections SET view_rule = NULL WHERE name = '__admins'",
    "UPDATE __collections SET is_system = 0 WHERE name = '__admins'",
    "DELETE FROM __collections WHERE name = '__admins'",
    "REPLACE INTO __collections (name, kind) VALUES ('__admins', 'base')",
    "UPDATE OR REPLACE __collections SET name = '__admins' WHERE name = 'notes'",
  ]) {
    await assert.rejects(
      () => execute(sql),
      (error) => {
        assert.match(
          `${error.stdout}\n${error.stderr}`,
          /System collection metadata is read-only/,
        );
        return true;
      },
    );
  }
  assert.deepEqual(await read(), [admins, notes]);
});

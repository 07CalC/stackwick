import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { unstable_startWorker } from "wrangler";

const run = promisify(execFile);

function startLocalWorker(persist = false) {
  return unstable_startWorker({
    config: "wrangler.jsonc",
    dev: { persist, server: { port: 0 }, inspector: { port: 0 } },
  });
}

function applyLocalMigrations(persist, config = "wrangler.jsonc") {
  return run("wrangler", [
    "d1",
    "migrations",
    "apply",
    "DB",
    "--local",
    "--persist-to",
    persist,
    "--config",
    config,
  ]);
}

test("liveness succeeds before D1 bootstrap", async (t) => {
  const worker = await startLocalWorker();
  t.after(() => worker.dispose());

  const origin = await worker.url;
  const health = await worker.fetch(new URL("/api/health", origin));
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: "ok" });

  const readiness = await worker.fetch(new URL("/ready", origin));
  assert.equal(readiness.status, 503);
});

test("readiness requires an explicitly bootstrapped D1 database", async (t) => {
  const persist = await mkdtemp(join(tmpdir(), "stackwick-d1-"));
  t.after(() => rm(persist, { recursive: true, force: true }));

  async function checkReadiness(status, body) {
    const worker = await startLocalWorker(persist);
    try {
      const response = await worker.fetch(new URL("/ready", await worker.url));
      assert.equal(response.status, status);
      assert.deepEqual(await response.json(), body);
    } finally {
      await worker.dispose();
    }
  }

  await checkReadiness(503, { ready: false });
  await applyLocalMigrations(persist);
  await checkReadiness(200, { ready: true });
});

test("upgrading an existing bootstrap installs the catalog and session schema", async (t) => {
  const fixture = await mkdtemp(join(tmpdir(), "stackwick-upgrade-"));
  t.after(() => rm(fixture, { recursive: true, force: true }));
  const persist = join(fixture, "state");
  const originalConfig = join(fixture, "wrangler.jsonc");
  await mkdir(join(fixture, "migrations"));
  await copyFile("wrangler.jsonc", originalConfig);
  await copyFile(
    "migrations/0001_bootstrap.sql",
    join(fixture, "migrations", "0001_bootstrap.sql"),
  );
  await applyLocalMigrations(persist, originalConfig);

  const worker = await startLocalWorker(persist);
  try {
    const readiness = await worker.fetch(new URL("/ready", await worker.url));
    assert.equal(readiness.status, 503);
  } finally {
    await worker.dispose();
  }

  await applyLocalMigrations(persist);
  const { stdout } = await run("wrangler", [
    "d1",
    "execute",
    "DB",
    "--local",
    "--persist-to",
    persist,
    "--json",
    "--command",
    `SELECT fields, indexes,
       (SELECT count(*) FROM __admins) AS admins,
       (SELECT count(*) FROM __sessions) AS sessions,
       (SELECT group_concat(name, ',') FROM pragma_index_info('idx_sessions_principal')) AS principal_index,
       (SELECT name FROM pragma_index_info('idx_sessions_expiry')) AS expiry_index
     FROM __collections WHERE name = '__admins' AND kind = 'auth' AND is_system = 1`,
  ]);
  assert.deepEqual(JSON.parse(stdout)[0].results, [
    {
      fields: '[{"name":"email","type":"text","required":true,"unique":true}]',
      indexes: "[]",
      admins: 0,
      sessions: 0,
      principal_index: "collection_name,record_id",
      expiry_index: "expires_at",
    },
  ]);
});

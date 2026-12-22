import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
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
  await run("wrangler", [
    "d1",
    "migrations",
    "apply",
    "DB",
    "--local",
    "--persist-to",
    persist,
  ]);
  await checkReadiness(200, { ready: true });
});

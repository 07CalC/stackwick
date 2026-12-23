import assert from "node:assert/strict";
import { test } from "node:test";
import {
  compileBaseCollection,
  parseBaseCollectionCreate,
} from "../src/schema/base-collection.ts";

const request = {
  id: "create-tasks",
  parentRevision: "root",
  name: "tasks",
  kind: "base",
  fields: [
    { name: "title", type: "text", required: true },
    { name: "done", type: "boolean", public: true },
    { name: "priority", type: "integer" },
    { name: "weight", type: "real" },
  ],
  indexes: [{ name: "idx_tasks_title", fields: ["title"], unique: true }],
};

test("base collection definitions compile deterministically to typed DDL", () => {
  const collection = parseBaseCollectionCreate(request);
  assert.ok(collection);
  assert.deepEqual(compileBaseCollection(collection), [
    'CREATE TABLE "tasks" ("id" TEXT PRIMARY KEY NOT NULL, "created_at" TEXT NOT NULL, "updated_at" TEXT NOT NULL, "title" TEXT NOT NULL, "done" INTEGER CHECK ("done" IN (0, 1)), "priority" INTEGER, "weight" REAL) STRICT',
    'CREATE UNIQUE INDEX "idx_tasks_title" ON "tasks" ("title")',
  ]);
  assert.deepEqual(collection.fields[0], {
    name: "title",
    type: "text",
    required: true,
    public: false,
  });
});

test("collection definitions reject reserved names, invalid fields, and invalid indexes", () => {
  for (const input of [
    { ...request, id: "root" },
    { ...request, name: "__admins" },
    { ...request, name: "d1_migrations" },
    { ...request, fields: [{ name: "id", type: "text" }] },
    { ...request, fields: [{ name: "title", type: "toString" }] },
    { ...request, fields: [{ name: "title", type: "text", public: "true" }] },
    { ...request, indexes: [{ name: "idx_tasks_extra", fields: ["missing"] }] },
    {
      ...request,
      indexes: [{ name: "idx_tasks_extra", fields: ["title", "title"] }],
    },
  ]) {
    assert.equal(parseBaseCollectionCreate(input), null);
  }
});

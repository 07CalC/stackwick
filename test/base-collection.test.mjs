import assert from "node:assert/strict";
import { test } from "node:test";
import {
  compileBaseCollection,
  compileBaseCollectionUpdate,
  parseBaseCollectionCreate,
  parseBaseCollectionUpdate,
} from "../src/schema/base-collection.ts";

const request = {
  id: "create-tasks",
  parentRevision: "root",
  name: "tasks",
  kind: "base",
  fields: [
    { name: "title", type: "text", required: true },
    { name: "done", type: "boolean", hidden: false },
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
    hidden: false,
  });
});

test("collection definitions reject reserved names, invalid fields, and invalid indexes", () => {
  for (const input of [
    { ...request, id: "root" },
    { ...request, name: "__admins" },
    { ...request, name: "d1_migrations" },
    { ...request, fields: [{ name: "id", type: "text" }] },
    { ...request, fields: [{ name: "title", type: "toString" }] },
    { ...request, fields: [{ name: "title", type: "text", hidden: "true" }] },
    { ...request, fields: [{ name: "title", type: "text", public: true }] },
    { ...request, indexes: [{ name: "idx_tasks_extra", fields: ["missing"] }] },
    {
      ...request,
      indexes: [{ name: "idx_tasks_extra", fields: ["title", "title"] }],
    },
  ]) {
    assert.equal(parseBaseCollectionCreate(input), null);
  }
});

test("editing field visibility changes only the catalog definition", () => {
  const current = parseBaseCollectionCreate(request);
  assert.ok(current);
  const desired = {
    ...current,
    fields: current.fields.map((field) =>
      field.name === "title" ? { ...field, hidden: true } : field,
    ),
  };
  const update = compileBaseCollectionUpdate(current, desired);
  assert.deepEqual(update?.statements, []);
  assert.deepEqual(update?.collection.fields, desired.fields);
  assert.equal(compileBaseCollectionUpdate(current, desired, "snapshot"), null);
});

test("schema updates derive only compatible additions from the full definition", () => {
  const current = parseBaseCollectionCreate(request);
  const details = { name: "details", type: "text", hidden: false };
  const detailsIndex = { name: "idx_tasks_details", fields: ["details"] };
  const update = {
    id: "update-tasks",
    parentRevision: request.id,
    fields: [...request.fields, details],
    indexes: [...request.indexes, detailsIndex],
  };
  const desired = parseBaseCollectionUpdate("tasks", update);
  assert.ok(current);
  assert.ok(desired);
  const delta = compileBaseCollectionUpdate(current, desired.schema);
  assert.deepEqual(delta?.statements, [
    'ALTER TABLE "tasks" ADD COLUMN "details" TEXT',
    'CREATE INDEX "idx_tasks_details" ON "tasks" ("details")',
  ]);
  assert.deepEqual(
    delta?.collection.fields.slice(0, current.fields.length),
    current.fields,
  );

  for (const definition of [
    { ...update, fields: [...request.fields, { ...details, required: true }] },
    {
      ...update,
      fields: [
        { ...request.fields[0], type: "integer" },
        ...request.fields.slice(1),
        details,
      ],
    },
    { ...update, fields: [...request.fields.slice(0, -1), details] },
    { ...update, indexes: [detailsIndex] },
    {
      ...update,
      indexes: [{ ...request.indexes[0], unique: false }, detailsIndex],
    },
    { ...update, fields: request.fields, indexes: request.indexes },
  ]) {
    const incompatible = parseBaseCollectionUpdate("tasks", definition);
    assert.ok(incompatible);
    assert.equal(
      compileBaseCollectionUpdate(current, incompatible.schema),
      null,
    );
  }
});

test("snapshot changes preserve unmentioned fields and indexes", () => {
  const current = parseBaseCollectionCreate(request);
  const desired = parseBaseCollectionCreate({
    ...request,
    fields: [{ name: "details", type: "text" }],
    indexes: [],
  });
  assert.ok(current);
  assert.ok(desired);
  const update = compileBaseCollectionUpdate(current, desired, "snapshot");
  assert.deepEqual(update?.statements, [
    'ALTER TABLE "tasks" ADD COLUMN "details" TEXT',
  ]);
  assert.deepEqual(update?.collection.fields, [
    ...current.fields,
    ...desired.fields,
  ]);
  assert.deepEqual(update?.collection.indexes, current.indexes);
  const conflicting = parseBaseCollectionCreate({
    ...request,
    fields: [{ name: "title", type: "integer" }],
    indexes: [],
  });
  assert.ok(conflicting);
  assert.equal(
    compileBaseCollectionUpdate(current, conflicting, "snapshot"),
    null,
  );
});

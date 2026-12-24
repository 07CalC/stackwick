import assert from "node:assert/strict";
import { test } from "node:test";
import {
  parseNewRecordValues,
  parseRecordUpdate,
} from "../src/records/values.ts";
import { parseCollectionCreate } from "../src/schema/collection-definition.ts";

test("field attributes supply create defaults and validate explicit values", () => {
  const create = (fields) =>
    parseCollectionCreate({
      id: "attributes",
      parentRevision: "root",
      name: "tasks",
      kind: "base",
      fields,
    });
  const status = {
    name: "status",
    type: "text",
    required: true,
    default: "draft",
    checks: { oneOf: ["draft", "published"], minLength: 3, maxLength: 12 },
    description: "Publication state.",
  };
  const quantity = {
    name: "quantity",
    type: "integer",
    default: 1,
    checks: { min: 1, max: 100 },
  };
  const collection = create([status, quantity]);
  assert.ok(collection);
  const fields = collection.fields.slice(3);
  assert.deepEqual(parseNewRecordValues(fields, {}).value, ["draft", 1]);
  assert.deepEqual(parseNewRecordValues(fields, { quantity: null }).value, [
    "draft",
    null,
  ]);
  assert.equal(
    parseNewRecordValues(fields, { status: null }).issues[0].code,
    "required",
  );
  assert.equal(
    parseNewRecordValues(fields, { status: "unknown" }).issues[0].code,
    "not_allowed",
  );
  assert.equal(
    parseNewRecordValues(fields, { quantity: 101 }).issues[0].code,
    "max",
  );
  assert.deepEqual(parseRecordUpdate(fields, { quantity: 100 }).value, [
    ["quantity", 100],
  ]);
  assert.equal(
    parseRecordUpdate(fields, { quantity: 0 }).issues[0].code,
    "min",
  );
  assert.deepEqual(
    parseNewRecordValues(fields, { status: "x", quantity: 0 }).issues.map(
      ({ field, code }) => [field, code],
    ),
    [
      ["status", "not_allowed"],
      ["status", "min_length"],
      ["quantity", "min"],
    ],
  );
  assert.equal(create([{ ...status, default: "unknown" }]), null);
  assert.equal(create([{ ...status, checks: { min: 1 } }]), null);
  assert.equal(create([{ ...quantity, checks: { min: 5, max: 2 } }]), null);
});

test("record creation validates scalar values and normalizes nullable fields", () => {
  const fields = [
    { name: "title", type: "text", required: true },
    { name: "weight", type: "real", required: false },
    { name: "rank", type: "integer", required: false },
    { name: "done", type: "boolean", required: true },
  ];
  const record = { done: true, title: "First note", weight: null, rank: 2 };
  assert.deepEqual(parseNewRecordValues(fields, record).value, [
    "First note",
    null,
    2,
    1,
  ]);
  assert.deepEqual(
    parseNewRecordValues(fields, { title: "", done: false }).value,
    ["", null, null, 0],
  );

  for (const invalid of [
    [],
    { ...record, rank: Number.MAX_SAFE_INTEGER + 1 },
    { ...record, rank: 1.5 },
    { ...record, weight: Number.POSITIVE_INFINITY },
    { ...record, done: "true" },
    { ...record, title: null },
    { ...record, updated_at: "custom" },
  ]) {
    assert.ok(parseNewRecordValues(fields, invalid).issues.length);
  }
});

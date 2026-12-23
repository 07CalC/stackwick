import assert from "node:assert/strict";
import { test } from "node:test";
import { parseNewRecordValues } from "../src/collections/record-values.ts";

test("record creation validates scalar values and normalizes nullable fields", () => {
  const fields = [
    { name: "title", type: "text", required: true },
    { name: "weight", type: "real", required: false },
    { name: "rank", type: "integer", required: false },
    { name: "done", type: "boolean", required: true },
  ];
  const record = { done: true, title: "First note", weight: null, rank: 2 };
  assert.deepEqual(parseNewRecordValues(fields, record), [
    "First note",
    null,
    2,
    1,
  ]);
  assert.deepEqual(parseNewRecordValues(fields, { title: "", done: false }), [
    "",
    null,
    null,
    0,
  ]);

  for (const invalid of [
    [],
    { ...record, rank: Number.MAX_SAFE_INTEGER + 1 },
    { ...record, rank: 1.5 },
    { ...record, weight: Number.POSITIVE_INFINITY },
    { ...record, done: "true" },
    { ...record, title: null },
    { ...record, updated_at: "custom" },
  ]) {
    assert.equal(parseNewRecordValues(fields, invalid), null);
  }
});

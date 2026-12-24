import assert from "node:assert/strict";
import { test } from "node:test";
import {
  compileCollection,
  compileCollectionUpdate,
  parseCollectionCreate,
  parseCollectionUpdate,
} from "../src/schema/collection-definition.ts";

test("timestamps are injected as generated fields and may be dropped", () => {
  const current = parseCollectionCreate({
    id: "create-events",
    parentRevision: "root",
    name: "events",
    kind: "base",
  });
  assert.ok(current);
  assert.deepEqual(
    current.fields.map(({ name, generated }) => [name, generated]),
    [
      ["id", undefined],
      ["created_at", "onCreate"],
      ["updated_at", "onCreateAndUpdate"],
    ],
  );
  const update = parseCollectionUpdate(
    "events",
    {
      id: "remove-timestamps",
      parentRevision: current.id,
      fields: current.fields.filter(({ name }) => name === "id"),
      indexes: [],
    },
    "base",
  );
  assert.ok(update);
  assert.deepEqual(
    compileCollectionUpdate(current, update.schema)?.statements,
    [
      'ALTER TABLE "events" DROP COLUMN "created_at"',
      'ALTER TABLE "events" DROP COLUMN "updated_at"',
    ],
  );
});

const baseFields = [
  { name: "id", type: "text", required: true, hidden: false },
  {
    name: "created_at",
    type: "text",
    required: true,
    hidden: false,
    generated: "onCreate",
  },
  {
    name: "updated_at",
    type: "text",
    required: true,
    hidden: false,
    generated: "onCreateAndUpdate",
  },
];

const passwordField = {
  name: "password",
  type: "text",
  required: true,
  hidden: true,
  checks: { minLength: 6, maxLength: 256 },
};
const authFields = [
  ...baseFields,
  { name: "email", type: "text", required: true, hidden: true },
  { name: "password_verifier", type: "text", required: true, hidden: true },
  passwordField,
];

test("password checks describe auth input without creating an indexable column", () => {
  const request = {
    id: "create-members",
    parentRevision: "root",
    name: "members",
    kind: "auth",
    fields: [{ ...passwordField, checks: { minLength: 10, maxLength: 40 } }],
  };
  const collection = parseCollectionCreate(request);
  assert.deepEqual(
    collection?.fields.find(({ name }) => name === "password")?.checks,
    {
      minLength: 10,
      maxLength: 40,
    },
  );
  assert.equal(
    parseCollectionCreate({
      ...request,
      indexes: [{ name: "idx_members_password", fields: ["password"] }],
    }),
    null,
  );
  assert.equal(
    parseCollectionCreate({
      ...request,
      fields: [
        {
          ...passwordField,
          checks: { ...passwordField.checks, oneOf: ["invalid"] },
        },
      ],
    }),
    null,
  );
});

test("collection fields include built-in and auth-managed columns at creation", () => {
  const base = parseCollectionCreate({
    id: "create-notes",
    parentRevision: "root",
    name: "notes",
    kind: "base",
    fields: [{ name: "title", type: "text", required: true }],
  });
  assert.ok(base);
  assert.deepEqual(base.fields, [
    ...baseFields,
    { name: "title", type: "text", required: true, hidden: false },
  ]);
  assert.deepEqual(compileCollection(base), [
    'CREATE TABLE "notes" ("id" TEXT PRIMARY KEY NOT NULL, "created_at" TEXT NOT NULL, "updated_at" TEXT NOT NULL, "title" TEXT NOT NULL) STRICT',
  ]);

  const auth = parseCollectionCreate({
    id: "create-members",
    parentRevision: "create-notes",
    name: "members",
    kind: "auth",
    fields: [{ name: "display_name", type: "text" }],
  });
  assert.ok(auth);
  assert.deepEqual(auth.fields, [
    ...authFields,
    { name: "display_name", type: "text", required: false, hidden: false },
  ]);
  assert.deepEqual(compileCollection(auth), [
    'CREATE TABLE "members" ("id" TEXT PRIMARY KEY NOT NULL, "created_at" TEXT NOT NULL, "updated_at" TEXT NOT NULL, "email" TEXT NOT NULL UNIQUE, "password_verifier" TEXT NOT NULL, "display_name" TEXT) STRICT',
  ]);

  assert.equal(
    parseCollectionCreate({
      id: "create-members",
      parentRevision: "root",
      name: "members",
      kind: "auth",
      fields: [{ name: "password", type: "text" }],
    }),
    null,
  );
});

test("updates reject removing protected fields and drop ordinary fields", () => {
  const current = parseCollectionCreate({
    id: "create-members",
    parentRevision: "root",
    name: "members",
    kind: "auth",
    fields: [
      { name: "display_name", type: "text" },
      { name: "nickname", type: "text" },
    ],
  });
  assert.ok(current);

  for (const missing of ["id", "email", "password_verifier", "password"]) {
    const fields = current.fields.filter((field) => field.name !== missing);
    assert.equal(
      parseCollectionUpdate(
        "members",
        {
          id: "edit-members",
          parentRevision: "create-members",
          fields,
          indexes: [],
        },
        "auth",
      ),
      null,
    );
  }

  const desired = parseCollectionUpdate(
    "members",
    {
      id: "edit-members",
      parentRevision: "create-members",
      fields: current.fields.filter(({ name }) => name !== "nickname"),
      indexes: [],
    },
    "auth",
  );
  assert.ok(desired);
  const update = compileCollectionUpdate(current, desired.schema);
  assert.deepEqual(update?.statements, [
    'ALTER TABLE "members" DROP COLUMN "nickname"',
  ]);
  assert.deepEqual(
    update?.collection.fields.map(({ name }) => name),
    [
      "id",
      "created_at",
      "updated_at",
      "email",
      "password_verifier",
      "password",
      "display_name",
    ],
  );
});

test("base collections can use auth-like field names and creation validates managed fields", () => {
  const base = parseCollectionCreate({
    id: "create-contacts",
    parentRevision: "root",
    name: "contacts",
    kind: "base",
    fields: [
      { name: "email", type: "text" },
      { name: "password", type: "text" },
      { name: "password_verifier", type: "text" },
    ],
  });
  assert.ok(base);
  assert.deepEqual(
    base.fields.map(({ name }) => name),
    [
      "id",
      "created_at",
      "updated_at",
      "email",
      "password",
      "password_verifier",
    ],
  );
  assert.equal(
    parseCollectionCreate({
      id: "create-contacts",
      parentRevision: "root",
      name: "contacts",
      kind: "base",
      fields: [{ name: "id", type: "text", required: false }],
    }),
    null,
  );

  const auth = parseCollectionCreate({
    id: "create-members",
    parentRevision: "root",
    name: "members",
    kind: "auth",
    fields: [
      { name: "id", type: "text", required: true, hidden: true },
      { name: "email", type: "text", required: true, hidden: false },
      { name: "password_verifier", type: "text", required: true },
      { name: "display_name", type: "text" },
    ],
  });
  assert.ok(auth);
  assert.deepEqual(auth.fields, [
    { name: "id", type: "text", required: true, hidden: true },
    ...baseFields.slice(1),
    { name: "email", type: "text", required: true, hidden: false },
    { name: "password_verifier", type: "text", required: true, hidden: true },
    passwordField,
    { name: "display_name", type: "text", required: false, hidden: false },
  ]);
});

test("updates change managed visibility but reject managed type and requirement edits", () => {
  const current = parseCollectionCreate({
    id: "create-members",
    parentRevision: "root",
    name: "members",
    kind: "auth",
    fields: [{ name: "display_name", type: "text" }],
  });
  assert.ok(current);
  const update = (fields) =>
    parseCollectionUpdate(
      "members",
      {
        id: "edit-members",
        parentRevision: "create-members",
        fields,
        indexes: [],
      },
      "auth",
    );
  const fields = (changes) =>
    current.fields.map((field) =>
      field.name in changes ? { ...field, ...changes[field.name] } : field,
    );

  const hidden = update(
    fields({ email: { hidden: false }, id: { hidden: true } }),
  );
  assert.ok(hidden);
  const delta = compileCollectionUpdate(current, hidden.schema);
  assert.deepEqual(delta?.statements, []);
  assert.equal(
    delta?.collection.fields.find(({ name }) => name === "email")?.hidden,
    false,
  );
  assert.equal(
    delta?.collection.fields.find(({ name }) => name === "id")?.hidden,
    true,
  );
  assert.equal(update(fields({ id: { type: "integer" } })), null);
  assert.equal(update(fields({ email: { required: false } })), null);
});

test("field removal drops dependent indexes before the column", () => {
  const current = parseCollectionCreate({
    id: "create-notes",
    parentRevision: "root",
    name: "notes",
    kind: "base",
    fields: [
      { name: "title", type: "text" },
      { name: "summary", type: "text" },
    ],
    indexes: [
      { name: "idx_notes_summary", fields: ["summary", "title"], unique: true },
    ],
  });
  assert.ok(current);
  const fieldsWithoutSummary = current.fields.filter(
    ({ name }) => name !== "summary",
  );
  assert.equal(
    parseCollectionUpdate(
      "notes",
      {
        id: "edit-notes",
        parentRevision: "create-notes",
        fields: fieldsWithoutSummary,
        indexes: current.indexes,
      },
      "base",
    ),
    null,
  );
  const desired = parseCollectionUpdate(
    "notes",
    {
      id: "edit-notes",
      parentRevision: "create-notes",
      fields: fieldsWithoutSummary,
      indexes: [],
    },
    "base",
  );
  assert.ok(desired);
  const update = compileCollectionUpdate(current, desired.schema);
  assert.deepEqual(update?.statements, [
    'DROP INDEX "idx_notes_summary"',
    'ALTER TABLE "notes" DROP COLUMN "summary"',
  ]);
  assert.deepEqual(update?.collection.indexes, []);

  const indexOnlyRemoval = parseCollectionUpdate(
    "notes",
    {
      id: "edit-notes",
      parentRevision: "create-notes",
      fields: current.fields,
      indexes: [],
    },
    "base",
  );
  assert.ok(indexOnlyRemoval);
  assert.equal(compileCollectionUpdate(current, indexOnlyRemoval.schema), null);
});

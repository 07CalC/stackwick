import { type AdminDatabase, liveAdminSessions } from "../auth/admins";
import { compileApiRule } from "../authorization/api-rule-compiler";
import { ApiRuleError } from "../authorization/api-rule-lexer";
import {
  editableRuleColumns,
  editableRuleOperations,
  type RuleSources,
} from "../authorization/rule-storage";
import { readCollectionCatalog } from "../collections/catalog";
import type { InputIssue } from "../validation";
import {
  type CollectionSchema,
  type CollectionUpdate,
  compileCollection,
  compileCollectionUpdate,
  parseAppliedRecordFields,
  parseCollectionDefinition,
  type SchemaApplyIdentity,
} from "./collection-definition";
import { currentSchemaRevisionSql } from "./revision";
import type { CollectionSnapshotImport } from "./snapshot";

interface SchemaStatement {
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
  bind(...values: (string | number | null)[]): SchemaStatement;
}

export interface CollectionSchemaDatabase extends AdminDatabase {
  prepare(sql: string): SchemaStatement;
  batch(statements: SchemaStatement[]): Promise<{ results: unknown[] }[]>;
}

type SchemaConflict = "unauthorized" | "conflict";
type InvalidRelation = { status: "invalid_relation"; issues: InputIssue[] };

function relationTargetIssues(
  collection: Pick<CollectionSchema, "fields">,
  targets: ReadonlySet<string>,
  path = "",
): InputIssue[] {
  return collection.fields.flatMap((field, position) =>
    field.type === "relation" && !targets.has(field.target)
      ? [
          {
            field: `${path}fields.${position}.target`,
            code: "invalid_relation_target",
            message: `The ${field.name} relation must target an existing application collection.`,
          },
        ]
      : [],
  );
}

interface SchemaWrites {
  statements: SchemaStatement[];
  newObjects: string[];
  newCollections: string[];
}

function createCollectionWrites(
  db: CollectionSchemaDatabase,
  collection: CollectionSchema,
): SchemaWrites {
  const { name, kind, fields, indexes } = collection;
  return {
    statements: [
      ...compileCollection(collection).map((sql) => db.prepare(sql)),
      db
        .prepare(`
        INSERT INTO __collections (name, kind, fields, indexes)
        VALUES (?, ?, ?, ?)
      `)
        .bind(name, kind, JSON.stringify(fields), JSON.stringify(indexes)),
    ],
    newObjects: [name, ...indexes.map((index) => index.name)],
    newCollections: [name],
  };
}

function updateCollectionWrites(
  db: CollectionSchemaDatabase,
  update: NonNullable<ReturnType<typeof compileCollectionUpdate>>,
): SchemaWrites {
  const { name, kind, fields, indexes } = update.collection;
  return {
    statements: [
      ...update.statements.map((sql) => db.prepare(sql)),
      db
        .prepare(`
        UPDATE __collections SET fields = ?, indexes = ?
        WHERE name = ? AND kind = ? AND is_system = 0
      `)
        .bind(JSON.stringify(fields), JSON.stringify(indexes), name, kind),
    ],
    newObjects: update.indexNames,
    newCollections: [],
  };
}

export async function applyCollection(
  db: CollectionSchemaDatabase,
  collection: CollectionSchema,
  sessionId: string,
): Promise<"created" | SchemaConflict | InvalidRelation> {
  if (collection.fields.some(({ type }) => type === "relation")) {
    const catalog = await readCollectionCatalog(db);
    if (catalog.revision !== collection.parentRevision) return "conflict";
    const targets = new Set(
      catalog.collections
        .filter(({ isSystem }) => !isSystem)
        .map(({ name }) => name),
    );
    targets.add(collection.name);
    const issues = relationTargetIssues(collection, targets);
    if (issues.length) return { status: "invalid_relation", issues };
  }
  const result = await applySchemaWrites(
    db,
    collection,
    sessionId,
    createCollectionWrites(db, collection),
  );
  return result === "applied" ? "created" : result;
}

type UpdateResult =
  | { status: "updated"; collection: CollectionSchema; rules: RuleSources }
  | { status: "invalid_rule"; issues: InputIssue[] }
  | InvalidRelation
  | { status: "missing" | "invalid" | SchemaConflict };

export async function updateCollection(
  db: CollectionSchemaDatabase,
  { schema: desired, explicitVisibility, rules }: CollectionUpdate,
  sessionId: string,
): Promise<UpdateResult> {
  const current = await db
    .prepare(`
    SELECT state.revision, state.reused, collection.is_system,
      collection.fields, collection.indexes
    FROM (
      SELECT ${currentSchemaRevisionSql} AS revision,
        EXISTS (SELECT 1 FROM __migrations WHERE id = ?) AS reused
    ) AS state
    LEFT JOIN __collections AS collection ON collection.name = ?
  `)
    .bind(desired.id, desired.name)
    .first<{
      revision: string;
      reused: number;
      is_system: number | null;
      fields: string | null;
      indexes: string | null;
    }>();
  if (!current) throw new Error("Schema state is unavailable");
  if (current.reused || current.revision !== desired.parentRevision)
    return { status: "conflict" };
  if (current.fields === null || current.indexes === null)
    return { status: "missing" };
  if (current.is_system) return { status: "invalid" };

  const applied = parseCollectionDefinition(
    {
      name: desired.name,
      kind: desired.kind,
      fields: JSON.parse(current.fields),
      indexes: JSON.parse(current.indexes),
    },
    { exactFields: true, legacyTimestamps: true },
  );
  if (!applied) throw new Error("Invalid applied collection");
  const currentSchema = { ...desired, ...applied };
  const existingVisibility = new Map(
    applied.fields.map(({ name, hidden }) => [name, hidden]),
  );
  const next = {
    ...desired,
    fields: desired.fields.map((field) =>
      explicitVisibility.has(field.name)
        ? field
        : {
            ...field,
            hidden: existingVisibility.get(field.name) ?? field.hidden,
          },
    ),
  };
  const schemaUpdate = compileCollectionUpdate(currentSchema, next);
  const update =
    schemaUpdate ??
    (Object.keys(rules).length > 0
      ? compileCollectionUpdate(currentSchema, next, "edit", true)
      : null);
  if (!update) return { status: "invalid" };

  const catalog = await readCollectionCatalog(db);
  if (catalog.revision !== desired.parentRevision)
    return { status: "conflict" };
  const targets = new Set(
    catalog.collections
      .filter(({ isSystem }) => !isSystem)
      .map(({ name }) => name),
  );
  const invalidTargets = relationTargetIssues(update.collection, targets);
  if (invalidTargets.length)
    return { status: "invalid_relation", issues: invalidTargets };
  const existingRules =
    catalog.collections.find(({ name }) => name === desired.name)?.rules ?? {};
  const nextRules = { ...existingRules };
  const proposed = catalog.collections.map((entry) => ({
    ...entry,
    fields:
      entry.name === desired.name
        ? update.collection.fields
        : parseAppliedRecordFields(entry.kind, entry.fields),
  }));
  const writes = schemaUpdate
    ? updateCollectionWrites(db, schemaUpdate)
    : ({
        statements: [],
        newObjects: [],
        newCollections: [],
      } satisfies SchemaWrites);
  const issues: InputIssue[] = [];
  type Operation = (typeof editableRuleOperations)[number];
  const editedRules = new Set<Operation>();
  function checkRule(source: string, operation: Operation, collection: string) {
    try {
      return compileApiRule(source, {
        operation,
        collection,
        catalog: proposed,
      });
    } catch (error) {
      if (!(error instanceof ApiRuleError)) throw error;
      issues.push({
        code: "invalid_rule",
        field:
          collection === desired.name
            ? `rules.${operation}`
            : `${collection}.rules.${operation}`,
        message: `${collection} ${operation} rule: ${error.message}`,
        offset: error.offset,
      });
      return null;
    }
  }
  for (const operation of editableRuleOperations) {
    const source = rules[operation];
    if (
      source === undefined ||
      (source ?? undefined) === existingRules[operation]
    )
      continue;
    editedRules.add(operation);
    const compiled =
      source === null ? null : checkRule(source, operation, desired.name);
    if (source !== null && !compiled) continue;
    const stored =
      source === null ? null : JSON.stringify({ source, compiled });
    writes.statements.push(
      db
        .prepare(
          `UPDATE __collections SET ${editableRuleColumns[operation]} = ? WHERE name = ? AND is_system = 0`,
        )
        .bind(stored, desired.name),
    );
    if (source === null) delete nextRules[operation];
    else nextRules[operation] = source;
  }
  const previousFields = new Map(
    applied.fields.map((field) => [field.name, field]),
  );
  const nextFieldNames = new Set(
    update.collection.fields.map((field) => field.name),
  );
  const visibilityChanged = update.collection.fields.some((field) => {
    const previous = previousFields.get(field.name);
    return previous !== undefined && previous.hidden !== field.hidden;
  });
  const fieldsRemoved = applied.fields.some(
    (field) => !nextFieldNames.has(field.name),
  );
  if (visibilityChanged || fieldsRemoved) {
    for (const entry of catalog.collections) {
      if (entry.isSystem) continue;
      for (const operation of editableRuleOperations) {
        if (entry.name === desired.name && editedRules.has(operation)) continue;
        const source = entry.rules?.[operation];
        if (source !== undefined) checkRule(source, operation, entry.name);
      }
    }
  }
  if (issues.length) return { status: "invalid_rule", issues };
  if (writes.statements.length === 0) return { status: "invalid" };
  const result = await applySchemaWrites(db, desired, sessionId, writes);
  return result === "applied"
    ? { status: "updated", collection: update.collection, rules: nextRules }
    : { status: result };
}

type ImportResult =
  | { status: "complete"; revision: string; applied: boolean }
  | InvalidRelation
  | { status: SchemaConflict };

export async function importCollectionSnapshot(
  db: CollectionSchemaDatabase,
  input: CollectionSnapshotImport,
  sessionId: string,
): Promise<ImportResult> {
  const catalog = await readCollectionCatalog(db);
  const state = await db
    .prepare(`
    SELECT ${currentSchemaRevisionSql} AS revision,
      EXISTS (SELECT 1 FROM __migrations WHERE id = ?) AS reused
  `)
    .bind(input.id)
    .first<{ revision: string; reused: number }>();
  if (!state) throw new Error("Schema state is unavailable");
  if (
    state.reused ||
    state.revision !== input.parentRevision ||
    catalog.revision !== input.parentRevision
  )
    return { status: "conflict" };

  const existing = new Map(
    catalog.collections.map((entry) => [entry.name, entry]),
  );
  const targets = new Set(
    catalog.collections
      .filter(({ isSystem }) => !isSystem)
      .map(({ name }) => name),
  );
  for (const { name } of input.collections) targets.add(name);
  const issues = input.collections.flatMap((collection, position) =>
    relationTargetIssues(
      collection,
      targets,
      `snapshot.collections.${position}.`,
    ),
  );
  if (issues.length) return { status: "invalid_relation", issues };
  const writes: SchemaWrites = {
    statements: [],
    newObjects: [],
    newCollections: [],
  };
  // Add columns to existing tables only after creating every new target table.
  const ordered = [...input.collections].sort(
    (left, right) =>
      Number(existing.has(left.name)) - Number(existing.has(right.name)),
  );
  for (const desired of ordered) {
    const entry = existing.get(desired.name);
    let collectionWrites: SchemaWrites;
    if (!entry) {
      collectionWrites = createCollectionWrites(db, desired);
    } else {
      if (entry.isSystem || entry.kind !== desired.kind)
        return { status: "conflict" };
      const applied = parseCollectionDefinition(
        {
          name: entry.name,
          kind: entry.kind,
          fields: entry.fields,
          indexes: entry.indexes,
        },
        { exactFields: true, legacyTimestamps: true },
      );
      if (!applied) throw new Error("Invalid applied collection");
      const update = compileCollectionUpdate(
        { ...desired, ...applied },
        desired,
        "snapshot",
      );
      if (!update) return { status: "conflict" };
      if (update.statements.length === 0) continue;
      collectionWrites = updateCollectionWrites(db, update);
    }
    writes.statements.push(...collectionWrites.statements);
    writes.newObjects.push(...collectionWrites.newObjects);
    writes.newCollections.push(...collectionWrites.newCollections);
  }
  if (writes.statements.length === 0) {
    return { status: "complete", revision: catalog.revision, applied: false };
  }

  const result = await applySchemaWrites(db, input, sessionId, writes);
  return result === "applied"
    ? { status: "complete", revision: input.id, applied: true }
    : { status: result };
}

async function applySchemaWrites(
  db: CollectionSchemaDatabase,
  { id, parentRevision }: SchemaApplyIdentity,
  sessionId: string,
  { statements, newObjects, newCollections }: SchemaWrites,
): Promise<"applied" | SchemaConflict> {
  try {
    await db.batch([
      // A failed revision or session check must abort the entire batch.
      db
        .prepare(`
        INSERT INTO __migrations (id, parent_revision)
        VALUES (?, CASE WHEN ${currentSchemaRevisionSql} = ?
          AND EXISTS (${liveAdminSessions} AND sessions.id = ?)
          THEN ? ELSE NULL END)
      `)
        .bind(id, parentRevision, sessionId, parentRevision),
      ...statements,
    ]);
    return "applied";
  } catch (error) {
    const state = await db
      .prepare(`
      SELECT
        EXISTS (${liveAdminSessions} AND sessions.id = ?) AS authorized,
        ${currentSchemaRevisionSql} AS revision,
        EXISTS (SELECT 1 FROM __migrations WHERE id = ?) AS reused,
        (EXISTS (
            SELECT 1 FROM __collections WHERE name IN (SELECT value FROM json_each(?))
          )
          OR EXISTS (
            SELECT 1 FROM sqlite_schema
            WHERE type IN ('table', 'view', 'index')
              AND lower(name) IN (SELECT value FROM json_each(?))
          )) AS taken
    `)
      .bind(
        sessionId,
        id,
        JSON.stringify(newCollections),
        JSON.stringify(newObjects),
      )
      .first<{
        authorized: number;
        revision: string;
        reused: number;
        taken: number;
      }>();
    if (state && !state.authorized) return "unauthorized";
    if (
      state &&
      (state.reused || state.taken || state.revision !== parentRevision)
    ) {
      return "conflict";
    }
    if (
      error instanceof Error &&
      error.message.includes("UNIQUE constraint failed:")
    ) {
      return "conflict";
    }
    throw error;
  }
}

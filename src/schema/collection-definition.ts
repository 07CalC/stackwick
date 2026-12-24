import {
  editableRuleOperations,
  type RuleEdits,
} from "../authorization/rule-storage.ts";

const scalarTypes = {
  text: "TEXT",
  integer: "INTEGER",
  real: "REAL",
  boolean: "INTEGER",
} as const;

type ScalarType = keyof typeof scalarTypes;

export interface FieldDefinition {
  name: string;
  type: ScalarType;
  required: boolean;
  hidden: boolean;
}

interface IndexDefinition {
  name: string;
  fields: string[];
  unique: boolean;
}

export interface CollectionDefinition {
  name: string;
  kind: "base" | "auth";
  fields: FieldDefinition[];
  indexes: IndexDefinition[];
}

export interface CollectionSchema
  extends SchemaApplyIdentity,
    CollectionDefinition {}

export interface CollectionUpdate {
  schema: CollectionSchema;
  explicitVisibility: ReadonlySet<string>;
  rules: RuleEdits;
}

const builtInFields = ["id", "created_at", "updated_at"];
const reservedAuthFields = new Set(["email", "password", "password_verifier"]);

export function hasOnlyKeys(
  input: unknown,
  keys: string[],
): input is Record<string, unknown> {
  return (
    typeof input === "object" &&
    input !== null &&
    !Array.isArray(input) &&
    Object.keys(input).every((key) => keys.includes(key))
  );
}

export interface SchemaApplyIdentity {
  id: string;
  parentRevision: string;
}

export function parseSchemaApplyIdentity({
  id,
  parentRevision,
}: Record<string, unknown>): SchemaApplyIdentity | null {
  if (
    typeof id !== "string" ||
    id === "root" ||
    !/^[A-Za-z0-9_-]+$/.test(id) ||
    typeof parentRevision !== "string" ||
    !/^[A-Za-z0-9_-]+$/.test(parentRevision)
  ) {
    return null;
  }
  return { id, parentRevision };
}

function isSchemaName(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[a-z][a-z0-9_]*$/.test(value) &&
    !value.startsWith("sqlite_") &&
    value !== "d1_migrations"
  );
}

export function isCatalogTableName(name: string, isSystem: boolean): boolean {
  // Bootstrap owns the system namespace.
  return isSystem ? /^__[a-z][a-z0-9_]*$/.test(name) : isSchemaName(name);
}

function parseField(input: unknown): FieldDefinition | null {
  if (!hasOnlyKeys(input, ["name", "type", "required", "hidden"])) return null;
  const { name, type, required = false, hidden = false } = input;
  if (
    !isSchemaName(name) ||
    name === "rowid" ||
    name === "oid" ||
    typeof type !== "string" ||
    !Object.hasOwn(scalarTypes, type) ||
    typeof required !== "boolean" ||
    typeof hidden !== "boolean"
  ) {
    return null;
  }
  return { name, type: type as ScalarType, required, hidden };
}

export function visibleRecordFields(
  fields: readonly Record<string, unknown>[],
): FieldDefinition[] {
  const visible: FieldDefinition[] = [];
  for (const definition of fields) {
    if (definition.hidden !== false) continue;
    const field = parseField(definition);
    if (!field || builtInFields.includes(field.name))
      throw new Error("Invalid visible record field");
    visible.push(field);
  }
  return visible;
}

// Parse stored catalog fields for record write validation. Auth credential
// columns are owned by the auth module and excluded from application fields.
export function parseWritableRecordFields(
  kind: CollectionDefinition["kind"],
  fields: readonly unknown[],
): FieldDefinition[] {
  const fieldNames = new Set(builtInFields);
  const parsedFields: FieldDefinition[] = [];
  for (const definition of fields) {
    if (
      kind === "auth" &&
      typeof definition === "object" &&
      definition !== null &&
      "name" in definition &&
      typeof definition.name === "string" &&
      reservedAuthFields.has(definition.name)
    ) {
      continue;
    }
    const field = parseField(definition);
    if (!field || fieldNames.has(field.name))
      throw new Error("Invalid applied record field");
    fieldNames.add(field.name);
    parsedFields.push(field);
  }
  return parsedFields;
}

export function visibleAuthFields(
  fields: readonly Record<string, unknown>[],
): FieldDefinition[] {
  return visibleRecordFields(
    fields.filter(
      ({ name }) => typeof name !== "string" || !reservedAuthFields.has(name),
    ),
  );
}

function parseIndex(
  input: unknown,
  fieldNames: ReadonlySet<string>,
): IndexDefinition | null {
  if (!hasOnlyKeys(input, ["name", "fields", "unique"])) return null;
  const { name, fields, unique = false } = input;
  if (
    !isSchemaName(name) ||
    !Array.isArray(fields) ||
    fields.length === 0 ||
    !fields.every(
      (field): field is string =>
        typeof field === "string" && fieldNames.has(field),
    ) ||
    new Set(fields).size !== fields.length ||
    typeof unique !== "boolean"
  ) {
    return null;
  }
  return { name, fields, unique };
}

export function parseCollectionCreate(input: unknown): CollectionSchema | null {
  if (
    !hasOnlyKeys(input, [
      "id",
      "parentRevision",
      "name",
      "kind",
      "fields",
      "indexes",
    ])
  ) {
    return null;
  }
  const identity = parseSchemaApplyIdentity(input);
  const { id: _id, parentRevision: _parent, ...definition } = input;
  const collection = parseCollectionDefinition(definition);
  return identity && collection ? { ...identity, ...collection } : null;
}

export function parseCollectionDefinition(
  input: unknown,
): CollectionDefinition | null {
  if (!hasOnlyKeys(input, ["name", "kind", "fields", "indexes"])) return null;
  const { name, kind, fields = [], indexes = [] } = input;
  if (
    !isSchemaName(name) ||
    (kind !== "base" && kind !== "auth") ||
    !Array.isArray(fields) ||
    !Array.isArray(indexes)
  ) {
    return null;
  }

  const fieldNames = new Set(builtInFields);
  const parsedFields: FieldDefinition[] = [];
  for (const definition of fields) {
    const field = parseField(definition);
    if (
      !field ||
      fieldNames.has(field.name) ||
      (kind === "auth" && reservedAuthFields.has(field.name))
    ) {
      return null;
    }
    fieldNames.add(field.name);
    parsedFields.push(field);
  }

  const objectNames = new Set([name]);
  const parsedIndexes: IndexDefinition[] = [];
  for (const definition of indexes) {
    const index = parseIndex(definition, fieldNames);
    if (!index || objectNames.has(index.name)) return null;
    objectNames.add(index.name);
    parsedIndexes.push(index);
  }
  return {
    name,
    kind,
    fields: parsedFields,
    indexes: parsedIndexes,
  };
}

export function parseCollectionUpdate(
  name: string,
  input: unknown,
  kind: CollectionDefinition["kind"],
): CollectionUpdate | null {
  if (
    !hasOnlyKeys(input, [
      "id",
      "parentRevision",
      "fields",
      "indexes",
      "rules",
    ]) ||
    !Array.isArray(input.fields) ||
    !Array.isArray(input.indexes)
  ) {
    return null;
  }
  const { rules: inputRules, ...definition } = input;
  const rules: RuleEdits = {};
  if (inputRules !== undefined) {
    if (!hasOnlyKeys(inputRules, [...editableRuleOperations])) return null;
    for (const operation of editableRuleOperations) {
      const source = inputRules[operation];
      if (source === undefined) continue;
      if (source !== null && typeof source !== "string") return null;
      rules[operation] = source;
    }
  }
  const schema = parseCollectionCreate({ ...definition, name, kind });
  if (!schema) return null;
  const explicitVisibility = new Set<string>();
  for (const [index, field] of schema.fields.entries()) {
    if (Object.hasOwn(input.fields[index], "hidden"))
      explicitVisibility.add(field.name);
  }
  return { schema, explicitVisibility, rules };
}

function compileColumn(field: FieldDefinition): string {
  const name = `"${field.name}"`;
  const required = field.required ? " NOT NULL" : "";
  const check = field.type === "boolean" ? ` CHECK (${name} IN (0, 1))` : "";
  return `${name} ${scalarTypes[field.type]}${required}${check}`;
}

function compileIndex(collection: string, index: IndexDefinition): string {
  const fields = index.fields.map((field) => `"${field}"`).join(", ");
  return `CREATE ${index.unique ? "UNIQUE " : ""}INDEX "${index.name}" ON "${collection}" (${fields})`;
}

export function compileCollection(collection: CollectionSchema): string[] {
  // Auth owns these columns and the per-table email uniqueness constraint.
  const authColumns =
    collection.kind === "auth"
      ? ['"email" TEXT NOT NULL UNIQUE', '"password_verifier" TEXT NOT NULL']
      : [];
  const columns = [
    '"id" TEXT PRIMARY KEY NOT NULL',
    '"created_at" TEXT NOT NULL',
    '"updated_at" TEXT NOT NULL',
    ...authColumns,
    ...collection.fields.map(compileColumn),
  ];
  return [
    `CREATE TABLE "${collection.name}" (${columns.join(", ")}) STRICT`,
    ...collection.indexes.map((index) => compileIndex(collection.name, index)),
  ];
}

function findAdditions<T extends { name: string }>(
  current: T[],
  desired: T[],
  preserveUnmentioned: boolean,
): T[] | null {
  const existing = new Map(current.map((entry) => [entry.name, entry]));
  const additions: T[] = [];
  for (const entry of desired) {
    const previous = existing.get(entry.name);
    if (!previous) additions.push(entry);
    else {
      // Both lists have been normalized by the same catalog parser.
      if (JSON.stringify(previous) !== JSON.stringify(entry)) return null;
      existing.delete(entry.name);
    }
  }
  return preserveUnmentioned || existing.size === 0 ? additions : null;
}

export function compileCollectionUpdate(
  current: CollectionSchema,
  desired: CollectionSchema,
  mode: "edit" | "snapshot" = "edit",
  allowUnchanged = false,
): {
  collection: CollectionSchema;
  statements: string[];
  indexNames: string[];
} | null {
  const preserveUnmentioned = mode === "snapshot";
  const desiredVisibility = new Map(
    desired.fields.map(({ name, hidden }) => [name, hidden]),
  );
  const existingFields = preserveUnmentioned
    ? current.fields
    : current.fields.map((field) => ({
        ...field,
        hidden: desiredVisibility.get(field.name) ?? field.hidden,
      }));
  const visibilityChanged = existingFields.some(
    (field, index) => field.hidden !== current.fields[index].hidden,
  );
  const fields = findAdditions(
    existingFields,
    desired.fields,
    preserveUnmentioned,
  );
  const indexes = findAdditions(
    current.indexes,
    desired.indexes,
    preserveUnmentioned,
  );
  if (
    !fields ||
    !indexes ||
    fields.some((field) => field.required) ||
    (!preserveUnmentioned &&
      !allowUnchanged &&
      !visibilityChanged &&
      fields.length + indexes.length === 0)
  )
    return null;

  return {
    collection: {
      ...desired,
      fields: [...existingFields, ...fields],
      indexes: [...current.indexes, ...indexes],
    },
    statements: [
      ...fields.map(
        (field) =>
          `ALTER TABLE "${desired.name}" ADD COLUMN ${compileColumn(field)}`,
      ),
      ...indexes.map((index) => compileIndex(desired.name, index)),
    ],
    indexNames: indexes.map((index) => index.name),
  };
}

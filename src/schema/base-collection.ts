const scalarTypes = {
  text: "TEXT",
  integer: "INTEGER",
  real: "REAL",
  boolean: "INTEGER",
} as const;

type ScalarType = keyof typeof scalarTypes;

interface FieldDefinition {
  name: string;
  type: ScalarType;
  required: boolean;
  public: boolean;
}

interface IndexDefinition {
  name: string;
  fields: string[];
  unique: boolean;
}

export interface BaseCollectionCreate {
  id: string;
  parentRevision: string;
  name: string;
  kind: "base";
  fields: FieldDefinition[];
  indexes: IndexDefinition[];
}

const builtInFields = ["id", "created_at", "updated_at"];

function hasOnlyKeys(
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

function isSchemaName(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[a-z][a-z0-9_]*$/.test(value) &&
    !value.startsWith("sqlite_") &&
    value !== "d1_migrations"
  );
}

function isRevision(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]+$/.test(value);
}

function parseField(input: unknown): FieldDefinition | null {
  if (!hasOnlyKeys(input, ["name", "type", "required", "public"])) return null;
  const { name, type, required = false, public: isPublic = false } = input;
  if (
    !isSchemaName(name) ||
    name === "rowid" ||
    name === "oid" ||
    typeof type !== "string" ||
    !Object.hasOwn(scalarTypes, type) ||
    typeof required !== "boolean" ||
    typeof isPublic !== "boolean"
  ) {
    return null;
  }
  return { name, type: type as ScalarType, required, public: isPublic };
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

export function parseBaseCollectionCreate(
  input: unknown,
): BaseCollectionCreate | null {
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
  const { id, parentRevision, name, kind, fields = [], indexes = [] } = input;
  if (
    !isRevision(id) ||
    id === "root" ||
    !isRevision(parentRevision) ||
    !isSchemaName(name) ||
    kind !== "base" ||
    !Array.isArray(fields) ||
    !Array.isArray(indexes)
  ) {
    return null;
  }

  const fieldNames = new Set(builtInFields);
  const parsedFields: FieldDefinition[] = [];
  for (const definition of fields) {
    const field = parseField(definition);
    if (!field || fieldNames.has(field.name)) return null;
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
    id,
    parentRevision,
    name,
    kind,
    fields: parsedFields,
    indexes: parsedIndexes,
  };
}

export function compileBaseCollection(
  collection: BaseCollectionCreate,
): string[] {
  const columns = [
    '"id" TEXT PRIMARY KEY NOT NULL',
    '"created_at" TEXT NOT NULL',
    '"updated_at" TEXT NOT NULL',
  ];
  for (const field of collection.fields) {
    const name = `"${field.name}"`;
    const required = field.required ? " NOT NULL" : "";
    const check = field.type === "boolean" ? ` CHECK (${name} IN (0, 1))` : "";
    columns.push(`${name} ${scalarTypes[field.type]}${required}${check}`);
  }

  return [
    `CREATE TABLE "${collection.name}" (${columns.join(", ")}) STRICT`,
    ...collection.indexes.map(({ name, fields, unique }) => {
      const columns = fields.map((field) => `"${field}"`).join(", ");
      return `CREATE ${unique ? "UNIQUE " : ""}INDEX "${name}" ON "${collection.name}" (${columns})`;
    }),
  ];
}

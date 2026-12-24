import {
  type CollectionDefinition,
  type FieldDefinition,
  isPrivateAuthField,
} from "../schema/collection-definition";

export interface RecordColumns {
  id: string;
}

export function publicRecordFields(
  kind: CollectionDefinition["kind"],
  fields: readonly FieldDefinition[],
): FieldDefinition[] {
  return fields.filter(
    ({ name, hidden }) =>
      name === "id" || (!hidden && !isPrivateAuthField(kind, name)),
  );
}

export function projectCollectionRecord(
  fields: readonly FieldDefinition[],
  row: RecordColumns & Record<string, unknown>,
): RecordColumns & Record<string, unknown> {
  return {
    ...Object.fromEntries(
      fields.map(({ name, type }) => [
        name,
        type === "boolean" && row[name] !== null ? row[name] === 1 : row[name],
      ]),
    ),
    id: row.id,
  };
}

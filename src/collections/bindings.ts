import type { CollectionSchemaDatabase } from "../schema/apply-collection";

export type CollectionBindings = {
  DB: CollectionSchemaDatabase;
  PASSWORD_PEPPER?: string;
};

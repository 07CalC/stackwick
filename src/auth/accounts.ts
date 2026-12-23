import type { AppliedCollection } from "../collections/catalog";
import { parseNewRecordValues } from "../collections/record-values";
import {
  type CreateRecordResult,
  insertCollectionRecord,
} from "../collections/write-records";
import type { CollectionSchemaDatabase } from "../schema/apply-collection";
import { createPasswordVerifier } from "./password";

export interface AccountCredentials {
  email: string;
  password: string;
}

export interface AccountCreateInput {
  credentials: AccountCredentials;
  fields: Record<string, unknown>;
}

export async function createAuthAccount(
  db: CollectionSchemaDatabase,
  applied: AppliedCollection,
  { credentials, fields }: AccountCreateInput,
  sessionId: string,
): Promise<CreateRecordResult> {
  const { collection } = applied;
  if (collection.kind !== "auth") return { status: "missing" };
  const values = parseNewRecordValues(collection.fields, fields);
  if (!values) return { status: "invalid" };

  const verifier = await createPasswordVerifier(credentials.password);
  return insertCollectionRecord(db, applied, values, sessionId, [
    ["email", credentials.email],
    ["password_verifier", verifier],
  ]);
}

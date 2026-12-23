export type FieldType = "text" | "integer" | "real" | "boolean";

export interface Field {
  name: string;
  type: FieldType;
  required: boolean;
  hidden: boolean;
}

export interface Index {
  name: string;
  fields: string[];
  unique: boolean;
}

export interface CollectionDefinition {
  name: string;
  kind: "base" | "auth";
  fields: Field[];
  indexes: Index[];
}

export interface Collection extends CollectionDefinition {
  isSystem: boolean;
}

export interface Catalog {
  revision: string;
  collections: Collection[];
}

export type RecordValue = string | number | boolean | null;
export type RecordData = Record<string, RecordValue> & {
  id: string;
  created_at: string;
  updated_at: string;
};

export interface RecordPage {
  page: number;
  perPage: number;
  totalItems: number;
  totalPages: number;
  items: RecordData[];
}

export interface Session {
  token: string;
  expiresAt: number;
}

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH";
  body?: unknown;
  signal?: AbortSignal;
}

export type Request = <T>(path: string, options?: RequestOptions) => Promise<T>;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly detail?: string,
  ) {
    super(code);
  }
}

export const collectionsPath = "/api/collections";
export const adminPath = `${collectionsPath}/__admins`;
export const snapshotPath = `${collectionsPath}?format=snapshot`;

export function collectionPath(name: string) {
  return `${collectionsPath}/${encodeURIComponent(name)}`;
}

export function apiRequest(token?: string): Request {
  return async <T>(path: string, options: RequestOptions = {}): Promise<T> => {
    const { method = "GET", body, signal } = options;
    const headers = new Headers({ Accept: "application/json" });
    if (token) headers.set("Authorization", `Bearer ${token}`);
    if (body !== undefined) headers.set("Content-Type", "application/json");
    const response = await fetch(path, {
      method,
      headers,
      signal,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => null);
      throw new ApiError(
        response.status,
        typeof payload?.error === "string" ? payload.error : "request_failed",
        typeof payload?.message === "string" ? payload.message : undefined,
      );
    }
    if (response.status === 204) return undefined as T;
    return response.json();
  };
}

const messages: Record<string, string> = {
  unauthorized: "Your session could not be verified.",
  invalid_credentials: "Check the email address and password.",
  invalid_collection:
    "Check the collection, fields, and indexes for invalid or unsupported changes.",
  invalid_record:
    "Check that the record contains values for the required fields in the correct format.",
  invalid_snapshot: "Choose a valid Stackwick schema snapshot.",
  schema_conflict:
    "The schema changed or a name is already in use. Refresh the catalog before retrying.",
  create_conflict:
    "The record conflicts with existing data or the schema changed. Refresh before retrying.",
  collection_not_found: "This collection could not be found.",
  record_not_found: "This record could not be found.",
};

export function messageFor(error: unknown): string {
  if (!(error instanceof ApiError))
    return "The Worker could not be reached. Try again.";
  if (error.status === 413)
    return "This request is larger than the API allows.";
  if (error.status === 503)
    return "The Worker could not complete the request. Check that the database is ready.";
  if (
    error.status === 400 &&
    error.code === "invalid_credentials" &&
    error.detail
  )
    return error.detail;
  return messages[error.code] ?? `The request failed (${error.status}).`;
}

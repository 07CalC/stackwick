interface ApiFailure {
  code: string;
  message: string[];
  details?: { field?: string; offset?: number }[];
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly failure?: ApiFailure,
  ) {
    super(failure?.message.join(" ") || `Request failed (${status}).`);
  }
}

export interface Collection {
  name: string;
  kind: "base" | "auth";
  fields: CollectionField[];
  indexes: CollectionIndex[];
  rules?: CollectionRules;
  isSystem: boolean;
}

export const ruleOperations = [
  "list",
  "view",
  "create",
  "update",
  "delete",
] as const;
export type RuleOperation = (typeof ruleOperations)[number];
export type CollectionRules = Partial<Record<RuleOperation, string>>;

export interface CollectionIndex {
  name: string;
  fields: string[];
  unique: boolean;
}

export interface CollectionCatalog {
  revision: string;
  collections: Collection[];
}

export interface CollectionApply {
  revision: string;
  collection: Omit<Collection, "isSystem">;
}

export interface CollectionField {
  name: string;
  type: "text" | "integer" | "real" | "boolean" | "relation";
  required: boolean;
  hidden: boolean;
  generated?: "onCreate" | "onCreateAndUpdate";
  description?: string;
  target?: string;
  onDelete?: "restrict" | "setNull" | "cascade";
  default?: RecordValue;
  checks?: {
    oneOf?: NonNullable<RecordValue>[];
    min?: number;
    max?: number;
    minLength?: number;
    maxLength?: number;
  };
}

export type RecordValue = string | number | boolean | null;
export type CollectionRecord = { id: string } & Record<string, RecordValue>;

export interface RecordPage {
  page: number;
  totalPages: number;
  totalItems: number;
  items: CollectionRecord[];
}

export interface Session {
  token: string;
  expiresAt: number;
}

export const collectionsPath = "/api/collections";
export const adminPath = `${collectionsPath}/__admins`;

export async function request<Data>(
  path: string,
  options: {
    token?: string;
    method?: "POST" | "PATCH" | "DELETE";
    body?: object;
    signal?: AbortSignal;
  } = {},
): Promise<Data> {
  const { token, method, body, signal } = options;
  const response = await fetch(path, {
    method,
    signal,
    redirect: "error",
    headers: {
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(body && { "Content-Type": "application/json" }),
    },
    body: body && JSON.stringify(body),
  });
  const envelope:
    | { data: Data; error: null }
    | { data: null; error: ApiFailure } = await response.json().catch(() => {
    throw new ApiError(response.status);
  });
  if (!response.ok || envelope.error)
    throw new ApiError(response.status, envelope.error ?? undefined);
  return envelope.data;
}

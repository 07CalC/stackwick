export type Scalar = string | number | boolean | null;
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
export const operations = [
  "list",
  "view",
  "create",
  "update",
  "delete",
] as const;
export type Operation = (typeof operations)[number];
export interface Collection {
  name: string;
  kind: "base" | "auth";
  isSystem: boolean;
  fields: Field[];
  indexes: Index[];
  rules?: Partial<Record<Operation, string>>;
}
export interface Catalog {
  revision: string;
  collections: Collection[];
}
export interface Row {
  id: string;
  [field: string]: Scalar | undefined;
}
export interface RecordPage {
  items: Row[];
  page: number;
  perPage: number;
  totalItems: number;
  totalPages: number;
}

export const collectionsPath = "/api/collections";
export const adminPath = `${collectionsPath}/__admins`;
export const collectionPath = (name: string) =>
  `${collectionsPath}/${encodeURIComponent(name)}`;
export const recordPath = (name: string, id?: string) =>
  `${collectionPath(name)}/records${id === undefined ? "" : `/${encodeURIComponent(id)}`}`;

export class ApiError extends Error {
  readonly offset?: number;

  constructor(
    readonly status: number,
    readonly code: string,
    detail: { message?: string; offset?: number } = {},
  ) {
    super(detail.message ?? code);
    this.name = "ApiError";
    this.offset = detail.offset;
  }
}

export type RequestApi = <T>(
  path: string,
  options?: { method?: string; body?: unknown; signal?: AbortSignal },
) => Promise<T>;

export function requestApi(
  token?: string,
  onUnauthorized?: () => void,
): RequestApi {
  return async <T>(
    path: string,
    {
      method = "GET",
      body,
      signal,
    }: NonNullable<Parameters<RequestApi>[1]> = {},
  ) => {
    const response = await fetch(path, {
      method,
      signal,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (response.status === 204) return undefined as T;
    if (!response.ok) {
      if (response.status === 401 && token) onUnauthorized?.();
      const detail = (await response.json().catch(() => null)) as {
        error?: unknown;
        message?: unknown;
        offset?: unknown;
      } | null;
      throw new ApiError(
        response.status,
        typeof detail?.error === "string" ? detail.error : "request_failed",
        {
          message:
            typeof detail?.message === "string" ? detail.message : undefined,
          offset:
            typeof detail?.offset === "number" ? detail.offset : undefined,
        },
      );
    }
    return response.json() as Promise<T>;
  };
}

export function describeError(error: unknown): string {
  if (!(error instanceof ApiError)) {
    return error instanceof Error ? error.message : "Request failed.";
  }
  if (error.code === "invalid_rule") {
    const message = error.message.replace(/\s*\(offset \d+\)$/, "");
    return `${error.code} at offset ${error.offset ?? 0}: ${message}`;
  }
  if (error.code === "last_admin") {
    return "The last admin cannot be deleted. Add another admin first.";
  }
  if (error.status === 409) {
    return `${error.code} (${error.status}): Refresh the catalog and retry against the latest revision.`;
  }
  if (error.message !== error.code) {
    return `${error.code} (${error.status}): ${error.message}`;
  }
  return `${error.code} (${error.status})`;
}

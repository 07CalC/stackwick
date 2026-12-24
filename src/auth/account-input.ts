import {
  type FieldDefinition,
  hasOnlyKeys,
} from "../schema/collection-definition";
import { acceptsFieldValue } from "../schema/field-values";
import type {
  AccountCreateInput,
  AccountCredentials,
  AccountUpdateInput,
} from "./accounts";

interface CredentialInputError {
  field: "body" | "name" | "email" | "password";
  message: string;
}

function parseEmail(
  value: unknown,
  field?: FieldDefinition,
): string | CredentialInputError {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return {
      field: "email",
      message:
        "Enter an email address with a domain such as example.com. The address can be up to 254 characters.",
    };
  }
  if (field && !acceptsFieldValue(field, email)) {
    return {
      field: "email",
      message: "Email does not meet the collection's field checks.",
    };
  }
  return email;
}

function parsePassword(value: unknown): string | CredentialInputError {
  if (typeof value !== "string" || [...value].length < 15) {
    return {
      field: "password",
      message: "Use a password with at least 15 characters.",
    };
  }
  if (new TextEncoder().encode(value).length > 1024) {
    return {
      field: "password",
      message: "Use a password with at most 1,024 UTF-8 bytes.",
    };
  }
  return value;
}

export function parseCredentials(
  body: unknown,
  emailField?: FieldDefinition,
): AccountCredentials | CredentialInputError {
  if (!hasOnlyKeys(body, ["email", "password"])) {
    return {
      field: "body",
      message: "Send email and password in a JSON object.",
    };
  }

  const email = parseEmail(body.email, emailField);
  if (typeof email !== "string") return email;
  const password = parsePassword(body.password);
  if (typeof password !== "string") return password;
  return { email, password };
}

export function parseAccountCreateInput(
  body: unknown,
  emailField: FieldDefinition | undefined,
): AccountCreateInput | null {
  if (
    typeof body !== "object" ||
    body === null ||
    !("email" in body) ||
    !("password" in body)
  ) {
    return null;
  }
  const { email, password, ...fields } = body;
  const credentials = parseCredentials({ email, password }, emailField);
  return "field" in credentials ? null : { credentials, fields };
}

export function parseAccountUpdateInput(
  body: unknown,
  emailField: FieldDefinition | undefined,
): AccountUpdateInput | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return null;
  }
  const { email, password, ...fields } = body as Record<string, unknown>;
  const credentials: AccountUpdateInput["credentials"] = {};
  if (Object.hasOwn(body, "email")) {
    const parsed = parseEmail(email, emailField);
    if (typeof parsed !== "string") return null;
    credentials.email = parsed;
  }
  if (Object.hasOwn(body, "password")) {
    const parsed = parsePassword(password);
    if (typeof parsed !== "string") return null;
    credentials.password = parsed;
  }
  return { credentials, fields };
}

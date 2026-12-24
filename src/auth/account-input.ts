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
  const { password } = body;
  // A policy change must not invalidate an account's current password.
  if (typeof password !== "string") {
    return { field: "password", message: "Send a password as text." };
  }
  return { email, password };
}

export function parseAccountCreateInput(
  body: unknown,
  fields: readonly FieldDefinition[],
): AccountCreateInput | null {
  if (
    typeof body !== "object" ||
    body === null ||
    !("email" in body) ||
    !("password" in body)
  ) {
    return null;
  }
  const { email, password, ...recordFields } = body;
  const passwordField = fields.find(({ name }) => name === "password");
  if (!passwordField || !acceptsFieldValue(passwordField, password))
    return null;
  const credentials = parseCredentials(
    { email, password },
    fields.find(({ name }) => name === "email"),
  );
  return "field" in credentials ? null : { credentials, fields: recordFields };
}

export function parseAccountUpdateInput(
  body: unknown,
  fields: readonly FieldDefinition[],
): AccountUpdateInput | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return null;
  }
  const { email, password, ...recordFields } = body as Record<string, unknown>;
  const credentials: AccountUpdateInput["credentials"] = {};
  if (Object.hasOwn(body, "email")) {
    const parsed = parseEmail(
      email,
      fields.find(({ name }) => name === "email"),
    );
    if (typeof parsed !== "string") return null;
    credentials.email = parsed;
  }
  if (Object.hasOwn(body, "password")) {
    const passwordField = fields.find(({ name }) => name === "password");
    if (
      !passwordField ||
      typeof password !== "string" ||
      !acceptsFieldValue(passwordField, password)
    )
      return null;
    credentials.password = password;
  }
  return { credentials, fields: recordFields };
}

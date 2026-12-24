import {
  type FieldDefinition,
  hasOnlyKeys,
} from "../schema/collection-definition";
import { checkFieldValue } from "../schema/field-values";
import type { InputIssue, InputResult } from "../validation";
import type {
  AccountCreateInput,
  AccountCredentials,
  AccountUpdateInput,
} from "./accounts";

function parseEmail(
  value: unknown,
  field?: FieldDefinition,
): string | InputIssue {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return {
      field: "email",
      code: "invalid_email",
      message:
        "Enter an email address with a domain such as example.com. The address can be up to 254 characters.",
    };
  }
  const issue = field && checkFieldValue(field, email);
  if (issue) return { ...issue, field: "email" };
  return email;
}

export function parseCredentials(
  body: unknown,
  emailField?: FieldDefinition,
): InputResult<AccountCredentials> {
  if (!hasOnlyKeys(body, ["email", "password"])) {
    return {
      issue: {
        code: "invalid_object",
        message: "Send email and password in a JSON object.",
      },
    };
  }

  const email = parseEmail(body.email, emailField);
  if (typeof email !== "string") return { issue: email };
  const { password } = body;
  // A policy change must not invalidate an account's current password.
  if (typeof password !== "string") {
    return {
      issue: {
        field: "password",
        code: "invalid_type",
        message: "Send a password as text.",
      },
    };
  }
  return { value: { email, password } };
}

function passwordIssue(value: unknown, fields: readonly FieldDefinition[]) {
  const field = fields.find(({ name }) => name === "password");
  if (!field)
    throw new Error("Password field is missing from the auth catalog");
  const issue = checkFieldValue(field, value ?? null);
  return issue ? { ...issue, field: "password" } : null;
}

export function parseAccountCreateInput(
  body: unknown,
  fields: readonly FieldDefinition[],
): InputResult<AccountCreateInput> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return {
      issue: { code: "invalid_object", message: "Send a JSON object." },
    };
  }
  const { email, password, ...recordFields } = body as Record<string, unknown>;
  const issue = passwordIssue(password, fields);
  if (issue) return { issue };
  const credentials = parseCredentials(
    { email, password },
    fields.find(({ name }) => name === "email"),
  );
  return "issue" in credentials
    ? credentials
    : { value: { credentials: credentials.value, fields: recordFields } };
}

export function parseAccountUpdateInput(
  body: unknown,
  fields: readonly FieldDefinition[],
): InputResult<AccountUpdateInput> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return {
      issue: { code: "invalid_object", message: "Send a JSON object." },
    };
  }
  const { email, password, ...recordFields } = body as Record<string, unknown>;
  const credentials: AccountUpdateInput["credentials"] = {};
  if (Object.hasOwn(body, "email")) {
    const parsed = parseEmail(
      email,
      fields.find(({ name }) => name === "email"),
    );
    if (typeof parsed !== "string") return { issue: parsed };
    credentials.email = parsed;
  }
  if (Object.hasOwn(body, "password")) {
    const issue = passwordIssue(password, fields);
    if (issue) return { issue };
    credentials.password = password as string;
  }
  return { value: { credentials, fields: recordFields } };
}

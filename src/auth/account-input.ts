import { parseNewRecordValues, parseRecordChanges } from "../records/values";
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
): InputResult<string> {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  const issues: InputIssue[] = [];
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    issues.push({
      field: "email",
      code: "invalid_email",
      message: "Enter a valid email address, such as name@example.com.",
    });
  }
  const checks = field ? checkFieldValue(field, email) : [];
  if (email.length > 254 && !checks.some(({ code }) => code === "max_length")) {
    issues.push({
      field: "email",
      code: "max_length",
      message: "Email must be at most 254 characters.",
    });
  }
  issues.push(...checks.map((issue) => ({ ...issue, field: "email" })));
  return issues.length ? { issues } : { value: email };
}

export function parseCredentials(
  body: unknown,
): InputResult<AccountCredentials> {
  if (!hasOnlyKeys(body, ["email", "password"])) {
    return {
      issues: [
        {
          code: "invalid_object",
          message: "Send email and password in a JSON object.",
        },
      ],
    };
  }
  const email = parseEmail(body.email);
  if (email.issues) return email;
  const { password } = body;
  // A policy change must not invalidate an account's current password.
  if (typeof password !== "string") {
    return {
      issues: [
        {
          field: "password",
          code: "invalid_type",
          message: "Send a password as text.",
        },
      ],
    };
  }
  return { value: { email: email.value, password } };
}

function parseNewPassword(
  value: unknown,
  fields: readonly FieldDefinition[],
): InputResult<string> {
  const field = fields.find(({ name }) => name === "password");
  if (!field)
    throw new Error("Password field is missing from the auth catalog");
  const issues = checkFieldValue(field, value ?? null);
  return issues.length
    ? { issues: issues.map((issue) => ({ ...issue, field: "password" })) }
    : { value: value as string };
}

export function parseAccountCreateInput(
  body: unknown,
  catalogFields: readonly FieldDefinition[],
  writableFields: readonly FieldDefinition[],
):
  | { value: AccountCreateInput }
  | { issues: InputIssue[]; invalidCredentials: boolean } {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return {
      issues: [{ code: "invalid_object", message: "Send a JSON object." }],
      invalidCredentials: true,
    };
  }
  const { email, password, ...recordFields } = body as Record<string, unknown>;
  const parsedEmail = parseEmail(
    email,
    catalogFields.find(({ name }) => name === "email"),
  );
  const parsedPassword = parseNewPassword(password, catalogFields);
  const values = parseNewRecordValues(writableFields, recordFields);
  if (parsedEmail.issues || parsedPassword.issues || values.issues) {
    return {
      issues: [
        ...(parsedEmail.issues ?? []),
        ...(parsedPassword.issues ?? []),
        ...(values.issues ?? []),
      ],
      invalidCredentials: !!(parsedEmail.issues || parsedPassword.issues),
    };
  }
  return {
    value: {
      credentials: { email: parsedEmail.value, password: parsedPassword.value },
      values: values.value,
    },
  };
}

export function parseAccountUpdateInput(
  body: unknown,
  catalogFields: readonly FieldDefinition[],
  writableFields: readonly FieldDefinition[],
): InputResult<AccountUpdateInput> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return {
      issues: [{ code: "invalid_object", message: "Send a JSON object." }],
    };
  }
  const { email, password, ...recordFields } = body as Record<string, unknown>;
  const parsedEmail: InputResult<string | undefined> = Object.hasOwn(
    body,
    "email",
  )
    ? parseEmail(
        email,
        catalogFields.find(({ name }) => name === "email"),
      )
    : { value: undefined };
  const parsedPassword: InputResult<string | undefined> = Object.hasOwn(
    body,
    "password",
  )
    ? parseNewPassword(password, catalogFields)
    : { value: undefined };
  const changes = parseRecordChanges(writableFields, recordFields);
  if (parsedEmail.issues || parsedPassword.issues || changes.issues) {
    return {
      issues: [
        ...(parsedEmail.issues ?? []),
        ...(parsedPassword.issues ?? []),
        ...(changes.issues ?? []),
      ],
    };
  }
  return {
    value: {
      credentials: { email: parsedEmail.value, password: parsedPassword.value },
      changes: changes.value,
    },
  };
}

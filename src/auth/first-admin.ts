import { createHash, timingSafeEqual } from "node:crypto";
import { createPasswordVerifier } from "./password";

interface FirstAdminCredentials {
  email: string;
  password: string;
}

export interface FirstAdminDatabase {
  prepare(query: string): {
    first<T>(): Promise<T | null>;
    bind(...values: string[]): { first<T>(): Promise<T | null> };
  };
}

export function matchesSetupSecret(token: string, secret: string): boolean {
  const actual = createHash("sha256").update(token).digest();
  const expected = createHash("sha256").update(secret).digest();
  return timingSafeEqual(actual, expected);
}

export async function createFirstAdmin(
  db: FirstAdminDatabase,
  { email, password }: FirstAdminCredentials,
): Promise<boolean> {
  const existing = await db
    .prepare("SELECT 1 AS present FROM __admins LIMIT 1")
    .first<{ present: number }>();
  if (existing) return false;

  const verifier = await createPasswordVerifier(password);
  const now = new Date().toISOString();
  // The check inside the insert is authoritative when setup requests race.
  const created = await db
    .prepare(`
      INSERT INTO __admins (id, created_at, updated_at, email, password_verifier)
      SELECT ?, ?, ?, ?, ?
      WHERE NOT EXISTS (SELECT 1 FROM __admins)
      RETURNING id
    `)
    .bind(crypto.randomUUID(), now, now, email, verifier)
    .first<{ id: string }>();
  return created !== null;
}

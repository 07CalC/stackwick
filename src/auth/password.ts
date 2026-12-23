import { Buffer } from "node:buffer";
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

function derivePasswordKey(password: string, salt: Buffer): Promise<Buffer> {
  // The format version fixes these scrypt parameters for future verification.
  return new Promise((resolve, reject) => {
    scrypt(
      password,
      salt,
      32,
      { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (error, key) => {
        if (error) reject(error);
        else resolve(key);
      },
    );
  });
}

export async function createPasswordVerifier(
  password: string,
): Promise<string> {
  const salt = randomBytes(16);
  const hash = await derivePasswordKey(password, salt);
  return `scrypt-v1$${salt.toString("base64url")}$${hash.toString("base64url")}`;
}

export async function verifyPassword(
  password: string,
  verifier: string | undefined,
): Promise<boolean> {
  const parts = /^scrypt-v1\$([\w-]{22})\$([\w-]{43})$/.exec(verifier ?? "");
  // Run the same derivation for an unknown account.
  const salt = parts ? Buffer.from(parts[1], "base64url") : Buffer.alloc(16);
  const actual = await derivePasswordKey(password, salt);
  return (
    parts !== null &&
    timingSafeEqual(actual, Buffer.from(parts[2], "base64url"))
  );
}

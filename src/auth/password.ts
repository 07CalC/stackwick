import { randomBytes, scrypt } from "node:crypto";

export async function createPasswordVerifier(
  password: string,
): Promise<string> {
  const salt = randomBytes(16);
  // The format version fixes these scrypt parameters for future verification.
  const hash = await new Promise<string>((resolve, reject) => {
    scrypt(
      password,
      salt,
      32,
      { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (error, key) => {
        if (error) reject(error);
        else resolve(key.toString("base64url"));
      },
    );
  });
  return `scrypt-v1$${salt.toString("base64url")}$${hash}`;
}

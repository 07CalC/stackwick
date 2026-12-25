import assert from "node:assert/strict";
import { pbkdf2Sync, randomBytes, scryptSync } from "node:crypto";
import { test } from "node:test";
import {
  createPasswordVerifier,
  needsPasswordVerifierUpgrade,
  verifyPassword,
} from "../src/auth/password.ts";

const password = "correct horse battery staple";

test("new password verifiers use PBKDF2-HMAC-SHA-256 with 10,000 iterations", async () => {
  const verifier = await createPasswordVerifier(password);
  const [format, iterations, salt, hash] = verifier.split("$");
  assert.equal(format, "pbkdf2-sha256-v1");
  assert.equal(iterations, "10000");
  assert.equal(verifier.split("$").length, 4);
  assert.equal(Buffer.from(salt, "base64url").length, 16);
  assert.equal(Buffer.from(hash, "base64url").length, 32);
  assert.equal(
    pbkdf2Sync(
      password,
      Buffer.from(salt, "base64url"),
      10000,
      32,
      "sha256",
    ).toString("base64url"),
    hash,
  );
  assert.equal(await verifyPassword(password, verifier), true);
  assert.equal(await verifyPassword("wrong password", verifier), false);
});

test("PBKDF2 verifiers use fresh salts", async () => {
  const first = await createPasswordVerifier(password);
  const second = await createPasswordVerifier(password);
  assert.notEqual(first, second);
  assert.equal(await verifyPassword(password, first), true);
  assert.equal(await verifyPassword(password, second), true);
});

test("legacy scrypt-v1 verifiers remain accepted", async () => {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 32, {
    N: 32768,
    r: 8,
    p: 3,
    maxmem: 64 * 1024 * 1024,
  });
  const verifier = `scrypt-v1$${salt.toString("base64url")}$${hash.toString("base64url")}`;
  assert.equal(await verifyPassword(password, verifier), true);
  assert.equal(await verifyPassword("wrong password", verifier), false);
});

test("verifier upgrade detection covers legacy and weaker PBKDF2 verifiers", async () => {
  const current = await createPasswordVerifier(password);
  assert.equal(needsPasswordVerifierUpgrade(current), false);

  const salt = randomBytes(16);
  const legacy = `scrypt-v1$${salt.toString("base64url")}$${scryptSync(
    password,
    salt,
    32,
    { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
  ).toString("base64url")}`;
  assert.equal(needsPasswordVerifierUpgrade(legacy), true);

  const weaker = `pbkdf2-sha256-v1$5000$${salt.toString("base64url")}$${pbkdf2Sync(
    password,
    salt,
    5000,
    32,
    "sha256",
  ).toString("base64url")}`;
  assert.equal(await verifyPassword(password, weaker), true);
  assert.equal(needsPasswordVerifierUpgrade(weaker), true);
  assert.equal(needsPasswordVerifierUpgrade(undefined), false);
});

test("malformed and unsupported verifiers fail", async () => {
  const valid = await createPasswordVerifier(password);
  const [, , salt, hash] = valid.split("$");
  for (const verifier of [
    undefined,
    "",
    "scrypt-v1$invalid",
    "pbkdf2-sha256-v1$600000$short$short",
    `pbkdf2-sha256-v1$0$${salt}$${hash}`,
    `pbkdf2-sha256-v1$9000000$${salt}$${hash}`,
    `pbkdf2-sha256-v1$600000$${hash}$${salt}`,
    "argon2id$v=19$m=65536,t=3,p=4$c2FsdA$aGFzaA",
  ]) {
    assert.equal(await verifyPassword(password, verifier), false);
  }
});

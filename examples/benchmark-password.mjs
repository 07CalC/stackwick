import assert from "node:assert/strict";
import { randomBytes, scryptSync } from "node:crypto";
import {
  createPasswordVerifier,
  verifyPassword,
} from "../src/auth/password.ts";

const password = randomBytes(24).toString("base64url");
const pepper = randomBytes(32).toString("base64");
const modernVerifier = await createPasswordVerifier(password, pepper);
const [, modernIterations] = modernVerifier.split("$");

const legacySalt = randomBytes(16);
const legacyVerifier = `scrypt-v1$${legacySalt.toString("base64url")}$${scryptSync(
  password,
  legacySalt,
  32,
  { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
).toString("base64url")}`;

assert.equal(await verifyPassword(password, modernVerifier, pepper), true);
assert.equal(
  await verifyPassword("wrong password", modernVerifier, pepper),
  false,
);
assert.equal(await verifyPassword(password, legacyVerifier), true);

async function measure(label, operation, samples) {
  await operation();
  const durations = [];
  for (let index = 0; index < samples; index += 1) {
    const started = performance.now();
    await operation();
    durations.push(performance.now() - started);
  }
  durations.sort((left, right) => left - right);
  return {
    label,
    median: durations[Math.floor(durations.length / 2)],
    min: durations[0],
    max: durations[durations.length - 1],
    samples,
  };
}

const measurements = [
  await measure(
    `pbkdf2-sha256-pepper-v1 verify (${modernIterations} iterations)`,
    () => verifyPassword(password, modernVerifier, pepper),
    5,
  ),
  await measure(
    "pbkdf2-sha256-pepper-v1 create verifier",
    () => createPasswordVerifier(password, pepper),
    5,
  ),
  await measure(
    "scrypt-v1 verify (legacy)",
    () => verifyPassword(password, legacyVerifier),
    3,
  ),
];

console.log(`Node ${process.version}, generated 24-byte password`);
for (const row of measurements) {
  console.log(
    `${row.label}: median ${row.median.toFixed(1)} ms ` +
      `(min ${row.min.toFixed(1)}, max ${row.max.toFixed(1)}; ${row.samples} runs)`,
  );
}
const pbkdf2Verify = measurements[0];
const legacyVerify = measurements[2];
console.log(
  `Verification speedup vs legacy scrypt-v1: ${(
    legacyVerify.median / pbkdf2Verify.median
  ).toFixed(1)}x`,
);

import { createHash, createHmac, randomBytes, scrypt as scryptCallback, scryptSync, timingSafeEqual } from "node:crypto";

/** OWASP's minimum scrypt profile (N=2^17 is preferred; 2^15 keeps sign-in under ~100 ms on small hosts). */
const SCRYPT = { N: 32768, r: 8, p: 1, keyLength: 64, maxmem: 64 * 1024 * 1024 } as const;
const MIN_PASSWORD_LENGTH = 12;
const MAX_PASSWORD_LENGTH = 128;

export function passwordPolicyError(password: string, email?: string): string | undefined {
  if (password.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (password.length > MAX_PASSWORD_LENGTH) return `Use at most ${MAX_PASSWORD_LENGTH} characters.`;
  if (email && password.toLowerCase() === email.trim().toLowerCase()) return "The password cannot be your email address.";
  return undefined;
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const derived = scryptSync(password, salt, SCRYPT.keyLength, SCRYPT);
  return ["scrypt", SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString("base64url"), derived.toString("base64url")].join("$");
}

function derive(password: string, salt: Buffer, keyLength: number, n: number, r: number, p: number): Promise<Buffer> {
  return new Promise((resolve, reject) => scryptCallback(password, salt, keyLength, { N: n, r, p, maxmem: SCRYPT.maxmem }, (error, key) => error ? reject(error) : resolve(key)));
}

/** Always performs one scrypt derivation, so unknown accounts and wrong passwords take the same time. */
export async function verifyPassword(password: string, stored: string | undefined): Promise<boolean> {
  const parts = (stored ?? DUMMY_HASH).split("$");
  const [scheme, n, r, p, salt, hash] = parts;
  if (scheme !== "scrypt" || !n || !r || !p || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64url");
  const actual = await derive(password, Buffer.from(salt, "base64url"), expected.length, Number(n), Number(r), Number(p));
  return stored !== undefined && actual.length === expected.length && timingSafeEqual(actual, expected);
}

const DUMMY_HASH = hashPassword(randomBytes(18).toString("base64url"));

export function newOpaqueToken(prefix: string): string {
  return `${prefix}_${randomBytes(32).toString("base64url")}`;
}

/** Session and API-key secrets are stored only as SHA-256 digests, so a database read cannot replay them. */
export function digestToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

const TOTP_STEP_SECONDS = 30;

export function newTotpSecret(): string {
  return randomBytes(20).toString("hex");
}

export function totpStep(nowMs: number): number {
  return Math.floor(nowMs / 1000 / TOTP_STEP_SECONDS);
}

/** RFC 6238 one-time code (HMAC-SHA1, 30 second step, 6 digits) from a hex secret. */
export function totpCode(secretHex: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", Buffer.from(secretHex, "hex")).update(counter).digest();
  const offset = mac[mac.length - 1]! & 0x0f;
  const value = ((mac[offset]! & 0x7f) << 24) | (mac[offset + 1]! << 16) | (mac[offset + 2]! << 8) | mac[offset + 3]!;
  return String(value % 1_000_000).padStart(6, "0");
}

/** Accepts the current step and one either side for clock drift; returns the matched step so it can be spent once. */
export function matchTotp(secretHex: string, code: string, nowMs: number): number | undefined {
  const current = totpStep(nowMs);
  for (const step of [current, current - 1, current + 1]) {
    const expected = Buffer.from(totpCode(secretHex, step));
    const given = Buffer.from(code);
    if (given.length === expected.length && timingSafeEqual(given, expected)) return step;
  }
  return undefined;
}

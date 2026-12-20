import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";

const ALGO = "aes-256-gcm";
const IV_LEN = 12;
const KEY_LEN = 32;
const SALT = "cabinet-studio";
const INFO = "ai-key-wrap-v1";

export interface SealedSecret {
  v: 1;
  iv: string;
  wrappedKey: string;
  keyIv: string;
  data: string;
}

function deriveKEK(secret: string): Buffer {
  const raw = Buffer.from(secret, "base64");
  if (raw.length < KEY_LEN) throw new Error("AI_SECRET is missing or too short.");
  return hkdf(raw, SALT, INFO, KEY_LEN);
}

function hkdf(ikm: Buffer, salt: string, info: string, length: number): Buffer {
  return Buffer.from(hkdfSync("sha256", ikm, salt, info, length));
}

function encrypt(plain: Buffer, key: Buffer): { iv: string; data: string } {
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv(ALGO, key, iv);
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
  return { iv: iv.toString("base64"), data: encrypted.toString("base64") };
}

function decrypt(data: string, iv: string, key: Buffer): Buffer {
  const decipher = createDecipheriv(ALGO, key, Buffer.from(iv, "base64"));
  const buf = Buffer.from(data, "base64");
  const tag = buf.subarray(-16);
  const ct = buf.subarray(0, -16);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]);
}

export function seal(plain: string, secret: string): SealedSecret {
  const kek = deriveKEK(secret);
  const dataKey = randomBytes(KEY_LEN);
  const { iv, data } = encrypt(Buffer.from(plain, "utf-8"), dataKey);
  const { iv: keyIv, data: wrappedKey } = encrypt(dataKey, kek);
  return { v: 1, iv, wrappedKey, keyIv, data };
}

export function open(sealed: SealedSecret, secret: string): string {
  if (!sealed || sealed.v !== 1 || !sealed.iv || !sealed.wrappedKey || !sealed.keyIv || !sealed.data) {
    throw new Error("The stored key could not be read.");
  }
  try {
    const kek = deriveKEK(secret);
    const dataKey = decrypt(sealed.wrappedKey, sealed.keyIv, kek);
    return decrypt(sealed.data, sealed.iv, dataKey).toString("utf-8");
  } catch {
    throw new Error("The stored key could not be read.");
  }
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("base64url");
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function last4(key: string): string {
  const trimmed = key.trim();
  return trimmed.length < 8 ? "" : trimmed.slice(-4);
}

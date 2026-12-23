import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(scryptCb) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

const PARAMS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const KEY_LEN = 64;

/**
 * Hash a password with scrypt (memory-hard, in Node core — no native deps).
 * Format: scrypt$N$r$p$saltHex$hashHex
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await scrypt(password.normalize("NFKC"), salt, KEY_LEN, PARAMS);
  return ["scrypt", PARAMS.N, PARAMS.r, PARAMS.p, salt.toString("hex"), derived.toString("hex")].join("$");
}

export async function verifyPassword(password: string, stored: string | null | undefined): Promise<boolean> {
  if (!stored) return false;
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, nRaw, rRaw, pRaw, saltHex, hashHex] = parts;
  const N = Number(nRaw);
  const r = Number(rRaw);
  const p = Number(pRaw);
  if (!Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p)) return false;
  try {
    const expected = Buffer.from(hashHex, "hex");
    const derived = await scrypt(password.normalize("NFKC"), Buffer.from(saltHex, "hex"), expected.length, {
      N,
      r,
      p,
      maxmem: 128 * 1024 * 1024,
    });
    if (derived.length !== expected.length) return false;
    return timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export interface PasswordPolicyResult {
  ok: boolean;
  message?: string;
}

/** Server-side password policy: length over complexity, plus a small deny list. */
export function checkPasswordPolicy(password: string): PasswordPolicyResult {
  if (password.length < 8) return { ok: false, message: "A senha precisa de ao menos 8 caracteres." };
  if (password.length > 200) return { ok: false, message: "Senha excessivamente longa." };
  const weak = ["12345678", "password", "senha123", "ludatom", "qwertyui", "11111111", "iloveyou"];
  if (weak.includes(password.toLowerCase())) return { ok: false, message: "Escolha uma senha menos previsível." };
  if (/^(.)\1+$/.test(password)) return { ok: false, message: "Escolha uma senha menos previsível." };
  return { ok: true };
}

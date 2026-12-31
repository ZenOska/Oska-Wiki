/**
 * AES-256-GCM Secret Encryption Utility (zero external deps, Node 22)
 * Used to encrypt each RBAC user's personal GitHub PAT at rest in Neon Postgres.
 * Key source: APP_ENCRYPTION_KEY (32 bytes encoded as 64-char hex or base64).
 */
import crypto from 'node:crypto';

const ALGO = 'aes-256-gcm';
const IV_BYTES = 12;
const VERSION = 'v1';

function parseKey(raw) {
  const s = String(raw || '').trim();
  if (!s) throw new Error('APP_ENCRYPTION_KEY is not configured.');
  let buf;
  if (/^[0-9a-f]{64}$/i.test(s)) {
    buf = Buffer.from(s, 'hex');
  } else {
    buf = Buffer.from(s, 'base64');
  }
  if (buf.length !== 32) {
    throw new Error('APP_ENCRYPTION_KEY must decode to exactly 32 bytes (64 hex chars or 44 base64 chars).');
  }
  return buf;
}

export function encryptSecret(plaintext, rawKey = process.env.APP_ENCRYPTION_KEY) {
  const value = String(plaintext || '');
  if (!value) throw new Error('Cannot encrypt empty secret.');
  const key = parseKey(rawKey);
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${VERSION}:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptSecret(envelope, rawKey = process.env.APP_ENCRYPTION_KEY) {
  const parts = String(envelope || '').split(':');
  if (parts.length !== 4 || parts[0] !== VERSION) {
    throw new Error('Malformed encrypted secret envelope.');
  }
  const key = parseKey(rawKey);
  const iv = Buffer.from(parts[1], 'base64');
  const tag = Buffer.from(parts[2], 'base64');
  const ciphertext = Buffer.from(parts[3], 'base64');
  const decipher = crypto.createDecipheriv(ALGO, key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

export function maskToken(token) {
  const s = String(token || '').trim();
  if (s.length < 4) return '••••';
  return `••••${s.slice(-4)}`;
}

export function detectTokenType(token) {
  const s = String(token || '').trim();
  if (s.startsWith('github_pat_')) return 'fine-grained';
  if (s.startsWith('ghp_')) return 'classic';
  if (s.startsWith('gho_')) return 'oauth';
  return 'unknown';
}

export function generateEncryptionKeyHex() {
  return crypto.randomBytes(32).toString('hex');
}

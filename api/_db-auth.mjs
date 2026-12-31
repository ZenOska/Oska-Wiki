import crypto from 'node:crypto';
import { SESSION_COOKIE, SESSION_TTL_MS, parseCookies, sha256 } from '../server/auth.mjs';
import { decryptSecret } from '../server/crypto.mjs';
import { appendDbAudit, getSql, isDbConfigured } from '../server/db.mjs';

export function buildCookieHeader(rawToken, maxAgeSec = Math.floor(SESSION_TTL_MS / 1000)) {
  const isSecure = String(process.env.VERCEL || process.env.COOKIE_SECURE || '').toLowerCase() === '1'
    || String(process.env.COOKIE_SECURE || '').toLowerCase() === 'true';
  const attrs = [
    `${SESSION_COOKIE}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`,
  ];
  if (isSecure) attrs.push('Secure');
  return attrs.join('; ');
}

export async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return req.body ? JSON.parse(req.body) : {};
  const chunks = [];
  for await (const ch of req) chunks.push(ch);
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

export function sanitizeDbUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    role: u.role,
    displayLabel: u.display_label || u.id,
    githubHandle: u.github_handle || '',
    aliasOf: u.alias_of || null,
    permissions: Array.isArray(u.permissions) ? u.permissions : [],
    disabled: Boolean(u.disabled),
    mustResetPasswordOnFirstLogin: Boolean(u.must_reset_pw),
    passwordUpdatedAt: u.password_updated_at || null,
    createdAt: u.created_at || null,
  };
}

export async function createDbSession(user) {
  const sql = getSql();
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = sha256(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  await sql`
    INSERT INTO sessions (token_hash, user_id, session_version, expires_at)
    VALUES (${tokenHash}, ${user.id}, ${user.session_version || 1}, ${expiresAt})
  `;
  return rawToken;
}

export async function destroyDbSession(rawToken) {
  if (!rawToken || !isDbConfigured()) return;
  const sql = getSql();
  await sql`DELETE FROM sessions WHERE token_hash = ${sha256(rawToken)}`;
}

export async function resolveDbSession(req) {
  if (!isDbConfigured()) return null;
  const cookies = parseCookies(req.headers?.cookie || '');
  const rawToken = cookies[SESSION_COOKIE];
  if (!rawToken) return null;
  const sql = getSql();
  const rows = await sql`
    SELECT u.*, s.session_version AS sess_ver, s.expires_at
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ${sha256(rawToken)}
    LIMIT 1
  `;
  if (rows.length === 0) return null;
  const row = rows[0];
  if (row.disabled) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    await destroyDbSession(rawToken);
    return null;
  }
  if (Number(row.sess_ver) !== Number(row.session_version)) return null;
  return { user: row, rawToken };
}

/**
 * Strictly decrypts ONLY the specified RBAC user's own GitHub PAT.
 * Zero cross-user fallback or sharing.
 */
export async function getDecryptedUserPat(userId) {
  if (!userId || !isDbConfigured() || !process.env.APP_ENCRYPTION_KEY) return null;
  const sql = getSql();
  const rows = await sql`
    SELECT encrypted_token FROM user_github_credentials WHERE user_id = ${String(userId).toLowerCase()} LIMIT 1
  `;
  if (rows.length === 0) return null;
  try {
    return decryptSecret(rows[0].encrypted_token);
  } catch {
    return null;
  }
}

export { appendDbAudit, isDbConfigured };

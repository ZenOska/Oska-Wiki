import { verifyPassword } from '../../../server/auth.mjs';
import { getSql, isDbConfigured } from '../../../server/db.mjs';
import { appendDbAudit, buildCookieHeader, createDbSession, readJsonBody, sanitizeDbUser } from '../../_db-auth.mjs';
import { sendJson } from '../../_shared.mjs';

export default async function handler(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed. Use POST.' });
  if (!isDbConfigured()) {
    return sendJson(res, 503, { error: 'Neon Postgres (DATABASE_URL) is not configured yet on this deployment.' });
  }
  let body;
  try { body = await readJsonBody(req); } catch { return sendJson(res, 400, { error: 'Invalid JSON body.' }); }

  const userId = String(body.username || body.userId || '').trim().toLowerCase();
  const password = String(body.password || '');
  if (!userId || !password) return sendJson(res, 400, { error: 'Username and password are required.' });

  const sql = getSql();
  const rows = await sql`SELECT * FROM users WHERE id = ${userId} LIMIT 1`;
  const user = rows[0] || null;
  if (!user || user.disabled || !verifyPassword(password, user.password_hash)) {
    await appendDbAudit(userId || 'unknown', 'auth.login.failed', {
      reason: user?.disabled ? 'disabled' : 'invalid_credentials',
    });
    return sendJson(res, 401, { error: 'Invalid username or password.' });
  }

  const rawToken = await createDbSession(user);
  await appendDbAudit(user.id, 'auth.login.succeeded', { role: user.role });
  res.setHeader('Set-Cookie', buildCookieHeader(rawToken));
  return sendJson(res, 200, { ok: true, user: sanitizeDbUser(user) });
}

import { hashPassword, verifyPassword } from '../../../server/auth.mjs';
import { getSql, isDbConfigured } from '../../../server/db.mjs';
import { appendDbAudit, buildCookieHeader, createDbSession, readJsonBody, resolveDbSession, sanitizeDbUser } from '../../_db-auth.mjs';
import { sendJson } from '../../_shared.mjs';

export default async function handler(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed. Use POST.' });
  if (!isDbConfigured()) return sendJson(res, 503, { error: 'DATABASE_URL is not configured.' });

  const session = await resolveDbSession(req);
  if (!session) return sendJson(res, 401, { error: 'Authentication required.' });

  let body;
  try { body = await readJsonBody(req); } catch { return sendJson(res, 400, { error: 'Invalid JSON body.' }); }
  const newPassword = String(body.newPassword || '');
  if (newPassword.length < 12) return sendJson(res, 400, { error: 'New password must be at least 12 characters.' });

  if (!session.user.must_reset_pw && !verifyPassword(String(body.currentPassword || ''), session.user.password_hash)) {
    return sendJson(res, 401, { error: 'Current password is incorrect.' });
  }

  const sql = getSql();
  const nextHash = hashPassword(newPassword);
  const nextVer = Number(session.user.session_version || 1) + 1;
  const updatedRows = await sql`
    UPDATE users
    SET password_hash = ${nextHash},
        must_reset_pw = FALSE,
        session_version = ${nextVer},
        password_updated_at = NOW()
    WHERE id = ${session.user.id}
    RETURNING *
  `;
  await sql`DELETE FROM sessions WHERE user_id = ${session.user.id}`;
  const freshToken = await createDbSession(updatedRows[0]);
  await appendDbAudit(session.user.id, 'auth.password.reset', { selfService: true });
  res.setHeader('Set-Cookie', buildCookieHeader(freshToken));
  return sendJson(res, 200, { ok: true, user: sanitizeDbUser(updatedRows[0]) });
}

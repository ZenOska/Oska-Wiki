import { generateTempPassword, hashPassword } from '../../../../server/auth.mjs';
import { getSql, isDbConfigured } from '../../../../server/db.mjs';
import { appendDbAudit, readJsonBody, resolveDbSession } from '../../../_db-auth.mjs';
import { sendJson } from '../../../_shared.mjs';

export default async function handler(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed. Use POST.' });
  if (!isDbConfigured()) return sendJson(res, 503, { error: 'DATABASE_URL is not configured.' });

  const session = await resolveDbSession(req);
  if (!session) return sendJson(res, 401, { error: 'Authentication required.' });
  if (session.user.role !== 'superadmin') {
    await appendDbAudit(session.user.id, 'admin.access.denied', { path: '/api/admin/users/reset' });
    return sendJson(res, 403, { error: 'Superadmin access required (inkesk only).' });
  }

  let body;
  try { body = await readJsonBody(req); } catch { return sendJson(res, 400, { error: 'Invalid JSON body.' }); }
  const targetId = String(body.userId || '').trim().toLowerCase();
  if (!targetId) return sendJson(res, 400, { error: 'userId is required.' });

  const sql = getSql();
  const rows = await sql`SELECT id, session_version FROM users WHERE id = ${targetId} LIMIT 1`;
  if (rows.length === 0) return sendJson(res, 404, { error: 'User not found.' });

  const tempPassword = generateTempPassword();
  const nextHash = hashPassword(tempPassword);
  const nextVer = Number(rows[0].session_version || 1) + 1;

  await sql`
    UPDATE users
    SET password_hash = ${nextHash},
        must_reset_pw = TRUE,
        session_version = ${nextVer},
        password_updated_at = NOW()
    WHERE id = ${targetId}
  `;
  await sql`DELETE FROM sessions WHERE user_id = ${targetId}`;
  await appendDbAudit(session.user.id, 'admin.user.password_reset', { targetUser: targetId });

  // Returned ONCE to superadmin — never stored or logged in plaintext
  return sendJson(res, 200, { ok: true, userId: targetId, temporaryPassword: tempPassword });
}

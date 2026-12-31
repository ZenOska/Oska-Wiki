import { getSql, isDbConfigured } from '../../../../server/db.mjs';
import { appendDbAudit, readJsonBody, resolveDbSession, sanitizeDbUser } from '../../../_db-auth.mjs';
import { sendJson } from '../../../_shared.mjs';

export default async function handler(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed. Use POST.' });
  if (!isDbConfigured()) return sendJson(res, 503, { error: 'DATABASE_URL is not configured.' });

  const session = await resolveDbSession(req);
  if (!session) return sendJson(res, 401, { error: 'Authentication required.' });
  if (session.user.role !== 'superadmin') {
    await appendDbAudit(session.user.id, 'admin.access.denied', { path: '/api/admin/users/status' });
    return sendJson(res, 403, { error: 'Superadmin access required (inkesk only).' });
  }

  let body;
  try { body = await readJsonBody(req); } catch { return sendJson(res, 400, { error: 'Invalid JSON body.' }); }
  const targetId = String(body.userId || '').trim().toLowerCase();
  if (!targetId) return sendJson(res, 400, { error: 'userId is required.' });
  if (targetId === session.user.id) {
    return sendJson(res, 400, { error: 'Cannot disable your own active superadmin account.' });
  }

  const disabled = Boolean(body.disabled);
  const sql = getSql();
  const rows = await sql`SELECT * FROM users WHERE id = ${targetId} LIMIT 1`;
  if (rows.length === 0) return sendJson(res, 404, { error: 'User not found.' });

  const nextVer = disabled ? Number(rows[0].session_version || 1) + 1 : Number(rows[0].session_version || 1);
  const updated = await sql`
    UPDATE users
    SET disabled = ${disabled},
        session_version = ${nextVer}
    WHERE id = ${targetId}
    RETURNING *
  `;
  if (disabled) await sql`DELETE FROM sessions WHERE user_id = ${targetId}`;
  await appendDbAudit(session.user.id, disabled ? 'admin.user.disabled' : 'admin.user.enabled', { targetUser: targetId });
  return sendJson(res, 200, { ok: true, user: sanitizeDbUser(updated[0]) });
}

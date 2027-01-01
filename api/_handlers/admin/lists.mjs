import { getSql, isDbConfigured } from '../../../server/db.mjs';
import { appendDbAudit, resolveDbSession } from '../../_db-auth.mjs';
import { sendJson } from '../../_shared.mjs';

export async function handleAdminUsers(req, res) {
  if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed.' });
  if (!isDbConfigured()) return sendJson(res, 503, { error: 'DATABASE_URL is not configured.' });
  const session = await resolveDbSession(req);
  if (!session) return sendJson(res, 401, { error: 'Authentication required.' });
  if (session.user.role !== 'superadmin') {
    await appendDbAudit(session.user.id, 'admin.access.denied', { path: '/api/admin/users' });
    return sendJson(res, 403, { error: 'Superadmin access required (inkesk only).' });
  }
  const sql = getSql();
  const [users, sessCounts] = await Promise.all([
    sql`SELECT id, role, display_label, github_handle, alias_of, disabled, must_reset_pw, password_updated_at FROM users ORDER BY (role = 'superadmin') DESC, id ASC`,
    sql`SELECT user_id, COUNT(*)::int AS active_sessions FROM sessions WHERE expires_at > NOW() GROUP BY user_id`,
  ]);
  const sessMap = new Map(sessCounts.map((s) => [s.user_id, s.active_sessions]));
  return sendJson(res, 200, {
    users: users.map((u) => ({
      id: u.id,
      role: u.role,
      displayLabel: u.display_label,
      githubHandle: u.github_handle,
      aliasOf: u.alias_of || null,
      disabled: Boolean(u.disabled),
      activeSessions: sessMap.get(u.id) || 0,
      mustResetPasswordOnFirstLogin: Boolean(u.must_reset_pw),
      passwordUpdatedAt: u.password_updated_at,
    })),
  });
}

export async function handleAdminAudit(req, res) {
  if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed.' });
  if (!isDbConfigured()) return sendJson(res, 503, { error: 'DATABASE_URL is not configured.' });
  const session = await resolveDbSession(req);
  if (!session) return sendJson(res, 401, { error: 'Authentication required.' });
  if (session.user.role !== 'superadmin') {
    await appendDbAudit(session.user.id, 'admin.access.denied', { path: '/api/admin/audit' });
    return sendJson(res, 403, { error: 'Superadmin access required (inkesk only).' });
  }
  const urlObj = new URL(req.url || '/', 'http://localhost');
  const limit = Math.min(500, Math.max(1, Number(urlObj.searchParams.get('limit') || 40)));
  const sql = getSql();
  const rows = await sql`SELECT timestamp, actor, action, details_json FROM audit_log ORDER BY timestamp DESC LIMIT ${limit}`;
  return sendJson(res, 200, {
    entries: rows.map((r) => ({ timestamp: r.timestamp, actor: r.actor, action: r.action, ...(r.details_json || {}) })),
  });
}

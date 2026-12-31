import { getSql, isDbConfigured } from '../../../server/db.mjs';
import { appendDbAudit, resolveDbSession } from '../../_db-auth.mjs';
import { createVercelFeedService, sendJson } from '../../_shared.mjs';

export default async function handler(req, res) {
  if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed.' });
  if (!isDbConfigured()) return sendJson(res, 503, { error: 'DATABASE_URL is not configured.' });

  const session = await resolveDbSession(req);
  if (!session) return sendJson(res, 401, { error: 'Authentication required.' });
  if (session.user.role !== 'superadmin') {
    await appendDbAudit(session.user.id, 'admin.access.denied', { path: '/api/admin/team-overview' });
    return sendJson(res, 403, { error: 'Superadmin access required (inkesk only).' });
  }

  const sql = getSql();
  const [users, creds, sessCounts, audits] = await Promise.all([
    sql`SELECT id, role, display_label, github_handle, alias_of, disabled, must_reset_pw, password_updated_at FROM users ORDER BY (role = 'superadmin') DESC, id ASC`,
    sql`SELECT user_id, github_login, token_type, masked_hint, scopes, expires_at, rate_limit_remaining, verified_at FROM user_github_credentials`,
    sql`SELECT user_id, COUNT(*)::int AS active_sessions FROM sessions WHERE expires_at > NOW() GROUP BY user_id`,
    sql`SELECT timestamp, actor, action, details_json FROM audit_log ORDER BY timestamp DESC LIMIT 200`,
  ]);

  const credMap = new Map(creds.map((c) => [c.user_id, c]));
  const sessMap = new Map(sessCounts.map((s) => [s.user_id, s.active_sessions]));
  const actionsByActor = new Map();
  for (const a of audits) {
    const key = String(a.actor || '').toLowerCase();
    if (!actionsByActor.has(key)) actionsByActor.set(key, []);
    const list = actionsByActor.get(key);
    if (list.length < 5) list.push({ timestamp: a.timestamp, actor: a.actor, action: a.action, ...(a.details_json || {}) });
  }

  const feedService = createVercelFeedService();
  const tracker = feedService.buildTrackerPayload({
    publicOnly: false,
    viewerId: session.user.id,
    viewerRole: session.user.role,
  });
  const personById = new Map((tracker.byPerson || []).filter((p) => p.isTeam && p.rbacId).map((p) => [p.rbacId, p]));

  const members = users.map((u) => {
    const c = credMap.get(u.id);
    const trk = personById.get(u.id);
    return {
      id: u.id,
      displayLabel: u.display_label,
      role: u.role,
      githubHandle: u.github_handle,
      aliasOf: u.alias_of || null,
      disabled: Boolean(u.disabled),
      activeSessions: sessMap.get(u.id) || 0,
      mustResetPasswordOnFirstLogin: Boolean(u.must_reset_pw),
      passwordUpdatedAt: u.password_updated_at,
      pat: c
        ? {
            configured: true,
            source: 'neon-encrypted-vault',
            githubLogin: c.github_login,
            tokenType: c.token_type,
            maskedHint: c.masked_hint,
            scopes: c.scopes || [],
            expiresAt: c.expires_at,
            rateLimitRemaining: c.rate_limit_remaining,
            verifiedAt: c.verified_at,
          }
        : {
            configured: false,
            source: 'none',
            githubLogin: null,
            tokenType: null,
            maskedHint: null,
            scopes: [],
            expiresAt: null,
            rateLimitRemaining: null,
            verifiedAt: null,
          },
      metrics: {
        prsOpened: trk?.prsOpened || 0,
        prsOpen: trk?.prsOpen || 0,
        prsUnreviewed: trk?.prsUnreviewed || 0,
        prsReviewed: trk?.prsReviewed || 0,
        prsMerged: trk?.prsMerged || 0,
        prsReviewedByThem: trk?.prsReviewedByThem || 0,
        reviewRequestsPending: trk?.reviewRequestsPending || 0,
        issuesOpened: trk?.issuesOpened || 0,
        issuesOpen: trk?.issuesOpen || 0,
        issuesAssignedOpen: trk?.issuesAssignedOpen || 0,
      },
      recentActions: actionsByActor.get(u.id) || [],
    };
  });

  return sendJson(res, 200, {
    generatedAt: new Date().toISOString(),
    serverGithubConfigured: Boolean(process.env.GITHUB_TOKEN),
    members,
  });
}

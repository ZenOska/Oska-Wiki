import { isDbConfigured, resolveDbSession, sanitizeDbUser } from '../../_db-auth.mjs';
import { sendJson } from '../../_shared.mjs';

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }
  if (!isDbConfigured()) {
    return sendJson(res, 200, {
      authenticated: false,
      authRequired: false,
      usersBootstrapped: false,
      persistenceMode: 'browser-local',
      serverGithubConfigured: Boolean(process.env.GITHUB_TOKEN),
      user: null,
    });
  }
  const session = await resolveDbSession(req);
  const authRequired = String(process.env.AUTH_REQUIRED || 'true').toLowerCase() === 'true';
  return sendJson(res, 200, {
    authenticated: Boolean(session),
    authMode: session ? 'neon-session' : 'none',
    authRequired,
    usersBootstrapped: true,
    persistenceMode: 'neon-postgres',
    serverGithubConfigured: Boolean(process.env.GITHUB_TOKEN),
    user: session ? sanitizeDbUser(session.user) : null,
  });
}

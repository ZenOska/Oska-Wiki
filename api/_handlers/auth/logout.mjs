import { appendDbAudit, buildCookieHeader, destroyDbSession, resolveDbSession } from '../../_db-auth.mjs';
import { sendJson } from '../../_shared.mjs';

export default async function handler(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed. Use POST.' });
  const session = await resolveDbSession(req);
  if (session?.rawToken) await destroyDbSession(session.rawToken);
  if (session?.user) await appendDbAudit(session.user.id, 'auth.logout');
  res.setHeader('Set-Cookie', buildCookieHeader('', 0));
  return sendJson(res, 200, { ok: true });
}

import { isDbConfigured, readJsonBody, resolveDbSession } from '../_db-auth.mjs';
import { getWikiDoc, putWikiDoc } from '../_docs.mjs';
import { sendJson } from '../_shared.mjs';

export default async function handler(req, res) {
  if (!isDbConfigured()) return sendJson(res, 200, { workspace: null });
  const session = await resolveDbSession(req);
  if (!session) return sendJson(res, 401, { error: 'Authentication required.' });
  if (session.user.must_reset_pw) return sendJson(res, 403, { error: 'Reset your temporary password first.' });

  const docKey = `workspace:${session.user.id}`;
  if (req.method === 'GET') {
    const workspace = await getWikiDoc(docKey, null);
    return sendJson(res, 200, { workspace });
  }
  if (req.method === 'PUT') {
    let body;
    try { body = await readJsonBody(req); } catch { return sendJson(res, 400, { error: 'Invalid JSON body.' }); }
    const saved = { ...body, savedAt: new Date().toISOString(), userId: session.user.id };
    await putWikiDoc(docKey, saved, session.user.id);
    return sendJson(res, 200, { ok: true });
  }
  return sendJson(res, 405, { error: 'Method not allowed.' });
}

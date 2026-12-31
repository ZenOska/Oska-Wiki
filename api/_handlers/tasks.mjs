import { appendDbAudit, isDbConfigured, readJsonBody, resolveDbSession } from '../_db-auth.mjs';
import { getWikiDoc, putWikiDoc, readSeedJson } from '../_docs.mjs';
import { sendJson } from '../_shared.mjs';

const DOC_KEY = 'tasks';

export default async function handler(req, res) {
  if (!isDbConfigured()) {
    return sendJson(res, 503, { error: 'DATABASE_URL is not configured.' });
  }
  const session = await resolveDbSession(req);
  if (!session) return sendJson(res, 401, { error: 'Authentication required.' });
  if (session.user.must_reset_pw) return sendJson(res, 403, { error: 'Reset your temporary password first.' });

  if (req.method === 'GET') {
    const seed = readSeedJson('src/data/tasks.json', { version: 1, lists: [], items: [] });
    const tasks = await getWikiDoc(DOC_KEY, seed);
    return sendJson(res, 200, { tasks });
  }

  if (req.method === 'PUT') {
    let body;
    try { body = await readJsonBody(req); } catch { return sendJson(res, 400, { error: 'Invalid JSON body.' }); }
    const lists = Array.isArray(body?.lists) ? body.lists : [];
    const items = Array.isArray(body?.items) ? body.items : [];
    const next = {
      version: 1,
      lists,
      items,
      updatedAt: new Date().toISOString(),
      updatedBy: session.user.id,
    };
    await putWikiDoc(DOC_KEY, next, session.user.id);
    await appendDbAudit(session.user.id, 'tasks.updated', { lists: lists.length, items: items.length });
    return sendJson(res, 200, { ok: true, tasks: next });
  }

  return sendJson(res, 405, { error: 'Method not allowed.' });
}

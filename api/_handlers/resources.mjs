import { appendDbAudit, isDbConfigured, readJsonBody, resolveDbSession } from '../_db-auth.mjs';
import { getWikiDoc, putWikiDoc, readSeedJson } from '../_docs.mjs';
import { sendJson } from '../_shared.mjs';

const DOC_KEY = 'resources';

export default async function handler(req, res) {
  if (!isDbConfigured()) {
    return sendJson(res, 503, { error: 'DATABASE_URL is not configured.' });
  }
  const session = await resolveDbSession(req);
  if (!session) return sendJson(res, 401, { error: 'Authentication required.' });
  if (session.user.must_reset_pw) return sendJson(res, 403, { error: 'Reset your temporary password first.' });

  if (req.method === 'GET') {
    const seed = readSeedJson('src/data/resources.json', { version: 2, categories: [], groups: [], items: [] });
    const resources = await getWikiDoc(DOC_KEY, seed);
    return sendJson(res, 200, { resources });
  }

  if (req.method === 'PUT') {
    let body;
    try { body = await readJsonBody(req); } catch { return sendJson(res, 400, { error: 'Invalid JSON body.' }); }
    const next = {
      version: Number(body?.version || 2),
      categories: Array.isArray(body?.categories) ? body.categories : [],
      groups: Array.isArray(body?.groups) ? body.groups : [],
      items: Array.isArray(body?.items) ? body.items : [],
      updatedAt: new Date().toISOString(),
      updatedBy: session.user.id,
    };
    await putWikiDoc(DOC_KEY, next, session.user.id);
    await appendDbAudit(session.user.id, 'resources.updated', {
      categories: next.categories.length,
      groups: next.groups.length,
      items: next.items.length,
    });
    return sendJson(res, 200, { ok: true, resources: next });
  }

  return sendJson(res, 405, { error: 'Method not allowed.' });
}

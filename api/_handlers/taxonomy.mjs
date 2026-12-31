import { appendDbAudit, isDbConfigured, readJsonBody, resolveDbSession } from '../_db-auth.mjs';
import { getWikiDoc, putWikiDoc, readSeedJson } from '../_docs.mjs';
import { sendJson } from '../_shared.mjs';

const DOC_KEY = 'taxonomy';

export default async function handler(req, res) {
  if (!isDbConfigured()) {
    return sendJson(res, 503, { error: 'DATABASE_URL is not configured.' });
  }
  const session = await resolveDbSession(req);
  if (!session) return sendJson(res, 401, { error: 'Authentication required.' });
  if (session.user.must_reset_pw) return sendJson(res, 403, { error: 'Reset your temporary password first.' });

  if (req.method === 'GET') {
    const seed = readSeedJson('src/data/taxonomy.json', { version: 1, groups: [], hiddenProjectIds: [], pinnedProjectIds: [], projectRenames: {} });
    const taxonomy = await getWikiDoc(DOC_KEY, seed);
    return sendJson(res, 200, { taxonomy });
  }

  if (req.method === 'PUT') {
    let body;
    try { body = await readJsonBody(req); } catch { return sendJson(res, 400, { error: 'Invalid JSON body.' }); }
    const next = {
      ...body,
      groups: Array.isArray(body?.groups) ? body.groups : [],
      hiddenProjectIds: Array.isArray(body?.hiddenProjectIds) ? body.hiddenProjectIds : [],
      pinnedProjectIds: Array.isArray(body?.pinnedProjectIds) ? body.pinnedProjectIds : [],
      projectRenames: body?.projectRenames && typeof body.projectRenames === 'object' ? body.projectRenames : {},
      updatedAt: new Date().toISOString(),
      updatedBy: session.user.id,
    };
    await putWikiDoc(DOC_KEY, next, session.user.id);
    await appendDbAudit(session.user.id, 'taxonomy.updated', {
      groups: next.groups.length,
      hidden: next.hiddenProjectIds.length,
    });
    return sendJson(res, 200, { ok: true, taxonomy: next });
  }

  return sendJson(res, 405, { error: 'Method not allowed.' });
}

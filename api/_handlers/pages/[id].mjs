import { appendDbAudit, isDbConfigured, readJsonBody, resolveDbSession } from '../../_db-auth.mjs';
import { getWikiDoc, loadSeedPages, putWikiDoc, redactSecrets, safePageId } from '../../_docs.mjs';
import { sendJson } from '../../_shared.mjs';

const DOC_KEY = 'pages_bundle';

export default async function handler(req, res) {
  if (!isDbConfigured()) {
    return sendJson(res, 503, { error: 'DATABASE_URL is not configured.' });
  }
  const session = await resolveDbSession(req);
  if (!session) return sendJson(res, 401, { error: 'Authentication required.' });
  if (session.user.must_reset_pw) return sendJson(res, 403, { error: 'Reset your temporary password first.' });

  const rawId = req.query?.id ?? new URL(req.url || '/', 'http://localhost').pathname.split('/').pop();
  const pageId = safePageId(decodeURIComponent(String(rawId || '')));
  if (!pageId) return sendJson(res, 400, { error: 'Invalid page ID.' });

  const bundle = await getWikiDoc(DOC_KEY, loadSeedPages());
  const pages = Array.isArray(bundle?.pages) ? [...bundle.pages] : [];
  const markdowns = bundle?.markdowns && typeof bundle.markdowns === 'object' ? { ...bundle.markdowns } : {};
  const idx = pages.findIndex((p) => p.id === pageId);

  if (req.method === 'GET') {
    if (idx < 0) return sendJson(res, 404, { error: 'Page not found.' });
    return sendJson(res, 200, { page: pages[idx], markdown: markdowns[pageId] || '' });
  }

  if (req.method === 'PUT') {
    if (idx < 0) return sendJson(res, 404, { error: 'Page not found.' });
    let body;
    try { body = await readJsonBody(req); } catch { return sendJson(res, 400, { error: 'Invalid JSON body.' }); }
    const cur = pages[idx];
    const next = {
      ...cur,
      ...(typeof body?.title === 'string' ? { title: body.title.trim().slice(0, 140) || cur.title } : {}),
      ...(typeof body?.group === 'string' ? { group: body.group.trim().slice(0, 60) || 'General' } : {}),
      ...(Array.isArray(body?.topics) ? { topics: body.topics.map((t) => String(t).trim()).filter(Boolean).slice(0, 16) } : {}),
      ...(typeof body?.projectId === 'string' ? { projectId: body.projectId.trim() } : {}),
      ...(Array.isArray(body?.linkedProjectIds) ? { linkedProjectIds: body.linkedProjectIds.filter(Boolean).slice(0, 20) } : {}),
      ...(Array.isArray(body?.linkedResourceIds) ? { linkedResourceIds: body.linkedResourceIds.filter(Boolean).slice(0, 24) } : {}),
      ...(Array.isArray(body?.linkedPageIds) ? { linkedPageIds: body.linkedPageIds.filter(Boolean).slice(0, 24) } : {}),
      ...(Array.isArray(body?.tags) ? { tags: body.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 16) } : {}),
      ...(body?.visibility === 'public' || body?.visibility === 'team' ? { visibility: body.visibility } : {}),
      ...(typeof body?.locked === 'boolean' ? { locked: body.locked } : {}),
      updatedAt: new Date().toISOString(),
      updatedBy: session.user.id,
    };
    pages[idx] = next;
    if (typeof body?.markdown === 'string') {
      markdowns[pageId] = redactSecrets(body.markdown);
    }
    await putWikiDoc(DOC_KEY, { version: 2, pages, markdowns }, session.user.id);
    await appendDbAudit(session.user.id, 'pages.updated', { pageId });
    return sendJson(res, 200, { ok: true, page: next, markdown: markdowns[pageId] || '' });
  }

  if (req.method === 'DELETE') {
    if (idx < 0) return sendJson(res, 404, { error: 'Page not found.' });
    pages.splice(idx, 1);
    delete markdowns[pageId];
    await putWikiDoc(DOC_KEY, { version: 2, pages, markdowns }, session.user.id);
    await appendDbAudit(session.user.id, 'pages.deleted', { pageId });
    return sendJson(res, 200, { ok: true, pageId });
  }

  return sendJson(res, 405, { error: 'Method not allowed.' });
}

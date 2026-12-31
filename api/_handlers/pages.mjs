import { appendDbAudit, isDbConfigured, readJsonBody, resolveDbSession } from '../_db-auth.mjs';
import { getWikiDoc, loadSeedPages, putWikiDoc, redactSecrets, safePageId } from '../_docs.mjs';
import { sendJson } from '../_shared.mjs';

const DOC_KEY = 'pages_bundle';

export default async function handler(req, res) {
  if (!isDbConfigured()) {
    return sendJson(res, 503, { error: 'DATABASE_URL is not configured.' });
  }
  const session = await resolveDbSession(req);
  if (!session) return sendJson(res, 401, { error: 'Authentication required.' });
  if (session.user.must_reset_pw) return sendJson(res, 403, { error: 'Reset your temporary password first.' });

  const bundle = await getWikiDoc(DOC_KEY, loadSeedPages());
  const pages = Array.isArray(bundle?.pages) ? bundle.pages : [];
  const markdowns = bundle?.markdowns && typeof bundle.markdowns === 'object' ? bundle.markdowns : {};

  if (req.method === 'GET') {
    return sendJson(res, 200, { pages });
  }

  if (req.method === 'POST') {
    let body;
    try { body = await readJsonBody(req); } catch { return sendJson(res, 400, { error: 'Invalid JSON body.' }); }
    const title = String(body?.title || 'Untitled Note').trim().slice(0, 140) || 'Untitled Note';
    let id = safePageId(body?.id || title) || `note-${Date.now().toString(36)}`;
    if (pages.some((p) => p.id === id)) {
      id = `${id}-${Date.now().toString(36)}`;
    }
    const now = new Date().toISOString();
    const linkedProjectIds = Array.isArray(body?.linkedProjectIds) ? body.linkedProjectIds.filter(Boolean).slice(0, 20) : [];
    const primaryProject = String(body?.projectId || linkedProjectIds[0] || '').trim();
    if (primaryProject && !linkedProjectIds.includes(primaryProject)) linkedProjectIds.unshift(primaryProject);

    const page = {
      id,
      title,
      group: String(body?.group || 'General').trim().slice(0, 60) || 'General',
      topics: Array.isArray(body?.topics) ? body.topics.map((t) => String(t).trim()).filter(Boolean).slice(0, 16) : [],
      projectId: primaryProject,
      linkedProjectIds,
      linkedResourceIds: Array.isArray(body?.linkedResourceIds) ? body.linkedResourceIds.filter(Boolean).slice(0, 24) : [],
      linkedPageIds: Array.isArray(body?.linkedPageIds) ? body.linkedPageIds.filter(Boolean).slice(0, 24) : [],
      tags: Array.isArray(body?.tags) ? body.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 16) : [],
      visibility: body?.visibility === 'public' ? 'public' : 'team',
      locked: Boolean(body?.locked),
      createdAt: now,
      updatedAt: now,
      updatedBy: session.user.id,
    };
    const markdown = redactSecrets(typeof body?.markdown === 'string' ? body.markdown : `# ${title}\n`);
    const nextBundle = {
      version: 2,
      pages: [page, ...pages],
      markdowns: { ...markdowns, [id]: markdown },
    };
    await putWikiDoc(DOC_KEY, nextBundle, session.user.id);
    await appendDbAudit(session.user.id, 'pages.created', { pageId: id, projectId: primaryProject });
    return sendJson(res, 201, { ok: true, page, markdown });
  }

  return sendJson(res, 405, { error: 'Method not allowed.' });
}

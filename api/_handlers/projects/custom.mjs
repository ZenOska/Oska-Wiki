import { appendDbAudit, isDbConfigured, readJsonBody, resolveDbSession } from '../../_db-auth.mjs';
import { getWikiDoc, putWikiDoc, safePageId } from '../../_docs.mjs';
import { sendJson } from '../../_shared.mjs';

const DOC_KEY = 'custom_projects';
const VALID_STATUSES = new Set(['idea', 'research', 'planned', 'active', 'paused', 'blocked', 'maintenance', 'complete', 'archived']);
const VALID_HEALTH = new Set(['healthy', 'at-risk', 'blocked', 'unknown']);

export default async function handler(req, res) {
  if (!isDbConfigured()) {
    return sendJson(res, 503, { error: 'DATABASE_URL is not configured.' });
  }
  const session = await resolveDbSession(req);
  if (!session) return sendJson(res, 401, { error: 'Authentication required.' });
  if (session.user.must_reset_pw) return sendJson(res, 403, { error: 'Reset your temporary password first.' });

  const stored = await getWikiDoc(DOC_KEY, { version: 1, projects: [] });
  const list = Array.isArray(stored?.projects) ? stored.projects : [];

  if (req.method === 'GET') {
    return sendJson(res, 200, { projects: list });
  }

  if (req.method === 'POST') {
    let body;
    try { body = await readJsonBody(req); } catch { return sendJson(res, 400, { error: 'Invalid JSON body.' }); }
    const name = String(body?.name || '').trim().slice(0, 80);
    if (!name) return sendJson(res, 400, { error: 'Project name is required.' });

    let id = safePageId(body?.id || name);
    if (!id) return sendJson(res, 400, { error: 'Invalid project ID.' });
    if (list.some((p) => p.id === id)) {
      id = `${id}-${Date.now().toString(36).slice(-4)}`;
    }

    const category = String(body?.category || 'independent').trim() || 'independent';
    const status = VALID_STATUSES.has(body?.status) ? body.status : 'idea';
    const health = VALID_HEALTH.has(body?.health) ? body.health : 'unknown';
    const visibility = body?.visibility === 'public' ? 'public' : 'private';
    const repoUrlRaw = String(body?.repoUrl || '').trim();
    const repoUrl = /^https?:\/\//i.test(repoUrlRaw) ? repoUrlRaw.slice(0, 300) : '';
    let repoFullName = String(body?.repoFullName || '').trim();
    if (!repoFullName && repoUrl) {
      const m = /github\.com\/([^/]+\/[^/#?]+)/i.exec(repoUrl);
      if (m) repoFullName = m[1].replace(/\.git$/i, '');
    }
    const today = new Date().toISOString().slice(0, 10);
    const summary = String(body?.summary || '').trim().slice(0, 500) || `Custom project created in OSKA Wiki by @${session.user.id}.`;

    const project = {
      id,
      name,
      category,
      categoryLabel: String(body?.categoryLabel || category),
      scopeLabel: repoFullName || `custom:${session.user.id}`,
      visibility,
      status,
      stage: String(body?.stage || 'Early Concept').trim().slice(0, 80) || 'Early Concept',
      health,
      owner: String(body?.owner || `@${session.user.id}`).trim().slice(0, 80),
      priority: String(body?.priority || 'Medium').trim().slice(0, 40),
      language: String(body?.language || 'Unspecified').trim().slice(0, 40),
      topics: [],
      summary,
      repoFullName: repoFullName || `Custom/${id}`,
      repoUrl,
      homepageUrl: '',
      pushedAt: today,
      lastCommitShort: 'new',
      whereWorkStopped: 'Project created in OSKA Wiki — add initial tasks, notes, or repository link.',
      recommendedNextStep: 'Document overview, link repository, and assign initial tasks.',
      totalDocsDiscovered: 0,
      docsAnalyzedCount: 0,
      issueCount: 0,
      prCount: 0,
      chatCount: 0,
      completenessScore: 20,
      lastVerified: today,
      detailLoaded: true,
      isCustom: true,
      createdBy: session.user.id,
      createdAt: new Date().toISOString(),
    };

    const nextList = [project, ...list];
    await putWikiDoc(DOC_KEY, { version: 1, projects: nextList }, session.user.id);
    await appendDbAudit(session.user.id, 'project.custom.created', { projectId: id, category });
    return sendJson(res, 201, { ok: true, project, projects: nextList });
  }

  return sendJson(res, 405, { error: 'Method not allowed.' });
}

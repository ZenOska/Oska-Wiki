import { appendDbAudit, isDbConfigured, readJsonBody, resolveDbSession } from '../../_db-auth.mjs';
import { getWikiDoc, putWikiDoc, safePageId } from '../../_docs.mjs';
import { sendJson } from '../../_shared.mjs';

const DOC_KEY = 'project_edits';
const VALID_STATUSES = new Set(['idea', 'research', 'planned', 'active', 'paused', 'blocked', 'maintenance', 'complete', 'archived']);

export async function handleProjectEditsGet(req, res) {
  if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed.' });
  if (!isDbConfigured()) return sendJson(res, 200, { edits: {} });
  const session = await resolveDbSession(req);
  if (!session) return sendJson(res, 401, { error: 'Authentication required.' });
  if (session.user.must_reset_pw) return sendJson(res, 403, { error: 'Reset your temporary password first.' });
  const stored = await getWikiDoc(DOC_KEY, { edits: {} });
  return sendJson(res, 200, { edits: stored?.edits && typeof stored.edits === 'object' ? stored.edits : {} });
}

export async function handleProjectUpdatePut(req, res, rawProjectId) {
  if (req.method !== 'PUT') return sendJson(res, 405, { error: 'Method not allowed.' });
  if (!isDbConfigured()) return sendJson(res, 503, { error: 'DATABASE_URL is not configured.' });
  const session = await resolveDbSession(req);
  if (!session) return sendJson(res, 401, { error: 'Sign in required.' });
  if (session.user.must_reset_pw) return sendJson(res, 403, { error: 'Reset your temporary password first.' });

  const projectId = safePageId(rawProjectId);
  if (!projectId) return sendJson(res, 400, { error: 'Invalid project ID.' });

  let body;
  try { body = await readJsonBody(req); } catch { return sendJson(res, 400, { error: 'Invalid JSON body.' }); }

  const stored = await getWikiDoc(DOC_KEY, { edits: {} });
  const edits = stored?.edits && typeof stored.edits === 'object' ? { ...stored.edits } : {};
  const existing = edits[projectId] || {};
  const next = { ...existing };
  const changed = [];
  if (typeof body?.summary === 'string') { next.summary = body.summary.trim().slice(0, 600); changed.push('summary'); }
  if (typeof body?.owner === 'string') { next.owner = body.owner.trim().slice(0, 120); changed.push('owner'); }
  if (typeof body?.priority === 'string') { next.priority = body.priority.trim().slice(0, 60); changed.push('priority'); }
  if (typeof body?.stage === 'string') { next.stage = body.stage.trim().slice(0, 80); changed.push('stage'); }
  if (typeof body?.status === 'string' && VALID_STATUSES.has(body.status)) { next.status = body.status; changed.push('status'); }

  edits[projectId] = next;
  await putWikiDoc(DOC_KEY, { edits, updatedAt: new Date().toISOString() }, session.user.id);
  await appendDbAudit(session.user.id, 'project.metadata.updated', { projectId, fields: changed.join(',') });
  return sendJson(res, 200, { ok: true, projectId, changed, record: next });
}

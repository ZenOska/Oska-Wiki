import { appendDbAudit, isDbConfigured, readJsonBody, resolveDbSession } from '../../_db-auth.mjs';
import { getWikiDoc, patchProjectEditDoc, safePageId } from '../../_docs.mjs';
import { sendJson } from '../../_shared.mjs';

const DOC_KEY = 'project_edits';
export const VALID_STATUSES = new Set([
  'idea',
  'research',
  'planned',
  'active',
  'paused',
  'blocked',
  'maintenance',
  'complete',
  'archived',
]);

function isPlainObject(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

export function createProjectEditsHandlers(deps = {}) {
  const dbConfigured = deps.isDbConfigured || isDbConfigured;
  const resolveSession = deps.resolveDbSession || resolveDbSession;
  const readBody = deps.readJsonBody || readJsonBody;
  const getDoc = deps.getWikiDoc || getWikiDoc;
  const patchDoc = deps.patchProjectEditDoc || patchProjectEditDoc;
  const audit = deps.appendDbAudit || appendDbAudit;

  async function handleProjectEditsGet(req, res) {
    if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed.' });
    if (!dbConfigured()) return sendJson(res, 200, { edits: {} });
    const session = await resolveSession(req);
    if (!session) return sendJson(res, 401, { error: 'Authentication required.' });
    if (session.user.must_reset_pw) return sendJson(res, 403, { error: 'Reset your temporary password first.' });
    const stored = await getDoc(DOC_KEY, { edits: {} });
    const edits = isPlainObject(stored?.edits) ? stored.edits : {};
    return sendJson(res, 200, { edits });
  }

  async function handleProjectUpdatePut(req, res, rawProjectId) {
    if (req.method !== 'PUT') return sendJson(res, 405, { error: 'Method not allowed.' });
    if (!dbConfigured()) return sendJson(res, 503, { error: 'DATABASE_URL is not configured.' });
    const session = await resolveSession(req);
    if (!session) return sendJson(res, 401, { error: 'Sign in required.' });
    if (session.user.must_reset_pw) return sendJson(res, 403, { error: 'Reset your temporary password first.' });

    const projectId = safePageId(rawProjectId);
    if (!projectId) return sendJson(res, 400, { error: 'Invalid project ID.' });

    let body;
    try {
      body = await readBody(req);
    } catch {
      return sendJson(res, 400, { error: 'Invalid JSON body.' });
    }
    if (!isPlainObject(body)) {
      return sendJson(res, 400, { error: 'Request body must be a JSON object.' });
    }

    const patch = {};
    const changed = [];

    if (typeof body.summary === 'string') {
      patch.summary = body.summary.trim().slice(0, 600);
      changed.push('summary');
    }
    if (typeof body.owner === 'string') {
      patch.owner = body.owner.trim().slice(0, 120);
      changed.push('owner');
    } else if (typeof body.ownerRole === 'string') {
      patch.owner = body.ownerRole.trim().slice(0, 120);
      changed.push('owner');
    }
    if (typeof body.priority === 'string') {
      patch.priority = body.priority.trim().slice(0, 60);
      changed.push('priority');
    }
    if (typeof body.stage === 'string') {
      patch.stage = body.stage.trim().slice(0, 80);
      changed.push('stage');
    }
    if (typeof body.status === 'string') {
      const normalizedStatus = body.status.trim().toLowerCase();
      if (normalizedStatus !== '') {
        if (!VALID_STATUSES.has(normalizedStatus)) {
          return sendJson(res, 400, {
            error: `Invalid status "${body.status.trim()}". Allowed: ${Array.from(VALID_STATUSES).join(', ')}.`,
          });
        }
        patch.status = normalizedStatus;
        changed.push('status');
      }
    }

    if (changed.length === 0) {
      return sendJson(res, 400, { error: 'No valid editable fields provided.' });
    }

    patch.lastUpdatedBy = session.user.id;
    patch.lastUpdatedAt = new Date().toISOString();

    const merged = await patchDoc(projectId, patch, session.user.id);
    const record = isPlainObject(merged) ? { ...merged } : { ...patch };
    if (typeof record.owner === 'string') {
      record.ownerRole = record.owner;
    }

    await audit(session.user.id, 'project.metadata.updated', { projectId, fields: changed.join(',') });
    return sendJson(res, 200, {
      ok: true,
      storage: 'neon-postgres',
      projectId,
      changed,
      record,
    });
  }

  return { handleProjectEditsGet, handleProjectUpdatePut };
}

const defaultHandlers = createProjectEditsHandlers();
export const handleProjectEditsGet = defaultHandlers.handleProjectEditsGet;
export const handleProjectUpdatePut = defaultHandlers.handleProjectUpdatePut;

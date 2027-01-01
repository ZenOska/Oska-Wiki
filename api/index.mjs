import { handleAdminAudit, handleAdminUsers } from './_handlers/admin/lists.mjs';
import teamOverview from './_handlers/admin/team-overview.mjs';
import adminUsersReset from './_handlers/admin/users/reset.mjs';
import adminUsersStatus from './_handlers/admin/users/status.mjs';
import authLogin from './_handlers/auth/login.mjs';
import authLogout from './_handlers/auth/logout.mjs';
import authMe from './_handlers/auth/me.mjs';
import authResetPassword from './_handlers/auth/reset-password.mjs';
import feed from './_handlers/feed.mjs';
import feedRefresh from './_handlers/feed/refresh.mjs';
import feedTracker from './_handlers/feed/tracker.mjs';
import githubEditPr from './_handlers/github/edit-pr.mjs';
import githubIssue from './_handlers/github/issue.mjs';
import githubPat from './_handlers/github/pat.mjs';
import health from './_handlers/health.mjs';
import pages from './_handlers/pages.mjs';
import pageById from './_handlers/pages/[id].mjs';
import customProjects from './_handlers/projects/custom.mjs';
import { handleProjectEditsGet, handleProjectUpdatePut } from './_handlers/projects/edits.mjs';
import resources from './_handlers/resources.mjs';
import tasks from './_handlers/tasks.mjs';
import taxonomy from './_handlers/taxonomy.mjs';
import workspace from './_handlers/workspace.mjs';
import { sendJson } from './_shared.mjs';

const EXACT_ROUTES = {
  '/api/health': health,
  '/api/auth/me': authMe,
  '/api/auth/login': authLogin,
  '/api/auth/logout': authLogout,
  '/api/auth/reset-password': authResetPassword,
  '/api/feed': feed,
  '/api/feed/tracker': feedTracker,
  '/api/feed/refresh': feedRefresh,
  '/api/github/pat': githubPat,
  '/api/github/pat/verify': githubPat,
  '/api/github/edit-pr': githubEditPr,
  '/api/github/issue': githubIssue,
  '/api/admin/team-overview': teamOverview,
  '/api/admin/users': handleAdminUsers,
  '/api/admin/audit': handleAdminAudit,
  '/api/admin/users/reset': adminUsersReset,
  '/api/admin/users/status': adminUsersStatus,
  '/api/tasks': tasks,
  '/api/resources': resources,
  '/api/taxonomy': taxonomy,
  '/api/pages': pages,
  '/api/projects/custom': customProjects,
  '/api/projects/edits': handleProjectEditsGet,
  '/api/workspace': workspace,
};

export default async function handler(req, res) {
  try {
    const urlObj = new URL(req.url || '/', `http://${req.headers?.host || 'localhost'}`);
    let apiPath = urlObj.pathname;
    const qp = urlObj.searchParams.get('__path');
    if (apiPath === '/api/index' && qp != null) {
      apiPath = `/api/${qp}`.replace(/\/+/g, '/');
    }
    apiPath = apiPath.replace(/\/+$/, '') || '/api';

    const exact = EXACT_ROUTES[apiPath];
    if (exact) return await exact(req, res);

    const pageMatch = /^\/api\/pages\/([^/]+)$/.exec(apiPath);
    if (pageMatch) {
      let decodedId;
      try {
        decodedId = decodeURIComponent(pageMatch[1]);
      } catch {
        return sendJson(res, 400, { error: 'Invalid page ID encoding.' });
      }
      req.query = { ...(req.query || {}), id: decodedId };
      return await pageById(req, res);
    }

    const projMatch = /^\/api\/projects\/([^/]+)$/.exec(apiPath);
    if (projMatch) {
      let decodedId;
      try {
        decodedId = decodeURIComponent(projMatch[1]);
      } catch {
        return sendJson(res, 400, { error: 'Invalid project ID encoding.' });
      }
      return await handleProjectUpdatePut(req, res, decodedId);
    }

    return sendJson(res, 404, { error: `Unknown API route: ${apiPath}` });
  } catch (err) {
    console.error('[api/index] Unhandled error:', err?.message || err);
    if (res.writableEnded || res.headersSent) return;
    return sendJson(res, 500, { error: 'Internal server error.' });
  }
}

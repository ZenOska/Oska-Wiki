#!/usr/bin/env node
/**
 * OSKA Wiki Production Self-Hosted Server (Node 22, zero external deps)
 * Serves static dist/ build + authenticated RBAC API + per-user workspace persistence
 * + server-side project edits (manualOverrides) + GitHub Issue & Edit-PR endpoints
 * + Superadmin user management & append-only audit log.
 *
 * Security:
 * - Zero hardcoded passwords/tokens. Run `pnpm rbac:bootstrap` once for salted scrypt users.
 * - When AUTH_REQUIRED=true, private /data/projects/<id>.json return 401 when unauthenticated.
 * - Strict CSP/nosniff/DENY headers, path-traversal guard, rate-limited login, CSRF origin check.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {
  SESSION_COOKIE,
  SESSION_TTL_MS,
  createAuthStore,
  generateTempPassword,
  hashPassword,
  verifyPassword,
} from './auth.mjs';
import { createFeedService } from './feed.mjs';
import { createPagesStore, safePageId } from './pages.mjs';
import { createPapersStore, safePaperId } from './papers.mjs';
import { createResourcesStore } from './resources.mjs';
import { createTasksStore } from './tasks.mjs';
import { createTaxonomyStore } from './taxonomy.mjs';

const ROOT = process.cwd();
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 4321);
const DIST_DIR = path.resolve(ROOT, process.env.DIST_DIR || 'dist');
const DATA_DIR = path.resolve(ROOT, process.env.DATA_DIR || 'data/auth-runtime');
const PAPERS_DIR = path.resolve(ROOT, process.env.PAPERS_DIR || 'papers');
const PROJECTS_DIR = path.resolve(ROOT, process.env.PROJECTS_DIR || 'src/data/projects');
const TAXONOMY_PATH = path.resolve(ROOT, process.env.TAXONOMY_PATH || 'src/data/taxonomy.json');
const RESOURCES_PATH = path.resolve(ROOT, process.env.RESOURCES_PATH || 'src/data/resources.json');
const TASKS_PATH = path.resolve(ROOT, process.env.TASKS_PATH || 'src/data/tasks.json');
const PAGES_DIR = path.resolve(ROOT, process.env.PAGES_DIR || 'src/data/pages');
const FEED_CACHE_PATH = path.resolve(ROOT, process.env.FEED_CACHE_PATH || 'src/data/generated/github-feed-cache.json');
const BUNDLE_PATH = path.resolve(ROOT, process.env.BUNDLE_PATH || 'src/data/generated/ide-bundle.json');
const PRINCIPALS_PATH = path.resolve(ROOT, 'src/data/rbac/principals.json');
const AUTH_REQUIRED = String(process.env.AUTH_REQUIRED || 'false').toLowerCase() === 'true';
const COOKIE_SECURE = String(process.env.COOKIE_SECURE || 'false').toLowerCase() === 'true';
const TRUSTED_AUTH_HEADER = process.env.TRUSTED_AUTH_HEADER || '';
const GITHUB_REPO = process.env.GITHUB_REPO || 'ZenOska/Oska-Wiki';
const SERVER_GITHUB_TOKEN = process.env.GITHUB_TOKEN || '';

fs.mkdirSync(PAPERS_DIR, { recursive: true });

const auth = createAuthStore({ dataDir: DATA_DIR, principalsPath: PRINCIPALS_PATH, trustedHeader: TRUSTED_AUTH_HEADER });
const papers = createPapersStore({ papersDir: PAPERS_DIR });
const taxonomy = createTaxonomyStore({ taxonomyPath: TAXONOMY_PATH });
const resourcesStore = createResourcesStore({ resourcesPath: RESOURCES_PATH });
const tasksStore = createTasksStore({ tasksPath: TASKS_PATH });
const pagesStore = createPagesStore({ pagesDir: PAGES_DIR });
const feedService = createFeedService({ rootDir: ROOT, bundlePath: BUNDLE_PATH, cachePath: FEED_CACHE_PATH });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.pdf': 'application/pdf',
};

function streamPaperFile(res, resolved, forceDownload = false) {
  const { record, filePath } = resolved;
  const st = fs.statSync(filePath);
  const safeDisp = String(record.originalFilename || record.storedFilename).replace(/["\r\n]/g, '');
  res.writeHead(200, {
    'Content-Type': record.mimeType || 'application/octet-stream',
    'Content-Length': st.size,
    'Content-Disposition': `${forceDownload ? 'attachment' : 'inline'}; filename="${safeDisp}"`,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Content-Security-Policy': "frame-ancestors 'self'",
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  });
  fs.createReadStream(filePath).pipe(res);
}

const VALID_PROJECT_VIS = new Map();
function refreshProjectIndex() {
  VALID_PROJECT_VIS.clear();
  try {
    const bundle = JSON.parse(fs.readFileSync(BUNDLE_PATH, 'utf8'));
    for (const p of bundle.projects || []) VALID_PROJECT_VIS.set(p.id, p.visibility || 'private');
  } catch {}
}
refreshProjectIndex();

function setSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self' https://api.github.com; font-src 'self' data:; frame-src 'self' blob:; object-src 'self' blob:; frame-ancestors 'none'; base-uri 'self';"
  );
}

function sendJson(res, status, payload, extraHeaders = {}) {
  setSecurityHeaders(res);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extraHeaders });
  res.end(JSON.stringify(payload));
}

function buildCookieHeader(rawToken, maxAgeSec = Math.floor(SESSION_TTL_MS / 1000)) {
  const attrs = [
    `${SESSION_COOKIE}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`,
  ];
  if (COOKIE_SECURE) attrs.push('Secure');
  return attrs.join('; ');
}

function readJsonBody(req, maxBytes = 1_048_576) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function hasSameOriginOrCsrf(req) {
  // Accept explicit custom header from fetch() or matching Origin/Host for CSRF defense
  if (req.headers['x-oska-csrf'] === '1') return true;
  const origin = req.headers.origin;
  if (!origin) return true; // non-browser CLI/curl client
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

function safeProjectId(raw) {
  const id = String(raw || '').trim().toLowerCase();
  return /^[a-z0-9][a-z0-9_-]{0,63}$/.test(id) ? id : null;
}

function readProjectOverridesAll() {
  const out = {};
  if (!fs.existsSync(PROJECTS_DIR)) return out;
  for (const f of fs.readdirSync(PROJECTS_DIR)) {
    if (!f.endsWith('.json')) continue;
    try {
      const obj = JSON.parse(fs.readFileSync(path.join(PROJECTS_DIR, f), 'utf8'));
      if (obj?.id && Array.isArray(obj.manualOverrides) && obj.manualOverrides.length > 0) {
        out[obj.id] = {
          ...(obj.manualOverrides.includes('summary') && obj.summary ? { summary: obj.summary } : {}),
          ...(obj.manualOverrides.includes('ownerRole') && obj.ownerRole ? { owner: obj.ownerRole } : {}),
          ...(obj.manualOverrides.includes('priority') && obj.priority ? { priority: obj.priority } : {}),
          ...(obj.manualOverrides.includes('status') && obj.status ? { status: obj.status } : {}),
          ...(obj.manualOverrides.includes('stage') && obj.stage ? { stage: obj.stage } : {}),
        };
      }
    } catch {}
  }
  return out;
}

async function handleApi(req, res, urlObj) {
  const p = urlObj.pathname;
  const method = req.method || 'GET';

  if (method !== 'GET' && method !== 'HEAD' && !hasSameOriginOrCsrf(req)) {
    return sendJson(res, 403, { error: 'CSRF check failed (Origin mismatch).' });
  }

  // 1. Health probe (never exposes secrets)
  if (p === '/api/health' && method === 'GET') {
    refreshProjectIndex();
    return sendJson(res, 200, {
      status: 'ok',
      service: 'oska-wiki',
      authRequired: AUTH_REQUIRED,
      usersBootstrapped: auth.hasBootstrappedUsers(),
      trustedHeaderEnabled: !!TRUSTED_AUTH_HEADER,
      serverGithubConfigured: !!SERVER_GITHUB_TOKEN,
      githubRepo: GITHUB_REPO,
      projectsCount: VALID_PROJECT_VIS.size,
      timestamp: new Date().toISOString(),
    });
  }

  // 2. Auth endpoints
  const session = auth.resolveUserFromRequest(req);

  if (p === '/api/auth/me' && method === 'GET') {
    if (!session) {
      return sendJson(res, 200, {
        authenticated: false,
        authRequired: AUTH_REQUIRED,
        usersBootstrapped: auth.hasBootstrappedUsers(),
        serverGithubConfigured: !!SERVER_GITHUB_TOKEN,
        user: null,
      });
    }
    return sendJson(res, 200, {
      authenticated: true,
      authMode: session.authMode,
      authRequired: AUTH_REQUIRED,
      serverGithubConfigured: !!SERVER_GITHUB_TOKEN,
      user: auth.sanitizeUser(session.user),
    });
  }

  if (p === '/api/auth/login' && method === 'POST') {
    const ip = req.socket.remoteAddress || 'unknown';
    if (!auth.checkRateLimit(ip)) {
      return sendJson(res, 429, { error: 'Too many login attempts. Wait 1 minute.' });
    }
    if (!auth.hasBootstrappedUsers()) {
      return sendJson(res, 503, { error: 'RBAC users not bootstrapped. Run `pnpm rbac:bootstrap` on the server first.' });
    }
    let body;
    try { body = await readJsonBody(req); } catch { return sendJson(res, 400, { error: 'Invalid JSON body.' }); }
    const userId = String(body.username || body.userId || '').trim().toLowerCase();
    const password = String(body.password || '');
    const users = auth.loadUsers();
    const user = users.find((u) => u.id === userId);
    if (!user || user.disabled || !verifyPassword(password, user.passwordHash)) {
      auth.appendAudit(userId || 'unknown', 'auth.login.failed', { ip, reason: user?.disabled ? 'disabled' : 'invalid_credentials' });
      return sendJson(res, 401, { error: 'Invalid username or password.' });
    }
    const rawToken = auth.createSession(user);
    auth.appendAudit(user.id, 'auth.login.succeeded', { ip, role: user.role });
    return sendJson(res, 200, { ok: true, user: auth.sanitizeUser(user) }, { 'Set-Cookie': buildCookieHeader(rawToken) });
  }

  if (p === '/api/auth/logout' && method === 'POST') {
    if (session?.rawToken) auth.destroySession(session.rawToken);
    if (session?.user) auth.appendAudit(session.user.id, 'auth.logout');
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': buildCookieHeader('', 0) });
  }

  if (p === '/api/auth/reset-password' && method === 'POST') {
    if (!session) return sendJson(res, 401, { error: 'Authentication required.' });
    let body;
    try { body = await readJsonBody(req); } catch { return sendJson(res, 400, { error: 'Invalid JSON body.' }); }
    const newPassword = String(body.newPassword || '');
    if (newPassword.length < 12) return sendJson(res, 400, { error: 'New password must be at least 12 characters.' });

    const users = auth.loadUsers();
    const idx = users.findIndex((u) => u.id === session.user.id);
    if (idx < 0) return sendJson(res, 404, { error: 'Account not found.' });

    // Verify current password if user is NOT forced on first login
    if (!users[idx].mustResetPasswordOnFirstLogin && !verifyPassword(String(body.currentPassword || ''), users[idx].passwordHash)) {
      return sendJson(res, 401, { error: 'Current password is incorrect.' });
    }

    users[idx].passwordHash = hashPassword(newPassword);
    users[idx].mustResetPasswordOnFirstLogin = false;
    users[idx].sessionVersion = (users[idx].sessionVersion || 1) + 1;
    users[idx].passwordUpdatedAt = new Date().toISOString();
    auth.saveUsers(users);
    auth.invalidateUserSessions(users[idx].id);
    const freshToken = auth.createSession(users[idx]);
    auth.appendAudit(users[idx].id, 'auth.password.reset', { selfService: true });
    return sendJson(res, 200, { ok: true, user: auth.sanitizeUser(users[idx]) }, { 'Set-Cookie': buildCookieHeader(freshToken) });
  }

  // 3. Project edits overlay (publicly readable if AUTH_REQUIRED=false, otherwise gated)
  if (p === '/api/projects/edits' && method === 'GET') {
    if (AUTH_REQUIRED && !session) return sendJson(res, 401, { error: 'Authentication required.' });
    return sendJson(res, 200, { edits: readProjectOverridesAll() });
  }

  // 4. Persist project metadata edits to src/data/projects/<id>.json (requires authenticated session)
  const projMatch = /^\/api\/projects\/([^/]+)$/.exec(p);
  if (projMatch && method === 'PUT') {
    if (!session) return sendJson(res, 401, { error: 'Sign in required to save edits to the server.' });
    if (session.user.mustResetPasswordOnFirstLogin) return sendJson(res, 403, { error: 'Reset your temporary password first.' });
    const projectId = safeProjectId(projMatch[1]);
    if (!projectId || !VALID_PROJECT_VIS.has(projectId)) return sendJson(res, 404, { error: 'Unknown project ID.' });

    let body;
    try { body = await readJsonBody(req); } catch { return sendJson(res, 400, { error: 'Invalid JSON body.' }); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return sendJson(res, 400, { error: 'Request body must be a JSON object.' });
    }

    const validStatuses = new Set(['idea', 'research', 'planned', 'active', 'paused', 'blocked', 'maintenance', 'complete', 'archived']);
    const filePath = path.join(PROJECTS_DIR, `${projectId}.json`);
    fs.mkdirSync(PROJECTS_DIR, { recursive: true });
    const existing = fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, 'utf8')) : { id: projectId };
    const overrides = new Set(Array.isArray(existing.manualOverrides) ? existing.manualOverrides : []);
    const changed = [];
    if (typeof body.summary === 'string') { existing.summary = body.summary.trim().slice(0, 600); overrides.add('summary'); changed.push('summary'); }
    if (typeof body.owner === 'string') { existing.ownerRole = body.owner.trim().slice(0, 120); overrides.add('ownerRole'); changed.push('ownerRole'); }
    else if (typeof body.ownerRole === 'string') { existing.ownerRole = body.ownerRole.trim().slice(0, 120); overrides.add('ownerRole'); changed.push('ownerRole'); }
    if (typeof body.priority === 'string') { existing.priority = body.priority.trim().slice(0, 60); overrides.add('priority'); changed.push('priority'); }
    if (typeof body.stage === 'string') { existing.stage = body.stage.trim().slice(0, 80); overrides.add('stage'); changed.push('stage'); }
    if (typeof body.status === 'string') {
      const normalizedStatus = body.status.trim().toLowerCase();
      if (normalizedStatus !== '') {
        if (!validStatuses.has(normalizedStatus)) {
          return sendJson(res, 400, { error: `Invalid status "${body.status.trim()}".` });
        }
        existing.status = normalizedStatus;
        overrides.add('status');
        changed.push('status');
      }
    }
    if (changed.length === 0) return sendJson(res, 400, { error: 'No valid editable fields provided.' });
    existing.manualOverrides = Array.from(overrides);
    existing.lastUpdatedBy = session.user.id;
    existing.lastUpdatedAt = new Date().toISOString();

    fs.writeFileSync(filePath, JSON.stringify(existing, null, 2) + '\n', 'utf8');
    auth.appendAudit(session.user.id, 'project.metadata.updated', { projectId, fields: changed.join(',') });
    const record = { ...existing, owner: existing.ownerRole || '' };
    return sendJson(res, 200, { ok: true, storage: 'local-json', projectId, changed, record });
  }

  // 4b. Research Papers API: list, upload (.pdf/.md/.txt), patch active/metadata, stream file, delete
  const papersListMatch = /^\/api\/projects\/([^/]+)\/papers$/.exec(p);
  if (papersListMatch) {
    const projectId = safeProjectId(papersListMatch[1]);
    if (!projectId || !VALID_PROJECT_VIS.has(projectId)) return sendJson(res, 404, { error: 'Unknown project ID.' });
    const isPrivate = (VALID_PROJECT_VIS.get(projectId) || 'private') !== 'public';

    if (method === 'GET') {
      if (AUTH_REQUIRED && isPrivate) {
        if (!session) return sendJson(res, 401, { error: 'Authentication required.' });
        if (session.user.mustResetPasswordOnFirstLogin) return sendJson(res, 403, { error: 'Password reset required.' });
      }
      return sendJson(res, 200, papers.listPapers(projectId));
    }

    if (method === 'POST') {
      if (AUTH_REQUIRED) {
        if (!session) return sendJson(res, 401, { error: 'Sign in required to upload research papers.' });
        if (session.user.mustResetPasswordOnFirstLogin) return sendJson(res, 403, { error: 'Reset your temporary password first.' });
      }
      let body;
      try { body = await readJsonBody(req, 36 * 1024 * 1024); } catch (err) {
        return sendJson(res, err.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400, { error: err.message === 'PAYLOAD_TOO_LARGE' ? 'Upload exceeds 25 MB limit.' : 'Invalid JSON body.' });
      }
      try {
        const saved = papers.savePaper(projectId, {
          ...body,
          uploadedBy: session?.user?.id || 'local',
        });
        auth.appendAudit(session?.user?.id || 'local', 'project.paper.uploaded', {
          projectId, paperId: saved.id, kind: saved.kind, sizeBytes: saved.sizeBytes,
        });
        return sendJson(res, 201, { ok: true, paper: saved, ...papers.listPapers(projectId) });
      } catch (err) {
        return sendJson(res, err.statusCode || 400, { error: err.message });
      }
    }
  }

  const paperItemMatch = /^\/api\/projects\/([^/]+)\/papers\/([^/]+)(?:\/(file))?$/.exec(p);
  if (paperItemMatch) {
    const projectId = safeProjectId(paperItemMatch[1]);
    const paperId = safePaperId(paperItemMatch[2]);
    const subAction = paperItemMatch[3];
    if (!projectId || !VALID_PROJECT_VIS.has(projectId) || !paperId) {
      return sendJson(res, 404, { error: 'Unknown project or paper ID.' });
    }
    const isPrivate = (VALID_PROJECT_VIS.get(projectId) || 'private') !== 'public';

    if (subAction === 'file' && method === 'GET') {
      if (AUTH_REQUIRED && isPrivate) {
        if (!session) return sendJson(res, 401, { error: 'Authentication required.' });
        if (session.user.mustResetPasswordOnFirstLogin) return sendJson(res, 403, { error: 'Password reset required.' });
      }
      const resolved = papers.resolveFileByPaperId(projectId, paperId);
      if (!resolved) return sendJson(res, 404, { error: 'Paper file not found.' });
      return streamPaperFile(res, resolved, urlObj.searchParams.get('download') === '1');
    }

    if (!subAction && method === 'PATCH') {
      if (AUTH_REQUIRED) {
        if (!session) return sendJson(res, 401, { error: 'Authentication required.' });
        if (session.user.mustResetPasswordOnFirstLogin) return sendJson(res, 403, { error: 'Password reset required.' });
      }
      let body;
      try { body = await readJsonBody(req, 512_000); } catch { return sendJson(res, 400, { error: 'Invalid JSON body.' }); }
      const updated = papers.updatePaper(projectId, paperId, body);
      if (!updated) return sendJson(res, 404, { error: 'Paper not found.' });
      auth.appendAudit(session?.user?.id || 'local', 'project.paper.updated', { projectId, paperId });
      return sendJson(res, 200, { ok: true, paper: updated, ...papers.listPapers(projectId) });
    }

    if (!subAction && method === 'DELETE') {
      if (AUTH_REQUIRED) {
        if (!session) return sendJson(res, 401, { error: 'Authentication required.' });
        if (session.user.mustResetPasswordOnFirstLogin) return sendJson(res, 403, { error: 'Password reset required.' });
      }
      const ok = papers.deletePaper(projectId, paperId);
      if (!ok) return sendJson(res, 404, { error: 'Paper not found.' });
      auth.appendAudit(session?.user?.id || 'local', 'project.paper.deleted', { projectId, paperId });
      return sendJson(res, 200, { ok: true, ...papers.listPapers(projectId) });
    }
  }

  // 4c. Dynamic Sidebar Taxonomy API (groups, headers, project order, hidden projects, display renames)
  if (p === '/api/taxonomy') {
    if (method === 'GET') {
      if (AUTH_REQUIRED) {
        if (!session) return sendJson(res, 401, { error: 'Authentication required.' });
        if (session.user.mustResetPasswordOnFirstLogin) return sendJson(res, 403, { error: 'Password reset required.' });
      }
      refreshProjectIndex();
      return sendJson(res, 200, { taxonomy: taxonomy.read(VALID_PROJECT_VIS.size ? new Set(VALID_PROJECT_VIS.keys()) : null) });
    }
    if (method === 'PUT') {
      if (AUTH_REQUIRED) {
        if (!session) return sendJson(res, 401, { error: 'Sign in required to save taxonomy changes.' });
        if (session.user.mustResetPasswordOnFirstLogin) return sendJson(res, 403, { error: 'Reset your temporary password first.' });
      }
      let body;
      try { body = await readJsonBody(req, 512_000); } catch { return sendJson(res, 400, { error: 'Invalid JSON body.' }); }
      refreshProjectIndex();
      try {
        const saved = taxonomy.save(
          body,
          VALID_PROJECT_VIS.size ? new Set(VALID_PROJECT_VIS.keys()) : null,
          session?.user?.id || 'local',
        );
        auth.appendAudit(session?.user?.id || 'local', 'taxonomy.updated', {
          groups: saved.groups.length,
          hidden: saved.hiddenProjectIds.length,
          renames: Object.keys(saved.projectRenames || {}).length,
        });
        return sendJson(res, 200, { ok: true, taxonomy: saved });
      } catch (err) {
        return sendJson(res, err.statusCode || 400, { error: err.message });
      }
    }
  }

  // 4d. Live GitHub Activity Feed & RBAC PR/Issue Tracker API (/api/feed, /api/feed/tracker & /api/feed/refresh)
  if (p === '/api/feed' && method === 'GET') {
    const isAuthed = Boolean(session && !session.user.mustResetPasswordOnFirstLogin);
    const publicOnly = AUTH_REQUIRED && !isAuthed;
    return sendJson(res, 200, feedService.buildFeedPayload({
      publicOnly,
      viewerId: isAuthed ? session.user.id : null,
      viewerRole: isAuthed ? session.user.role : 'guest',
    }));
  }
  if (p === '/api/feed/tracker' && method === 'GET') {
    const isAuthed = Boolean(session && !session.user.mustResetPasswordOnFirstLogin);
    const publicOnly = AUTH_REQUIRED && !isAuthed;
    return sendJson(res, 200, feedService.buildTrackerPayload({
      publicOnly,
      viewerId: isAuthed ? session.user.id : null,
      viewerRole: isAuthed ? session.user.role : 'guest',
    }));
  }
  if (p === '/api/feed/refresh' && method === 'POST') {
    if (AUTH_REQUIRED) {
      if (!session) return sendJson(res, 401, { error: 'Authentication required to refresh feed.' });
      if (session.user.mustResetPasswordOnFirstLogin) return sendJson(res, 403, { error: 'Password reset required.' });
    }
    const token = String(req.headers['x-github-token'] || SERVER_GITHUB_TOKEN || '').trim();
    const meta = await feedService.refreshLiveEvents({ token });
    const isAuthed = Boolean(session && !session.user.mustResetPasswordOnFirstLogin);
    auth.appendAudit(session?.user?.id || 'local', 'feed.refreshed', { fetched: meta.fetched, trackerRepos: meta.trackerRepos || 0 });
    return sendJson(res, 200, {
      ok: true,
      ...meta,
      feed: feedService.buildFeedPayload({
        publicOnly: false,
        viewerId: isAuthed ? session.user.id : null,
        viewerRole: isAuthed ? session.user.role : 'guest',
      }),
    });
  }

  // 4e. Advanced Resources & Skills Library API (/api/resources & /api/github/stars)
  if (p === '/api/resources') {
    if (method === 'GET') {
      if (AUTH_REQUIRED) {
        if (!session) return sendJson(res, 401, { error: 'Authentication required.' });
        if (session.user.mustResetPasswordOnFirstLogin) return sendJson(res, 403, { error: 'Password reset required.' });
      }
      refreshProjectIndex();
      return sendJson(res, 200, {
        resources: resourcesStore.read(VALID_PROJECT_VIS.size ? new Set(VALID_PROJECT_VIS.keys()) : null),
      });
    }
    if (method === 'PUT') {
      if (AUTH_REQUIRED) {
        if (!session) return sendJson(res, 401, { error: 'Sign in required to save resources.' });
        if (session.user.mustResetPasswordOnFirstLogin) return sendJson(res, 403, { error: 'Reset your temporary password first.' });
      }
      let body;
      try { body = await readJsonBody(req, 1_048_576); } catch { return sendJson(res, 400, { error: 'Invalid JSON body.' }); }
      refreshProjectIndex();
      try {
        const saved = resourcesStore.save(
          body,
          VALID_PROJECT_VIS.size ? new Set(VALID_PROJECT_VIS.keys()) : null,
          session?.user?.id || 'local',
        );
        auth.appendAudit(session?.user?.id || 'local', 'resources.updated', {
          groups: saved.groups.length,
          items: saved.items.length,
        });
        return sendJson(res, 200, { ok: true, resources: saved });
      } catch (err) {
        return sendJson(res, err.statusCode || 400, { error: err.message });
      }
    }
  }

  if (p === '/api/github/stars' && method === 'GET') {
    if (AUTH_REQUIRED) {
      if (!session) return sendJson(res, 401, { error: 'Authentication required.' });
      if (session.user.mustResetPasswordOnFirstLogin) return sendJson(res, 403, { error: 'Password reset required.' });
    }
    const token = String(req.headers['x-github-token'] || SERVER_GITHUB_TOKEN || '').trim();
    const force = urlObj.searchParams.get('refresh') === '1';
    const stars = await resourcesStore.fetchGitHubStars({ token, force });
    return sendJson(res, 200, { stars, count: stars.length });
  }

  // 4f. Google Tasks-Style Tasks API (/api/tasks)
  if (p === '/api/tasks') {
    if (method === 'GET') {
      if (AUTH_REQUIRED) {
        if (!session) return sendJson(res, 401, { error: 'Authentication required.' });
        if (session.user.mustResetPasswordOnFirstLogin) return sendJson(res, 403, { error: 'Password reset required.' });
      }
      refreshProjectIndex();
      return sendJson(res, 200, {
        tasks: tasksStore.read(VALID_PROJECT_VIS.size ? new Set(VALID_PROJECT_VIS.keys()) : null),
      });
    }
    if (method === 'PUT') {
      if (AUTH_REQUIRED) {
        if (!session) return sendJson(res, 401, { error: 'Sign in required to save tasks.' });
        if (session.user.mustResetPasswordOnFirstLogin) return sendJson(res, 403, { error: 'Reset your temporary password first.' });
      }
      let body;
      try { body = await readJsonBody(req, 1_048_576); } catch { return sendJson(res, 400, { error: 'Invalid JSON body.' }); }
      refreshProjectIndex();
      try {
        const saved = tasksStore.save(
          body,
          VALID_PROJECT_VIS.size ? new Set(VALID_PROJECT_VIS.keys()) : null,
          session?.user?.id || 'local',
        );
        auth.appendAudit(session?.user?.id || 'local', 'tasks.updated', {
          lists: saved.lists.length,
          items: saved.items.length,
        });
        return sendJson(res, 200, { ok: true, tasks: saved });
      } catch (err) {
        return sendJson(res, err.statusCode || 400, { error: err.message });
      }
    }
  }

  // 4g. Notion-Style Wiki Pages API (/api/pages & /api/pages/:id)
  if (p === '/api/pages') {
    if (method === 'GET') {
      const publicOnly = AUTH_REQUIRED && (!session || session.user.mustResetPasswordOnFirstLogin);
      return sendJson(res, 200, { pages: pagesStore.listPages({ publicOnly }) });
    }
    if (method === 'POST') {
      if (AUTH_REQUIRED) {
        if (!session) return sendJson(res, 401, { error: 'Sign in required to create pages.' });
        if (session.user.mustResetPasswordOnFirstLogin) return sendJson(res, 403, { error: 'Reset your temporary password first.' });
      }
      let body;
      try { body = await readJsonBody(req, 512_000); } catch { return sendJson(res, 400, { error: 'Invalid JSON body.' }); }
      refreshProjectIndex();
      const created = pagesStore.createPage(
        body,
        VALID_PROJECT_VIS.size ? new Set(VALID_PROJECT_VIS.keys()) : null,
        session?.user?.id || 'local',
      );
      auth.appendAudit(session?.user?.id || 'local', 'pages.created', { pageId: created.page.id, projectId: created.page.projectId || '' });
      return sendJson(res, 201, { ok: true, ...created });
    }
  }
  const pageMatch = /^\/api\/pages\/([^/]+)$/.exec(p);
  if (pageMatch) {
    const pageId = safePageId(decodeURIComponent(pageMatch[1]));
    if (!pageId) return sendJson(res, 400, { error: 'Invalid page ID.' });
    if (method === 'GET') {
      const publicOnly = AUTH_REQUIRED && (!session || session.user.mustResetPasswordOnFirstLogin);
      const found = pagesStore.getPage(pageId, { publicOnly });
      if (!found) return sendJson(res, 404, { error: 'Page not found.' });
      return sendJson(res, 200, found);
    }
    if (method === 'PUT') {
      if (AUTH_REQUIRED) {
        if (!session) return sendJson(res, 401, { error: 'Sign in required to edit pages.' });
        if (session.user.mustResetPasswordOnFirstLogin) return sendJson(res, 403, { error: 'Reset your temporary password first.' });
      }
      let body;
      try { body = await readJsonBody(req, 1_048_576); } catch { return sendJson(res, 400, { error: 'Invalid JSON body.' }); }
      refreshProjectIndex();
      const updated = pagesStore.updatePage(
        pageId,
        body,
        VALID_PROJECT_VIS.size ? new Set(VALID_PROJECT_VIS.keys()) : null,
        session?.user?.id || 'local',
      );
      if (!updated) return sendJson(res, 404, { error: 'Page not found.' });
      auth.appendAudit(session?.user?.id || 'local', 'pages.updated', { pageId });
      return sendJson(res, 200, { ok: true, ...updated });
    }
    if (method === 'DELETE') {
      if (AUTH_REQUIRED) {
        if (!session) return sendJson(res, 401, { error: 'Sign in required to delete pages.' });
        if (session.user.mustResetPasswordOnFirstLogin) return sendJson(res, 403, { error: 'Reset your temporary password first.' });
      }
      const deleted = pagesStore.deletePage(pageId);
      if (!deleted) return sendJson(res, 404, { error: 'Page not found.' });
      auth.appendAudit(session?.user?.id || 'local', 'pages.deleted', { pageId });
      return sendJson(res, 200, { ok: true, pageId });
    }
  }

  // 5. Per-user server-persisted workspace state (tabs, groups, sidebar drag-order, resources, connectors)
  if (p === '/api/workspace' && method === 'GET') {
    if (!session) return sendJson(res, 401, { error: 'Authentication required.' });
    return sendJson(res, 200, { workspace: auth.readWorkspace(session.user.id) });
  }
  if (p === '/api/workspace' && method === 'PUT') {
    if (!session) return sendJson(res, 401, { error: 'Authentication required.' });
    let body;
    try { body = await readJsonBody(req, 512_000); } catch { return sendJson(res, 400, { error: 'Invalid JSON body.' }); }
    auth.writeWorkspace(session.user.id, { ...body, savedAt: new Date().toISOString(), userId: session.user.id });
    return sendJson(res, 200, { ok: true });
  }

  // 5b. Register/clear safe masked PAT metadata ONLY (raw token is NEVER stored, logged, or echoed)
  if (p === '/api/github/pat/verify' && method === 'POST') {
    if (AUTH_REQUIRED && !session) return sendJson(res, 401, { error: 'Authentication required.' });
    if (session?.user?.mustResetPasswordOnFirstLogin) return sendJson(res, 403, { error: 'Reset your temporary password first.' });
    const token = String(req.headers['x-github-token'] || '').trim();
    if (!token || token.length < 12) return sendJson(res, 400, { error: 'Supply a valid GitHub token in X-GitHub-Token.' });
    const ghRes = await fetch('https://api.github.com/user', {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'oska-wiki-pat-verify' },
    });
    if (!ghRes.ok) {
      auth.appendAudit(session?.user?.id || 'local', 'github.pat.verify_failed', { status: ghRes.status });
      return sendJson(res, ghRes.status, { error: `GitHub rejected token (${ghRes.status}).` });
    }
    const ghUser = await ghRes.json().catch(() => ({}));
    const tokenType = token.startsWith('github_pat_')
      ? 'fine-grained'
      : token.startsWith('ghp_')
        ? 'classic'
        : token.startsWith('gho_')
          ? 'oauth'
          : 'unknown';
    const maskedHint = `••••${token.slice(-4)}`;
    const rawScopes = ghRes.headers.get('x-oauth-scopes') || '';
    const scopes = rawScopes ? rawScopes.split(',').map((s) => s.trim()).filter(Boolean) : [];
    const expiresAt = ghRes.headers.get('github-authentication-token-expiration') || null;
    const rateRem = Number(ghRes.headers.get('x-ratelimit-remaining'));
    const rateLim = Number(ghRes.headers.get('x-ratelimit-limit'));
    const actorId = session?.user?.id || 'local';
    const meta = auth.savePatMeta(actorId, {
      githubLogin: ghUser?.login || '',
      tokenType,
      maskedHint,
      scopes,
      expiresAt,
      rateLimitRemaining: Number.isFinite(rateRem) ? rateRem : null,
      rateLimitLimit: Number.isFinite(rateLim) ? rateLim : null,
    });
    auth.appendAudit(actorId, 'github.pat.verified', { githubLogin: meta.githubLogin, tokenType, maskedHint });
    return sendJson(res, 200, { ok: true, pat: meta });
  }
  if (p === '/api/github/pat/verify' && method === 'DELETE') {
    if (AUTH_REQUIRED && !session) return sendJson(res, 401, { error: 'Authentication required.' });
    const actorId = session?.user?.id || 'local';
    auth.deletePatMeta(actorId);
    auth.appendAudit(actorId, 'github.pat.disconnected');
    return sendJson(res, 200, { ok: true });
  }

  // 6. GitHub Issue & Edit-PR endpoints (caller X-GitHub-Token header OR optional server GITHUB_TOKEN env — never logged!)
  if (p === '/api/github/issue' && method === 'POST') {
    if (!session && AUTH_REQUIRED) return sendJson(res, 401, { error: 'Authentication required.' });
    if (session?.user?.mustResetPasswordOnFirstLogin) return sendJson(res, 403, { error: 'Reset your temporary password first.' });
    const token = String(req.headers['x-github-token'] || SERVER_GITHUB_TOKEN || '').trim();
    if (!token) return sendJson(res, 400, { error: 'No GitHub token supplied. Connect a fine-grained PAT in Connectors or set GITHUB_TOKEN on the server.' });

    let body;
    try { body = await readJsonBody(req); } catch { return sendJson(res, 400, { error: 'Invalid JSON body.' }); }
    const title = String(body.title || '').trim();
    const issueBody = String(body.body || '').trim();
    const labels = Array.isArray(body.labels) ? body.labels.filter((l) => typeof l === 'string' && l.length <= 40).slice(0, 8) : [];
    if (!title || title.length > 200 || !issueBody) return sendJson(res, 400, { error: 'Title and body are required.' });

    const ghRes = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/issues`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', 'User-Agent': 'oska-wiki-server' },
      body: JSON.stringify({ title, body: issueBody, labels }),
    });
    const ghData = await ghRes.json().catch(() => ({}));
    if (!ghRes.ok) {
      auth.appendAudit(session?.user?.id || 'pat-user', 'github.issue.failed', { status: ghRes.status, repo: GITHUB_REPO });
      return sendJson(res, ghRes.status, { error: ghData.message || `GitHub API error (${ghRes.status})` });
    }
    auth.appendAudit(session?.user?.id || 'pat-user', 'github.issue.created', { repo: GITHUB_REPO, number: ghData.number });
    return sendJson(res, 201, { ok: true, number: ghData.number, url: ghData.html_url });
  }

  if (p === '/api/github/edit-pr' && method === 'POST') {
    if (!session && AUTH_REQUIRED) return sendJson(res, 401, { error: 'Authentication required.' });
    if (session?.user?.mustResetPasswordOnFirstLogin) return sendJson(res, 403, { error: 'Reset your temporary password first.' });
    const token = String(req.headers['x-github-token'] || SERVER_GITHUB_TOKEN || '').trim();
    if (!token) return sendJson(res, 400, { error: 'No GitHub token supplied. Connect a fine-grained PAT in Connectors or set GITHUB_TOKEN on the server.' });

    let body;
    try { body = await readJsonBody(req); } catch { return sendJson(res, 400, { error: 'Invalid JSON body.' }); }
    const projectId = safeProjectId(body.projectId);
    if (!projectId) return sendJson(res, 400, { error: 'Invalid projectId.' });

    const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', 'User-Agent': 'oska-wiki-server' };
    try {
      const refRes = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/git/ref/heads/main`, { headers });
      if (!refRes.ok) throw new Error(`Failed reading main branch (${refRes.status})`);
      const refData = await refRes.json();
      const branch = `wiki/${projectId}-${Date.now().toString(36)}`;
      const brRes = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/git/refs`, {
        method: 'POST', headers, body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: refData.object.sha }),
      });
      if (!brRes.ok) throw new Error(`Failed creating branch (${brRes.status})`);

      const filePath = `src/data/projects/${projectId}.json`;
      const exRes = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/contents/${filePath}?ref=main`, { headers });
      let sha;
      let exObj = { id: projectId };
      if (exRes.ok) {
        const ef = await exRes.json();
        sha = ef.sha;
        exObj = JSON.parse(Buffer.from(String(ef.content).replace(/\n/g, ''), 'base64').toString('utf8'));
      }
      const nextObj = {
        ...exObj,
        summary: String(body.summary || exObj.summary || '').trim(),
        ownerRole: String(body.owner || exObj.ownerRole || '').trim(),
        priority: String(body.priority || exObj.priority || '').trim(),
        status: String(body.status || exObj.status || 'active').trim(),
        stage: String(body.stage || exObj.stage || '').trim(),
        manualOverrides: Array.from(new Set([...(exObj.manualOverrides || []), 'summary', 'ownerRole', 'priority', 'status', 'stage'])),
      };
      const putRes = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/contents/${filePath}`, {
        method: 'PUT', headers,
        body: JSON.stringify({
          message: `docs(${projectId}): update project metadata via OSKA Wiki`,
          content: Buffer.from(JSON.stringify(nextObj, null, 2) + '\n', 'utf8').toString('base64'),
          branch, sha,
        }),
      });
      if (!putRes.ok) throw new Error(`Failed committing file (${putRes.status})`);

      const actorLabel = session?.user?.id || 'pat-user';
      const prRes = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/pulls`, {
        method: 'POST', headers,
        body: JSON.stringify({
          title: `docs(${projectId}): update project metadata via OSKA Wiki`,
          head: branch, base: 'main',
          body: `Live metadata update submitted via OSKA Wiki (actor: \`${actorLabel}\`).\n\n- Updated fields: \`summary\`, \`ownerRole\`, \`priority\`, \`status\`, \`stage\`\n- Recorded in \`manualOverrides\` so imports preserve human edits.`,
        }),
      });
      const pr = await prRes.json().catch(() => ({}));
      if (!prRes.ok) throw new Error(pr.message || `Failed opening PR (${prRes.status})`);
      auth.appendAudit(actorLabel, 'github.pr.created', { repo: GITHUB_REPO, projectId, number: pr.number });
      return sendJson(res, 201, { ok: true, number: pr.number, url: pr.html_url, branch });
    } catch (err) {
      auth.appendAudit(session?.user?.id || 'pat-user', 'github.pr.failed', { repo: GITHUB_REPO, projectId, error: err.message });
      return sendJson(res, 502, { error: err.message });
    }
  }

  // 7. Superadmin-only endpoints (`inkesk` only; 403 for all 4 equal team accounts!)
  if (p.startsWith('/api/admin/')) {
    if (!session) return sendJson(res, 401, { error: 'Authentication required.' });
    if (session.user.role !== 'superadmin') {
      auth.appendAudit(session.user.id, 'admin.access.denied', { path: p });
      return sendJson(res, 403, { error: 'Superadmin access required (inkesk only).' });
    }
    if (p === '/api/admin/users' && method === 'GET') {
      const users = auth.loadUsers().map((u) => ({
        ...auth.sanitizeUser(u),
        activeSessions: auth.listSessionsCountFor(u.id),
      }));
      return sendJson(res, 200, { users });
    }
    const statusMatch = /^\/api\/admin\/users\/([^/]+)\/status$/.exec(p);
    if ((statusMatch || p === '/api/admin/users/status') && method === 'POST') {
      let body;
      try { body = await readJsonBody(req); } catch { return sendJson(res, 400, { error: 'Invalid JSON body.' }); }
      const targetId = (statusMatch ? statusMatch[1] : String(body.userId || '')).trim().toLowerCase();
      if (!targetId) return sendJson(res, 400, { error: 'userId is required.' });
      if (targetId === session.user.id) return sendJson(res, 400, { error: 'Cannot disable your own active superadmin account.' });
      const users = auth.loadUsers();
      const idx = users.findIndex((u) => u.id === targetId);
      if (idx < 0) return sendJson(res, 404, { error: 'User not found.' });
      users[idx].disabled = !!body.disabled;
      if (users[idx].disabled) {
        users[idx].sessionVersion = (users[idx].sessionVersion || 1) + 1;
        auth.invalidateUserSessions(targetId);
      }
      auth.saveUsers(users);
      auth.appendAudit(session.user.id, users[idx].disabled ? 'admin.user.disabled' : 'admin.user.enabled', { targetUser: targetId });
      return sendJson(res, 200, { ok: true, user: auth.sanitizeUser(users[idx]) });
    }
    const resetMatch = /^\/api\/admin\/users\/([^/]+)\/reset$/.exec(p);
    if ((resetMatch || p === '/api/admin/users/reset') && method === 'POST') {
      let body = {};
      if (!resetMatch) {
        try { body = await readJsonBody(req); } catch { return sendJson(res, 400, { error: 'Invalid JSON body.' }); }
      }
      const targetId = (resetMatch ? resetMatch[1] : String(body.userId || '')).trim().toLowerCase();
      if (!targetId) return sendJson(res, 400, { error: 'userId is required.' });
      const users = auth.loadUsers();
      const idx = users.findIndex((u) => u.id === targetId);
      if (idx < 0) return sendJson(res, 404, { error: 'User not found.' });
      const tempPassword = generateTempPassword();
      users[idx].passwordHash = hashPassword(tempPassword);
      users[idx].mustResetPasswordOnFirstLogin = true;
      users[idx].sessionVersion = (users[idx].sessionVersion || 1) + 1;
      users[idx].passwordUpdatedAt = new Date().toISOString();
      auth.saveUsers(users);
      auth.invalidateUserSessions(targetId);
      auth.appendAudit(session.user.id, 'admin.user.password_reset', { targetUser: targetId });
      // Returned ONCE to superadmin response (never logged or persisted in plaintext)
      return sendJson(res, 200, { ok: true, userId: targetId, temporaryPassword: tempPassword });
    }
    if (p === '/api/admin/audit' && method === 'GET') {
      const limit = Number(urlObj.searchParams.get('limit') || 200);
      return sendJson(res, 200, { entries: auth.readAudit(limit) });
    }
    if (p === '/api/admin/team-overview' && method === 'GET') {
      let principals = [];
      try { principals = JSON.parse(fs.readFileSync(PRINCIPALS_PATH, 'utf8')); } catch {}
      const users = auth.loadUsers();
      const usersById = new Map(users.map((u) => [u.id, u]));
      const patMetaAll = auth.readPatMeta();
      const tracker = feedService.buildTrackerPayload({
        publicOnly: false,
        viewerId: session.user.id,
        viewerRole: session.user.role,
      });
      const personById = new Map((tracker.byPerson || []).filter((m) => m.isTeam && m.rbacId).map((m) => [m.rbacId, m]));
      const auditEntries = auth.readAudit(200);
      const actionsByActor = new Map();
      for (const e of auditEntries) {
        const actor = String(e?.actor || '').toLowerCase();
        if (!actor) continue;
        if (!actionsByActor.has(actor)) actionsByActor.set(actor, []);
        const list = actionsByActor.get(actor);
        if (list.length < 5) list.push(e);
      }

      // Build handle -> primary superadmin/first owner map (matches feed.mjs attribution rules)
      const primaryByHandle = new Map();
      for (const pr of Array.isArray(principals) ? principals : []) {
        const handle = String(pr?.githubHandle || '').trim();
        if (!handle) continue;
        const low = handle.toLowerCase();
        const prev = primaryByHandle.get(low);
        if (!prev || (prev.role !== 'superadmin' && pr.role === 'superadmin')) {
          primaryByHandle.set(low, { id: String(pr.id).toLowerCase(), role: pr.role });
        }
      }

      const serverPatMeta = SERVER_GITHUB_TOKEN
        ? {
            configured: true,
            source: 'server-env',
            tokenType: SERVER_GITHUB_TOKEN.startsWith('github_pat_')
              ? 'fine-grained'
              : SERVER_GITHUB_TOKEN.startsWith('ghp_')
                ? 'classic'
                : 'env',
            maskedHint: `••••${SERVER_GITHUB_TOKEN.slice(-4)}`,
            githubLogin: null,
            scopes: [],
            expiresAt: null,
            verifiedAt: null,
            rateLimitRemaining: null,
          }
        : null;

      const members = (Array.isArray(principals) ? principals : []).map((pr) => {
        const id = String(pr.id).toLowerCase();
        const u = usersById.get(id) || null;
        const handle = String(pr.githubHandle || '').trim();
        const primary = handle ? primaryByHandle.get(handle.toLowerCase()) : null;
        const aliasOf = primary && primary.id !== id ? primary.id : null;
        const trk = personById.get(id) || null;
        const storedPat = patMetaAll[id] || null;
        const pat = storedPat
          ? { configured: true, source: 'session-verified', ...storedPat }
          : (pr.role === 'superadmin' && serverPatMeta)
            ? serverPatMeta
            : {
                configured: false,
                source: 'none',
                tokenType: null,
                maskedHint: null,
                githubLogin: null,
                scopes: [],
                expiresAt: null,
                verifiedAt: null,
                rateLimitRemaining: null,
              };
        return {
          id,
          displayLabel: pr.displayLabel || id,
          role: pr.role === 'superadmin' ? 'superadmin' : 'team',
          githubHandle: handle,
          aliasOf,
          disabled: u ? !!u.disabled : false,
          activeSessions: auth.listSessionsCountFor(id),
          mustResetPasswordOnFirstLogin: u ? !!u.mustResetPasswordOnFirstLogin : true,
          passwordUpdatedAt: u?.passwordUpdatedAt || null,
          pat,
          metrics: {
            prsOpened: trk?.prsOpened || 0,
            prsOpen: trk?.prsOpen || 0,
            prsUnreviewed: trk?.prsUnreviewed || 0,
            prsReviewed: trk?.prsReviewed || 0,
            prsMerged: trk?.prsMerged || 0,
            prsReviewedByThem: trk?.prsReviewedByThem || 0,
            reviewRequestsPending: trk?.reviewRequestsPending || 0,
            issuesOpened: trk?.issuesOpened || 0,
            issuesOpen: trk?.issuesOpen || 0,
            issuesAssignedOpen: trk?.issuesAssignedOpen || 0,
          },
          recentActions: actionsByActor.get(id) || [],
        };
      });

      return sendJson(res, 200, {
        generatedAt: new Date().toISOString(),
        serverGithubConfigured: !!SERVER_GITHUB_TOKEN,
        members,
      });
    }
  }

  return sendJson(res, 404, { error: `Unknown API route: ${p}` });
}

function serveStatic(req, res, urlObj) {
  let reqPath;
  try { reqPath = decodeURIComponent(urlObj.pathname); } catch { res.writeHead(400); return res.end('Bad Request'); }

  // Direct inline streaming route for uploaded research papers: GET /papers/<project-id>/<filename>
  const paperRouteMatch = /^\/papers\/([^/]+)\/([^/]+)$/.exec(reqPath);
  if (paperRouteMatch && (req.method === 'GET' || req.method === 'HEAD')) {
    const pid = safeProjectId(paperRouteMatch[1]);
    if (!pid || !VALID_PROJECT_VIS.has(pid)) {
      res.writeHead(404);
      return res.end('Not Found');
    }
    if (AUTH_REQUIRED && (VALID_PROJECT_VIS.get(pid) || 'private') !== 'public') {
      const session = auth.resolveUserFromRequest(req);
      if (!session) return sendJson(res, 401, { error: 'Authentication required to view private research paper.' });
      if (session.user.mustResetPasswordOnFirstLogin) return sendJson(res, 403, { error: 'Password reset required.' });
    }
    const resolved = papers.resolveFileByFilename(pid, paperRouteMatch[2]);
    if (!resolved) {
      res.writeHead(404);
      return res.end('Not Found');
    }
    return streamPaperFile(res, resolved, urlObj.searchParams.get('download') === '1');
  }

  // Gate private lazy JSON dossiers when AUTH_REQUIRED=true
  const dataMatch = /^\/data\/projects\/([^/]+)\.json$/.exec(reqPath);
  if (dataMatch) {
    const pid = safeProjectId(dataMatch[1]);
    if (!pid) { res.writeHead(400); return res.end('Bad Request'); }
    if (AUTH_REQUIRED) {
      const vis = VALID_PROJECT_VIS.get(pid) || 'private';
      if (vis !== 'public') {
        const session = auth.resolveUserFromRequest(req);
        if (!session) return sendJson(res, 401, { error: 'Authentication required to view private project dossier.' });
        if (session.user.mustResetPasswordOnFirstLogin) return sendJson(res, 403, { error: 'Password reset required before viewing private dossiers.' });
      }
    }
  }

  // Normalize & prevent directory traversal
  const rel = reqPath.replace(/^\/+/, '');
  let target = path.resolve(DIST_DIR, rel);
  if (target !== DIST_DIR && !target.startsWith(DIST_DIR + path.sep)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  // Check file or dir/index.html
  if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
    target = path.join(target, 'index.html');
  } else if (!fs.existsSync(target) && !path.extname(target)) {
    const idxHtml = path.join(target, 'index.html');
    if (fs.existsSync(idxHtml)) target = idxHtml;
    else target = path.join(DIST_DIR, 'index.html'); // SPA deep-link fallback
  }

  if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    setSecurityHeaders(res);
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Not Found');
  }

  const ext = path.extname(target).toLowerCase();
  const contentType = MIME[ext] || 'application/octet-stream';
  setSecurityHeaders(res);
  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': ext === '.html' || ext === '.json' ? 'no-cache' : 'public, max-age=3600',
  });
  fs.createReadStream(target).pipe(res);
}

const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
  if (urlObj.pathname.startsWith('/api/')) {
    handleApi(req, res, urlObj).catch((err) => {
      sendJson(res, 500, { error: 'Internal server error', detail: process.env.NODE_ENV === 'production' ? undefined : err.message });
    });
    return;
  }
  serveStatic(req, res, urlObj);
});

server.listen(PORT, HOST, () => {
  console.log(`[OK] OSKA Wiki production server listening at http://${HOST}:${PORT} (authRequired=${AUTH_REQUIRED}, usersBootstrapped=${auth.hasBootstrappedUsers()}, dist=${DIST_DIR})`);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    server.close(() => process.exit(0));
  });
}

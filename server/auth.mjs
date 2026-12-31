/**
 * OSKA Wiki Production Auth, RBAC, Session & Audit Module (zero external deps)
 * - Reads/writes salted scrypt hashes in <DATA_DIR>/users.json (mode 0o600).
 * - Stores opaque server-side sessions in <DATA_DIR>/sessions.json with TTL + sessionVersion check.
 * - Appends immutable audit records to <DATA_DIR>/audit.log.jsonl (NEVER logs secrets/tokens/passwords).
 * - Supports optional OIDC/reverse-proxy trusted header (TRUSTED_AUTH_HEADER).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const SESSION_COOKIE = 'oska_session';
export const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== 'string' || !storedHash.startsWith('scrypt:')) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3) return false;
  const [, salt, hex] = parts;
  try {
    const derived = crypto.scryptSync(String(password), salt, 64);
    const expected = Buffer.from(hex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function generateTempPassword() {
  return crypto.randomBytes(18).toString('base64url');
}

export function sha256(s) {
  return crypto.createHash('sha256').update(String(s)).digest('hex');
}

export function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (!k) continue;
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

export function createAuthStore({ dataDir, principalsPath, trustedHeader }) {
  const usersPath = path.join(dataDir, 'users.json');
  const sessionsPath = path.join(dataDir, 'sessions.json');
  const auditPath = path.join(dataDir, 'audit.log.jsonl');
  const patMetaPath = path.join(dataDir, 'pat-meta.json');
  const workspacesDir = path.join(dataDir, 'workspaces');

  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(workspacesDir, { recursive: true });

  const loginBuckets = new Map(); // ip -> { count, resetAt }

  function loadUsers() {
    if (!fs.existsSync(usersPath)) return [];
    try {
      const parsed = JSON.parse(fs.readFileSync(usersPath, 'utf8'));
      return Array.isArray(parsed.users) ? parsed.users : [];
    } catch {
      return [];
    }
  }

  function saveUsers(users) {
    fs.writeFileSync(
      usersPath,
      JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), users }, null, 2) + '\n',
      { encoding: 'utf8', mode: 0o600 }
    );
  }

  function loadSessions() {
    if (!fs.existsSync(sessionsPath)) return {};
    try {
      const raw = JSON.parse(fs.readFileSync(sessionsPath, 'utf8'));
      return raw && typeof raw === 'object' ? raw : {};
    } catch {
      return {};
    }
  }

  function saveSessions(map) {
    fs.writeFileSync(sessionsPath, JSON.stringify(map, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  }

  function appendAudit(actor, action, details = {}) {
    // Strip sensitive keys defensively
    const safe = {};
    for (const [k, v] of Object.entries(details || {})) {
      if (/(password|token|secret|authorization|cookie|hash)/i.test(k)) continue;
      safe[k] = typeof v === 'string' ? v.slice(0, 300) : v;
    }
    const entry = {
      timestamp: new Date().toISOString(),
      actor: String(actor || 'anonymous'),
      action: String(action),
      ...safe,
    };
    fs.appendFileSync(auditPath, JSON.stringify(entry) + '\n', { encoding: 'utf8', mode: 0o600 });
  }

  function readAudit(limit = 200) {
    if (!fs.existsSync(auditPath)) return [];
    const lines = fs.readFileSync(auditPath, 'utf8').trim().split(/\r?\n/).filter(Boolean);
    return lines
      .slice(-Math.min(500, Math.max(1, limit)))
      .reverse()
      .map((l) => {
        try { return JSON.parse(l); } catch { return null; }
      })
      .filter(Boolean);
  }

  function sanitizeUser(u) {
    if (!u) return null;
    return {
      id: u.id,
      role: u.role,
      displayLabel: u.displayLabel || u.id,
      permissions: Array.isArray(u.permissions) ? u.permissions : [],
      mustResetPasswordOnFirstLogin: !!u.mustResetPasswordOnFirstLogin,
      disabled: !!u.disabled,
      sessionVersion: u.sessionVersion || 1,
      createdAt: u.createdAt || '',
      passwordUpdatedAt: u.passwordUpdatedAt || '',
    };
  }

  function parseCookies(cookieHeader) {
    const out = {};
    if (!cookieHeader) return out;
    for (const pair of String(cookieHeader).split(';')) {
      const idx = pair.indexOf('=');
      if (idx <= 0) continue;
      const k = pair.slice(0, idx).trim();
      const v = pair.slice(idx + 1).trim();
      out[k] = decodeURIComponent(v);
    }
    return out;
  }

  function checkRateLimit(ip) {
    const key = String(ip || 'unknown');
    const now = Date.now();
    const bucket = loginBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      loginBuckets.set(key, { count: 1, resetAt: now + 60_000 });
      return true;
    }
    bucket.count++;
    return bucket.count <= 20;
  }

  function createSession(user) {
    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = sha256(rawToken);
    const sessions = loadSessions();
    const now = Date.now();
    // Prune expired
    for (const [k, v] of Object.entries(sessions)) {
      if (!v || v.expiresAt < now) delete sessions[k];
    }
    sessions[tokenHash] = {
      userId: user.id,
      sessionVersion: user.sessionVersion || 1,
      createdAt: new Date(now).toISOString(),
      expiresAt: now + SESSION_TTL_MS,
    };
    saveSessions(sessions);
    return rawToken;
  }

  function destroySession(rawToken) {
    if (!rawToken) return;
    const tokenHash = sha256(rawToken);
    const sessions = loadSessions();
    if (sessions[tokenHash]) {
      delete sessions[tokenHash];
      saveSessions(sessions);
    }
  }

  function resolveUserFromRequest(req) {
    // 1. Optional OIDC/reverse-proxy trusted header mode
    if (trustedHeader) {
      const hdr = req.headers[trustedHeader.toLowerCase()];
      const uid = typeof hdr === 'string' ? hdr.trim().toLowerCase() : '';
      if (uid) {
        const users = loadUsers();
        const found = users.find((u) => u.id === uid && !u.disabled);
        if (found) return { user: found, authMode: 'trusted-header', rawToken: null };
        // Fallback read against principals.json if users store not bootstrapped yet
        if (fs.existsSync(principalsPath)) {
          try {
            const principals = JSON.parse(fs.readFileSync(principalsPath, 'utf8'));
            const p = principals.find((x) => x.id === uid);
            if (p) return { user: { ...p, disabled: false, mustResetPasswordOnFirstLogin: false, sessionVersion: 1 }, authMode: 'trusted-header', rawToken: null };
          } catch {}
        }
      }
    }

    // 2. Opaque HttpOnly session cookie
    const cookies = parseCookies(req.headers.cookie);
    const rawToken = cookies[SESSION_COOKIE];
    if (!rawToken) return null;
    const sessions = loadSessions();
    const sess = sessions[sha256(rawToken)];
    if (!sess || sess.expiresAt < Date.now()) return null;

    const users = loadUsers();
    const user = users.find((u) => u.id === sess.userId);
    if (!user || user.disabled) return null;
    if ((user.sessionVersion || 1) !== (sess.sessionVersion || 1)) return null;
    return { user, authMode: 'session', rawToken };
  }

  function workspacePathFor(userId) {
    const safeId = String(userId).replace(/[^a-z0-9_-]/gi, '');
    return path.join(workspacesDir, `${safeId}.json`);
  }

  return {
    usersPath,
    hasBootstrappedUsers: () => loadUsers().length > 0,
    loadUsers,
    saveUsers,
    sanitizeUser,
    appendAudit,
    readAudit,
    checkRateLimit,
    createSession,
    destroySession,
    resolveUserFromRequest,
    readWorkspace: (userId) => {
      const p = workspacePathFor(userId);
      if (!fs.existsSync(p)) return null;
      try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; }
    },
    writeWorkspace: (userId, payload) => {
      const p = workspacePathFor(userId);
      fs.writeFileSync(p, JSON.stringify(payload, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
    },
    readPatMeta: () => {
      if (!fs.existsSync(patMetaPath)) return {};
      try {
        const parsed = JSON.parse(fs.readFileSync(patMetaPath, 'utf8'));
        return parsed && typeof parsed === 'object' ? parsed : {};
      } catch {
        return {};
      }
    },
    savePatMeta: (userId, meta) => {
      const all = (() => {
        if (!fs.existsSync(patMetaPath)) return {};
        try {
          const parsed = JSON.parse(fs.readFileSync(patMetaPath, 'utf8'));
          return parsed && typeof parsed === 'object' ? parsed : {};
        } catch {
          return {};
        }
      })();
      const key = String(userId || '').trim().toLowerCase();
      if (!key) return;
      // Whitelist safe metadata ONLY — raw token strings are never stored
      all[key] = {
        githubLogin: String(meta?.githubLogin || '').slice(0, 80),
        tokenType: String(meta?.tokenType || 'unknown').slice(0, 32),
        maskedHint: String(meta?.maskedHint || '').slice(0, 16),
        scopes: Array.isArray(meta?.scopes) ? meta.scopes.map((s) => String(s).slice(0, 40)).slice(0, 16) : [],
        expiresAt: meta?.expiresAt ? String(meta.expiresAt).slice(0, 40) : null,
        rateLimitRemaining: Number.isFinite(meta?.rateLimitRemaining) ? meta.rateLimitRemaining : null,
        rateLimitLimit: Number.isFinite(meta?.rateLimitLimit) ? meta.rateLimitLimit : null,
        verifiedAt: new Date().toISOString(),
      };
      fs.writeFileSync(patMetaPath, JSON.stringify(all, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
      return all[key];
    },
    deletePatMeta: (userId) => {
      if (!fs.existsSync(patMetaPath)) return;
      try {
        const all = JSON.parse(fs.readFileSync(patMetaPath, 'utf8'));
        const key = String(userId || '').trim().toLowerCase();
        if (all && typeof all === 'object' && key in all) {
          delete all[key];
          fs.writeFileSync(patMetaPath, JSON.stringify(all, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
        }
      } catch {}
    },
    listSessionsCountFor: (userId) => {
      const now = Date.now();
      return Object.values(loadSessions()).filter((s) => s && s.userId === userId && s.expiresAt > now).length;
    },
    invalidateUserSessions: (userId) => {
      const sessions = loadSessions();
      for (const [k, v] of Object.entries(sessions)) {
        if (v?.userId === userId) delete sessions[k];
      }
      saveSessions(sessions);
    },
  };
}

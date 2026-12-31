import { detectTokenType, encryptSecret, maskToken } from '../../../server/crypto.mjs';
import { getSql, isDbConfigured } from '../../../server/db.mjs';
import { appendDbAudit, readJsonBody, resolveDbSession } from '../../_db-auth.mjs';
import { sendJson } from '../../_shared.mjs';

export default async function handler(req, res) {
  if (!isDbConfigured()) {
    return sendJson(res, 503, { error: 'Neon Postgres (DATABASE_URL) is required for per-user encrypted PAT storage.' });
  }
  const session = await resolveDbSession(req);
  if (!session) return sendJson(res, 401, { error: 'Sign in required.' });
  if (session.user.must_reset_pw) return sendJson(res, 403, { error: 'Reset your temporary password first.' });

  const sql = getSql();
  const userId = session.user.id;

  if (req.method === 'GET') {
    const rows = await sql`
      SELECT github_login, token_type, masked_hint, scopes, expires_at, rate_limit_remaining, rate_limit_limit, verified_at
      FROM user_github_credentials
      WHERE user_id = ${userId}
      LIMIT 1
    `;
    if (rows.length === 0) return sendJson(res, 200, { connected: false, pat: null });
    const r = rows[0];
    return sendJson(res, 200, {
      connected: true,
      pat: {
        githubLogin: r.github_login,
        tokenType: r.token_type,
        maskedHint: r.masked_hint,
        scopes: r.scopes || [],
        expiresAt: r.expires_at,
        rateLimitRemaining: r.rate_limit_remaining,
        rateLimitLimit: r.rate_limit_limit,
        verifiedAt: r.verified_at,
      },
    });
  }

  if (req.method === 'POST') {
    if (!process.env.APP_ENCRYPTION_KEY) {
      return sendJson(res, 503, { error: 'APP_ENCRYPTION_KEY is not configured in Vercel Environment Variables.' });
    }
    let body = {};
    try { body = await readJsonBody(req); } catch {}
    const token = String(body.token || req.headers['x-github-token'] || '').trim();
    if (!token || token.length < 12) return sendJson(res, 400, { error: 'Supply a valid GitHub PAT.' });

    const ghRes = await fetch('https://api.github.com/user', {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'oska-wiki-pat-vault' },
    });
    if (!ghRes.ok) {
      await appendDbAudit(userId, 'github.pat.verify_failed', { status: ghRes.status });
      return sendJson(res, ghRes.status, { error: `GitHub rejected token (${ghRes.status}).` });
    }
    const ghUser = await ghRes.json().catch(() => ({}));
    const tokenType = detectTokenType(token);
    const maskedHint = maskToken(token);
    const rawScopes = ghRes.headers.get('x-oauth-scopes') || '';
    const scopes = rawScopes ? rawScopes.split(',').map((s) => s.trim()).filter(Boolean) : [];
    const expiresRaw = ghRes.headers.get('github-authentication-token-expiration') || null;
    const expiresAt = expiresRaw ? new Date(expiresRaw).toISOString() : null;
    const rateRem = Number(ghRes.headers.get('x-ratelimit-remaining'));
    const rateLim = Number(ghRes.headers.get('x-ratelimit-limit'));
    const encrypted = encryptSecret(token);

    await sql`
      INSERT INTO user_github_credentials (
        user_id, encrypted_token, github_login, token_type, masked_hint, scopes,
        expires_at, rate_limit_remaining, rate_limit_limit, verified_at, updated_at
      ) VALUES (
        ${userId}, ${encrypted}, ${ghUser?.login || ''}, ${tokenType}, ${maskedHint}, ${scopes},
        ${expiresAt}, ${Number.isFinite(rateRem) ? rateRem : null}, ${Number.isFinite(rateLim) ? rateLim : null},
        NOW(), NOW()
      )
      ON CONFLICT (user_id) DO UPDATE SET
        encrypted_token = EXCLUDED.encrypted_token,
        github_login = EXCLUDED.github_login,
        token_type = EXCLUDED.token_type,
        masked_hint = EXCLUDED.masked_hint,
        scopes = EXCLUDED.scopes,
        expires_at = EXCLUDED.expires_at,
        rate_limit_remaining = EXCLUDED.rate_limit_remaining,
        rate_limit_limit = EXCLUDED.rate_limit_limit,
        verified_at = NOW(),
        updated_at = NOW()
    `;
    await appendDbAudit(userId, 'github.pat.saved_encrypted', { githubLogin: ghUser?.login || '', tokenType, maskedHint });
    return sendJson(res, 200, {
      ok: true,
      pat: {
        githubLogin: ghUser?.login || '',
        tokenType,
        maskedHint,
        scopes,
        expiresAt,
        rateLimitRemaining: Number.isFinite(rateRem) ? rateRem : null,
        rateLimitLimit: Number.isFinite(rateLim) ? rateLim : null,
        verifiedAt: new Date().toISOString(),
      },
    });
  }

  if (req.method === 'DELETE') {
    await sql`DELETE FROM user_github_credentials WHERE user_id = ${userId}`;
    await appendDbAudit(userId, 'github.pat.disconnected');
    return sendJson(res, 200, { ok: true });
  }

  return sendJson(res, 405, { error: 'Method not allowed.' });
}

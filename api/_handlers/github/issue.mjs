import { appendDbAudit, getDecryptedUserPat, isDbConfigured, readJsonBody, resolveDbSession } from '../../_db-auth.mjs';
import { sendJson } from '../../_shared.mjs';

const GITHUB_REPO = process.env.GITHUB_REPO || 'ZenOska/Oska-Wiki';

export default async function handler(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed. Use POST.' });
  const session = isDbConfigured() ? await resolveDbSession(req) : null;
  if (isDbConfigured() && !session) return sendJson(res, 401, { error: 'Sign in required.' });
  if (session?.user?.must_reset_pw) return sendJson(res, 403, { error: 'Reset your temporary password first.' });

  const actor = session?.user?.id || 'pat-user';
  const userPat = session ? await getDecryptedUserPat(session.user.id) : null;
  const token = String(userPat || req.headers['x-github-token'] || '').trim();
  if (!token) {
    return sendJson(res, 400, {
      error: 'No GitHub PAT connected for your account. Connect your fine-grained PAT in /connectors first.',
    });
  }

  let body;
  try { body = await readJsonBody(req); } catch { return sendJson(res, 400, { error: 'Invalid JSON body.' }); }
  const title = String(body?.title || '').trim();
  const issueBody = String(body?.body || '').trim();
  const labels = Array.isArray(body?.labels)
    ? body.labels.filter((l) => typeof l === 'string' && l.length <= 40).slice(0, 8)
    : [];
  if (!title || title.length > 200 || !issueBody) {
    return sendJson(res, 400, { error: 'Title and body are required.' });
  }

  const ghRes = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/issues`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'oska-wiki-vercel',
    },
    body: JSON.stringify({ title, body: issueBody, labels }),
  });
  const ghData = await ghRes.json().catch(() => ({}));
  if (!ghRes.ok) {
    if (isDbConfigured()) await appendDbAudit(actor, 'github.issue.failed', { status: ghRes.status, repo: GITHUB_REPO });
    return sendJson(res, ghRes.status, { error: ghData.message || `GitHub API error (${ghRes.status})` });
  }
  if (isDbConfigured()) await appendDbAudit(actor, 'github.issue.created', { repo: GITHUB_REPO, number: ghData.number });
  return sendJson(res, 201, { ok: true, number: ghData.number, url: ghData.html_url });
}

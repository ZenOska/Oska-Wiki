import { appendDbAudit, getDecryptedUserPat, isDbConfigured, readJsonBody, resolveDbSession } from '../../_db-auth.mjs';
import { safePageId } from '../../_docs.mjs';
import { sendJson } from '../../_shared.mjs';

const GITHUB_REPO = process.env.GITHUB_REPO || 'ZenOska/Oska-Wiki';

export default async function handler(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed. Use POST.' });
  const session = isDbConfigured() ? await resolveDbSession(req) : null;
  if (isDbConfigured() && !session) return sendJson(res, 401, { error: 'Sign in required.' });
  if (session?.user?.must_reset_pw) return sendJson(res, 403, { error: 'Reset your temporary password first.' });

  const actor = session?.user?.id || 'pat-user';
  // Strictly prefer this RBAC user's own encrypted PAT from Neon; otherwise caller header
  const userPat = session ? await getDecryptedUserPat(session.user.id) : null;
  const token = String(userPat || req.headers['x-github-token'] || '').trim();
  if (!token) {
    return sendJson(res, 400, {
      error: 'No GitHub PAT connected for your account. Connect your fine-grained PAT in /connectors first.',
    });
  }

  let body;
  try { body = await readJsonBody(req); } catch { return sendJson(res, 400, { error: 'Invalid JSON body.' }); }
  const projectId = safePageId(body?.projectId);
  if (!projectId) return sendJson(res, 400, { error: 'Invalid projectId.' });

  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
    'User-Agent': 'oska-wiki-vercel',
  };

  try {
    const refRes = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/git/ref/heads/main`, { headers });
    if (!refRes.ok) throw new Error(`Failed reading main branch (${refRes.status})`);
    const refData = await refRes.json();

    const branch = `wiki/${projectId}-${Date.now().toString(36)}`;
    const brRes = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/git/refs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: refData.object.sha }),
    });
    if (!brRes.ok) throw new Error(`Failed creating branch (${brRes.status})`);

    const filePath = `src/data/projects/${projectId}.json`;
    const exRes = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/contents/${filePath}?ref=main`, { headers });
    let sha;
    let exObj = {
      id: projectId,
      name: String(body.name || projectId).trim().slice(0, 80),
      category: ['oska', 'eozkahq', 'independent'].includes(body.category) ? body.category : 'oska',
      sourceOrg: 'ZenOska',
      repoFullName: `Custom/${projectId}`,
      repoUrl: `https://github.com/${GITHUB_REPO}`,
      visibility: body.visibility === 'public' ? 'public' : 'private',
      provenance: {
        sourceOrg: 'ZenOska',
        sourceRepo: GITHUB_REPO,
        sourceUrl: `https://github.com/${GITHUB_REPO}`,
        sourceFile: 'OSKA Wiki custom project',
        retrievedAt: new Date().toISOString().slice(0, 10),
        confidence: 'verified',
      },
    };
    if (exRes.ok) {
      const ef = await exRes.json();
      sha = ef.sha;
      exObj = JSON.parse(Buffer.from(String(ef.content).replace(/\n/g, ''), 'base64').toString('utf8'));
    }

    const nextObj = {
      ...exObj,
      summary: String(body.summary ?? exObj.summary ?? '').trim(),
      ownerRole: String(body.owner ?? exObj.ownerRole ?? '').trim(),
      priority: String(body.priority ?? exObj.priority ?? '').trim(),
      status: String(body.status ?? exObj.status ?? 'active').trim(),
      stage: String(body.stage ?? exObj.stage ?? '').trim(),
      manualOverrides: Array.from(new Set([...(exObj.manualOverrides || []), 'summary', 'ownerRole', 'priority', 'status', 'stage'])),
    };

    const putRes = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/contents/${filePath}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        message: `docs(${projectId}): update project metadata via OSKA Wiki`,
        content: Buffer.from(JSON.stringify(nextObj, null, 2) + '\n', 'utf8').toString('base64'),
        branch,
        ...(sha ? { sha } : {}),
      }),
    });
    if (!putRes.ok) throw new Error(`Failed committing file (${putRes.status})`);

    const prRes = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/pulls`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        title: `docs(${projectId}): update project metadata via OSKA Wiki`,
        head: branch,
        base: 'main',
        body: `Live metadata update submitted via OSKA Wiki (actor: \`${actor}\`).\n\n- Updated fields: \`summary\`, \`ownerRole\`, \`priority\`, \`status\`, \`stage\`\n- Recorded in \`manualOverrides\` so imports preserve human edits.`,
      }),
    });
    const pr = await prRes.json().catch(() => ({}));
    if (!prRes.ok) throw new Error(pr.message || `Failed opening PR (${prRes.status})`);

    if (isDbConfigured()) {
      await appendDbAudit(actor, 'github.pr.created', { repo: GITHUB_REPO, projectId, number: pr.number });
    }
    return sendJson(res, 201, { ok: true, number: pr.number, url: pr.html_url, branch });
  } catch (err) {
    if (isDbConfigured()) {
      await appendDbAudit(actor, 'github.pr.failed', { repo: GITHUB_REPO, projectId, error: err instanceof Error ? err.message : 'unknown' });
    }
    return sendJson(res, 502, { error: err instanceof Error ? err.message : 'Failed to open PR.' });
  }
}

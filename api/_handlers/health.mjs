import { isPublicOnly, sendJson } from '../_shared.mjs';

export default function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }
  return sendJson(res, 200, {
    status: 'ok',
    service: 'oska-wiki',
    runtime: 'vercel-serverless',
    authRequired: false,
    usersBootstrapped: false,
    persistenceMode: 'browser-local',
    publicOnly: isPublicOnly(),
    serverGithubConfigured: Boolean(process.env.GITHUB_TOKEN),
    githubRepo: process.env.GITHUB_REPO || 'ZenOska/Oska-Wiki',
    timestamp: new Date().toISOString(),
  });
}

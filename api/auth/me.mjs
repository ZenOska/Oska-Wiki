import { sendJson } from '../_shared.mjs';

export default function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }
  return sendJson(res, 200, {
    authenticated: false,
    authRequired: false,
    usersBootstrapped: false,
    persistenceMode: 'browser-local',
    serverGithubConfigured: Boolean(process.env.GITHUB_TOKEN),
    user: null,
  });
}

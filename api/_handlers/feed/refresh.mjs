import { getDecryptedUserPat, isDbConfigured, resolveDbSession } from '../../_db-auth.mjs';
import { createVercelFeedService, isPublicOnly, sendJson } from '../../_shared.mjs';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed. Use POST.' });
  }

  // Strictly separated auth: authenticated user's own encrypted PAT -> else dedicated read-only service GITHUB_TOKEN
  let token = '';
  let viewerId = null;
  let viewerRole = 'guest';
  if (isDbConfigured()) {
    const session = await resolveDbSession(req);
    if (session && !session.user.must_reset_pw) {
      viewerId = session.user.id;
      viewerRole = session.user.role;
      token = (await getDecryptedUserPat(session.user.id)) || '';
    }
  }
  if (!token) {
    token = String(process.env.GITHUB_TOKEN || '').trim();
  }
  if (!token) {
    return sendJson(res, 400, {
      error: 'No GitHub token connected. Connect your personal PAT in /connectors (encrypted per RBAC account) or configure read-only service GITHUB_TOKEN.',
    });
  }

  try {
    const feedService = createVercelFeedService();
    const meta = await feedService.refreshLiveEvents({ token, persist: false });
    const feed = feedService.buildFeedPayload({
      publicOnly: isPublicOnly(),
      viewerId,
      viewerRole,
      eventsOverride: meta.eventsCache,
      trackerOverride: meta.trackerCache,
    });
    return sendJson(res, 200, {
      ok: true,
      fetched: meta.fetched,
      trackerRepos: meta.trackerRepos,
      trackerScanned: meta.trackerScanned,
      retrievedAt: meta.retrievedAt,
      persisted: false,
      feed,
    });
  } catch (err) {
    return sendJson(res, 502, {
      error: err instanceof Error ? err.message : 'GitHub live sync failed.',
    });
  }
}

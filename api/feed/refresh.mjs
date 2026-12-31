import { createVercelFeedService, isPublicOnly, sendJson } from '../_shared.mjs';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed. Use POST.' });
  }
  const token = String(req.headers['x-github-token'] || process.env.GITHUB_TOKEN || '').trim();
  if (!token) {
    return sendJson(res, 400, {
      error: 'Live sync on Vercel requires GITHUB_TOKEN in Vercel Environment Variables or a GitHub PAT connected in /connectors.',
    });
  }

  try {
    const feedService = createVercelFeedService();
    const meta = await feedService.refreshLiveEvents({ token, persist: false });
    const feed = feedService.buildFeedPayload({
      publicOnly: isPublicOnly(),
      viewerId: null,
      viewerRole: 'guest',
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

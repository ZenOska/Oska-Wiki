import { createVercelFeedService, isPublicOnly, sendJson } from '../../_shared.mjs';

export default function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }
  const feedService = createVercelFeedService();
  return sendJson(res, 200, feedService.buildTrackerPayload({
    publicOnly: isPublicOnly(),
    viewerId: null,
    viewerRole: 'guest',
  }));
}

import path from 'node:path';
import { createFeedService } from '../server/feed.mjs';

export function isPublicOnly() {
  return String(process.env.BUILD_VISIBILITY || 'public').toLowerCase() !== 'team';
}

export function createVercelFeedService() {
  const rootDir = process.cwd();
  return createFeedService({
    rootDir,
    bundlePath: path.join(rootDir, 'src/data/generated/ide-bundle.json'),
    cachePath: path.join(rootDir, 'src/data/generated/github-feed-cache.json'),
  });
}

export function setSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
}

export function sendJson(res, status, payload) {
  setSecurityHeaders(res);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

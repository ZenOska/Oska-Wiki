/**
 * OSKA Wiki Live GitHub Activity Feed & PR/Issue Tracker Engine (zero external deps, Node 22)
 * Unifies:
 *   1. Live GitHub org/user events (cached in github-feed-cache.json; refreshed on demand via token or local `gh` CLI)
 *   2. Verified repo commits, releases, issues & PRs from project scan snapshots
 *   3. RBAC-aware live GraphQL PR & Issue Tracker (cached in github-pr-tracker-cache.json):
 *      - Tracks PRs opened, open & unmerged, unreviewed (human vs bot!), reviewed (approved / changes_requested / commented), merged, closed
 *      - Tracks Issues opened, open, closed, assignees, labels, age
 *      - Rolls up BOTH Project-wise (byProject) AND Individual-wise (byPerson) across all RBAC team members
 * Produces normalized events, 84-day activity heatmap, per-repo velocity stats, latest highlight, and tracker payload.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const LIVE_ENDPOINTS = [
  'users/Inkesk-Dozing/events?per_page=100',
  'orgs/ZenOska/events?per_page=100',
  'orgs/eOzkahq/events?per_page=100',
  'orgs/Omu-sora/events?per_page=50',
  'orgs/Decidenso/events?per_page=50',
];

const BOT_LOGINS = new Set([
  'copilot-pull-request-reviewer',
  'copilot',
  'dependabot',
  'dependabot-preview',
  'github-actions',
  'coderabbitai',
  'netlify',
  'vercel',
  'renovate',
  'codecov',
  'sonarcloud',
  'eozka-bot',
]);

function isBotLogin(login) {
  const l = String(login || '').toLowerCase();
  if (!l) return false;
  if (l.endsWith('[bot]') || l.endsWith('-bot')) return true;
  return BOT_LOGINS.has(l);
}

function redact(s) {
  return String(s || '')
    .replace(/\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{12,}\b/g, '[REDACTED]')
    .replace(/\bgithub_pat_[A-Za-z0-9_]{12,}\b/g, '[REDACTED]')
    .replace(/\btskey-[A-Za-z0-9_-]{12,}\b/g, '[REDACTED]')
    .replace(/\bsk-[A-Za-z0-9_-]{16,}\b/g, '[REDACTED]')
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._-]{16,}/gi, 'Bearer [REDACTED]')
    .replace(/(password|passwd|secret|token|apikey|api_key|eoi_api_token)\s*[:=]\s*["']?[^\s"'`,;]{6,}/gi, '$1=[REDACTED]');
}

function safeJson(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return fallback;
  }
}

function writeAtomic(filePath, obj) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const text = JSON.stringify(obj, null, 2) + '\n';
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  try {
    fs.writeFileSync(tmp, text, 'utf8');
    fs.renameSync(tmp, filePath);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch {}
    if (err && (err.code === 'EXDEV' || err.code === 'EBUSY' || err.code === 'EPERM')) {
      fs.writeFileSync(filePath, text, 'utf8');
    } else {
      throw err;
    }
  }
}

function ageInDays(iso, nowMs) {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 0;
  return Math.max(0, Math.floor((nowMs - ms) / 86400000));
}

function normalizeGitHubEvent(ev, repoMap) {
  const repo = String(ev?.repo?.name || '').trim();
  if (!repo) return null;
  const repoKey = repo.toLowerCase();
  const mapped = repoMap.get(repoKey) || null;
  const orgLower = repoKey.split('/')[0];
  const isTrackedOrg = ['zenoska', 'eozkahq', 'omu-sora', 'decidenso'].includes(orgLower);
  if (!mapped && !isTrackedOrg) return null;

  const actor = String(ev?.actor?.login || 'unknown');
  const ts = String(ev?.created_at || '');
  const date = ts.slice(0, 10);
  const payload = ev?.payload || {};
  const type = String(ev?.type || '');
  const baseUrl = `https://github.com/${repo}`;

  let kind = null;
  let title = '';
  let detail = '';
  let ref = '';
  let url = baseUrl;

  if (type === 'PushEvent') {
    kind = 'push';
    const branch = String(payload.ref || '').replace(/^refs\/heads\//, '') || 'main';
    const commits = Array.isArray(payload.commits) ? payload.commits : [];
    const count = payload.size || commits.length || 1;
    const rawMsg = commits[commits.length - 1]?.message?.split('\n')[0] || '';
    const shortSha = payload.head ? String(payload.head).slice(0, 7) : '';
    ref = branch;
    if (count > 1) {
      title = `Pushed ${count} commits to ${branch}`;
      detail = commits.length > 0
        ? redact(commits.map((c) => `${String(c.sha || '').slice(0, 7)} ${String(c.message || '').split('\n')[0]}`).slice(-3).join(' · ')).slice(0, 220)
        : (shortSha ? `HEAD ${shortSha}` : '');
    } else if (rawMsg) {
      title = `Pushed to ${branch}: ${redact(rawMsg).slice(0, 110)}`;
      detail = shortSha ? `Commit ${shortSha}` : '';
    } else {
      title = `Pushed update to ${branch}`;
      detail = shortSha ? `Commit ${shortSha}` : '';
    }
    url = payload.head ? `${baseUrl}/commit/${payload.head}` : `${baseUrl}/commits/${branch}`;
  } else if (type === 'PullRequestEvent') {
    const action = String(payload.action || '');
    if (!['opened', 'reopened', 'closed', 'merged', 'ready_for_review'].includes(action)) return null;
    const pr = payload.pull_request || {};
    const merged = action === 'merged' || Boolean(pr.merged) || (action === 'closed' && Boolean(pr.merged_at));
    kind = merged ? 'pr_merged' : action === 'closed' ? 'pr_closed' : 'pr_opened';
    const num = payload.number || pr.number || '';
    const rawTitle = pr.title ? redact(pr.title).slice(0, 120) : '';
    ref = num ? `#${num}` : '';
    const verb = merged ? 'Merged' : action === 'closed' ? 'Closed' : action === 'reopened' ? 'Reopened' : 'Opened';
    const branchFlow = pr.head?.ref && pr.base?.ref ? `${pr.head.ref} → ${pr.base.ref}` : '';
    title = rawTitle ? `${verb} PR ${ref}: ${rawTitle}` : `${verb} PR ${ref}${branchFlow ? ` (${branchFlow})` : ''}`;
    detail = rawTitle ? branchFlow : '';
    url = pr.html_url || (num ? `${baseUrl}/pull/${num}` : `${baseUrl}/pulls`);
  } else if (type === 'PullRequestReviewEvent') {
    kind = 'review';
    const pr = payload.pull_request || {};
    const num = pr.number || '';
    ref = num ? `#${num}` : '';
    const state = String(payload.review?.state || 'reviewed').toLowerCase();
    title = `Reviewed PR ${ref} (${state}): ${redact(pr.title || '').slice(0, 100)}`;
    detail = redact(payload.review?.body || '').slice(0, 160);
    url = payload.review?.html_url || pr.html_url || `${baseUrl}/pulls`;
  } else if (type === 'IssuesEvent') {
    const action = String(payload.action || 'updated');
    const issue = payload.issue || {};
    const num = issue.number || '';
    kind = action === 'closed' ? 'issue_closed' : 'issue_opened';
    ref = num ? `#${num}` : '';
    title = `${action === 'closed' ? 'Closed' : 'Opened'} issue ${ref}: ${redact(issue.title || '').slice(0, 110)}`;
    detail = Array.isArray(issue.labels) ? issue.labels.map((l) => l.name).filter(Boolean).slice(0, 4).join(', ') : '';
    url = issue.html_url || (num ? `${baseUrl}/issues/${num}` : `${baseUrl}/issues`);
  } else if (type === 'IssueCommentEvent') {
    kind = 'issue_comment';
    const issue = payload.issue || {};
    const num = issue.number || '';
    ref = num ? `#${num}` : '';
    title = `Commented on ${ref}: ${redact(issue.title || '').slice(0, 100)}`;
    detail = redact(payload.comment?.body || '').replace(/\s+/g, ' ').slice(0, 160);
    url = payload.comment?.html_url || issue.html_url || `${baseUrl}/issues`;
  } else if (type === 'ReleaseEvent') {
    kind = 'release';
    const rel = payload.release || {};
    ref = String(rel.tag_name || '');
    title = `Published release ${ref}${rel.name && rel.name !== ref ? ` — ${redact(rel.name).slice(0, 80)}` : ''}`;
    detail = redact(rel.body || '').replace(/\s+/g, ' ').slice(0, 160);
    url = rel.html_url || `${baseUrl}/releases`;
  } else if (type === 'CreateEvent') {
    kind = 'create';
    const refType = String(payload.ref_type || 'branch');
    ref = String(payload.ref || repo.split('/')[1]);
    title = `Created ${refType} ${ref}`;
    detail = redact(payload.description || '').slice(0, 140);
    url = refType === 'branch' || refType === 'tag' ? `${baseUrl}/tree/${encodeURIComponent(ref)}` : baseUrl;
  } else {
    return null;
  }

  return {
    id: `gh-${ev.id}`,
    kind,
    repo,
    projectId: mapped?.id || null,
    projectName: mapped?.name || repo.split('/')[1] || repo,
    category: mapped?.category || 'other',
    visibility: mapped ? mapped.visibility : (ev.public === false ? 'private' : 'public'),
    actor,
    title,
    detail,
    ref,
    url,
    timestamp: ts,
    date,
    source: 'live-github',
  };
}

async function fetchEndpointEvents(endpoint, token) {
  if (token) {
    const res = await fetch(`https://api.github.com/${endpoint}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'oska-wiki-feed',
      },
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  }
  try {
    const out = execFileSync('gh', ['api', endpoint], {
      encoding: 'utf8',
      timeout: 10_000,
      maxBuffer: 8 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const parsed = JSON.parse(out);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function runGraphQL(query, token) {
  if (token) {
    const res = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'User-Agent': 'oska-wiki-feed-tracker',
      },
      body: JSON.stringify({ query }),
    });
    if (!res.ok) return null;
    return await res.json();
  }
  try {
    const out = execFileSync('gh', ['api', 'graphql', '-f', `query=${query}`], {
      encoding: 'utf8',
      timeout: 25_000,
      maxBuffer: 16 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return JSON.parse(out);
  } catch (err) {
    // gh exits non-zero when a single aliased repo returns NOT_FOUND, yet still emits partial data JSON on stdout
    const stdout = err && typeof err.stdout === 'string' ? err.stdout : '';
    if (stdout.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(stdout);
        if (parsed && parsed.data) return parsed;
      } catch {}
    }
    return null;
  }
}

function escapeGqlStr(s) {
  return String(s || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function buildTrackerBatchQuery(repos) {
  const parts = repos.map((repo, idx) => {
    const [owner, name] = repo.split('/');
    return `r${idx}: repository(owner: "${escapeGqlStr(owner)}", name: "${escapeGqlStr(name)}") {
      nameWithOwner
      isPrivate
      pullRequests(first: 25, orderBy: {field: UPDATED_AT, direction: DESC}) {
        nodes {
          number
          title
          state
          isDraft
          createdAt
          updatedAt
          mergedAt
          closedAt
          url
          author { login }
          labels(first: 6) { nodes { name } }
          reviewRequests(first: 6) {
            nodes {
              requestedReviewer {
                __typename
                ... on User { login }
              }
            }
          }
          reviews(last: 20) {
            nodes {
              state
              submittedAt
              author { login }
            }
          }
        }
      }
      issues(first: 25, orderBy: {field: UPDATED_AT, direction: DESC}) {
        nodes {
          number
          title
          state
          createdAt
          updatedAt
          closedAt
          url
          author { login }
          assignees(first: 5) { nodes { login } }
          labels(first: 6) { nodes { name } }
        }
      }
    }`;
  });
  return `{ ${parts.join('\n')} }`;
}

function computeReviewSummary(prNode) {
  const authorLower = String(prNode?.author?.login || '').toLowerCase();
  const rawReviews = Array.isArray(prNode?.reviews?.nodes) ? prNode.reviews.nodes : [];
  // Keep latest state per reviewer login (chronological order from reviews(last: 20))
  const humanByLogin = new Map();
  const botByLogin = new Map();

  for (const rev of rawReviews) {
    const login = String(rev?.author?.login || '').trim();
    if (!login) continue;
    const lower = login.toLowerCase();
    const state = String(rev?.state || 'COMMENTED').toUpperCase();
    const submittedAt = String(rev?.submittedAt || '');
    if (state === 'PENDING' || state === 'DISMISSED') continue;
    const entry = { login, state, submittedAt, isBot: isBotLogin(login) };
    if (entry.isBot) {
      botByLogin.set(lower, entry);
    } else {
      // Skip author self-comments when deciding human peer review state
      if (lower === authorLower && state === 'COMMENTED') continue;
      // Preserve decisive states (APPROVED / CHANGES_REQUESTED) over trailing COMMENTED from same reviewer
      const prev = humanByLogin.get(lower);
      if (!prev || state === 'APPROVED' || state === 'CHANGES_REQUESTED' || prev.state === 'COMMENTED') {
        humanByLogin.set(lower, entry);
      }
    }
  }

  const humanReviewers = Array.from(humanByLogin.values());
  const botReviewers = Array.from(botByLogin.values());
  let reviewState = 'unreviewed';
  if (humanReviewers.some((r) => r.state === 'CHANGES_REQUESTED')) reviewState = 'changes_requested';
  else if (humanReviewers.some((r) => r.state === 'APPROVED')) reviewState = 'approved';
  else if (humanReviewers.some((r) => r.state === 'COMMENTED')) reviewState = 'commented';

  const requestedReviewers = Array.isArray(prNode?.reviewRequests?.nodes)
    ? prNode.reviewRequests.nodes
      .map((n) => n?.requestedReviewer?.login)
      .filter((l) => typeof l === 'string' && l.length > 0)
    : [];

  return { reviewState, humanReviewers, botReviewers, requestedReviewers };
}

export function createFeedService({ rootDir, bundlePath, cachePath, trackerCachePath, principalsPath }) {
  const resolvedTrackerPath = trackerCachePath || path.join(path.dirname(cachePath), 'github-pr-tracker-cache.json');
  const resolvedPrincipalsPath = principalsPath || path.join(rootDir, 'src/data/rbac/principals.json');

  function loadPrincipals() {
    const list = safeJson(resolvedPrincipalsPath, []);
    const byHandle = new Map();
    const team = [];
    for (const u of Array.isArray(list) ? list : []) {
      if (!u?.id) continue;
      const handle = String(u.githubHandle || '').trim();
      const entry = {
        id: String(u.id).toLowerCase(),
        githubHandle: handle,
        role: u.role === 'superadmin' ? 'superadmin' : 'team',
        displayName: String(u.displayLabel || u.id).replace(/\s*\([^)]*\)\s*$/, '').trim() || String(u.id),
        aliasOf: null,
      };
      if (handle) {
        const key = handle.toLowerCase();
        const existing = byHandle.get(key);
        if (!existing) {
          byHandle.set(key, entry);
        } else if (existing.role !== 'superadmin' && entry.role === 'superadmin') {
          existing.aliasOf = entry.id;
          byHandle.set(key, entry);
        } else {
          entry.aliasOf = existing.id;
        }
      }
      team.push(entry);
    }
    return { team, byHandle };
  }

  function loadRepoMap() {
    const bundle = safeJson(bundlePath, { projects: [] });
    const map = new Map();
    for (const p of bundle.projects || []) {
      const info = {
        id: p.id,
        name: p.name,
        category: p.category,
        visibility: p.visibility || 'private',
        repoFullName: p.repoFullName || '',
        repoUrl: p.repoUrl || '',
      };
      if (p.repoFullName && !p.repoFullName.startsWith('Local')) {
        map.set(p.repoFullName.toLowerCase(), info);
      }
      if (p.id === 'decidenso') {
        map.set('decidenso/deciden', info);
        map.set('decidenso/wiki', info);
        map.set('decidenso/.github', info);
      }
      if (p.id === 'zenoska-web-foundation') {
        map.set('zenoska/oska-wiki', info);
        map.set('zenoska/info-website', info);
      }
    }
    return { bundle, repoMap: map };
  }

  function getTrackedRepoNames(bundle) {
    const seen = new Set();
    const out = [];
    for (const p of bundle.projects || []) {
      const r = String(p.repoFullName || '').trim();
      if (!r || r.startsWith('Local') || !r.includes('/')) continue;
      const low = r.toLowerCase();
      if (seen.has(low)) continue;
      seen.add(low);
      out.push(r);
    }
    return out;
  }

  function buildTrackerPayload({ publicOnly = false, viewerId = null, viewerRole = 'guest', trackerOverride = null } = {}) {
    const { bundle, repoMap } = loadRepoMap();
    const { team, byHandle } = loadPrincipals();
    const cache = trackerOverride || safeJson(resolvedTrackerPath, { retrievedAt: null, source: 'none', reposScanned: 0, repos: [] });
    const nowMs = Date.now();

    const mapRbacId = (login) => {
      if (!login) return null;
      return byHandle.get(String(login).toLowerCase())?.id || null;
    };

    const byProject = [];
    const personMap = new Map();

    // Seed all 5 RBAC team members upfront so every member always appears even with 0 open items
    for (const m of team) {
      personMap.set(m.id, {
        key: m.id,
        rbacId: m.id,
        githubHandle: m.githubHandle || m.id,
        displayName: m.displayName,
        role: m.role,
        isTeam: true,
        aliasOf: m.aliasOf || null,
        prsOpened: 0,
        prsOpen: 0,
        prsOpenUnmerged: 0,
        prsDraft: 0,
        prsUnreviewed: 0,
        prsReviewed: 0,
        prsApproved: 0,
        prsChangesRequested: 0,
        prsMerged: 0,
        prsClosedUnmerged: 0,
        prsReviewedByThem: 0,
        reviewRequestsPending: 0,
        issuesOpened: 0,
        issuesOpen: 0,
        issuesClosed: 0,
        issuesAssignedOpen: 0,
        prsAuthored: [],
        prsToReview: [],
        issuesAuthored: [],
        issuesAssigned: [],
      });
    }

    const ensurePerson = (login) => {
      const clean = String(login || '').trim();
      if (!clean) return null;
      const lower = clean.toLowerCase();
      const teamHit = byHandle.get(lower);
      if (teamHit) return personMap.get(teamHit.id);
      if (isBotLogin(clean)) return null; // keep individual roster human-focused
      const extKey = `gh:${lower}`;
      if (!personMap.has(extKey)) {
        personMap.set(extKey, {
          key: extKey,
          rbacId: null,
          githubHandle: clean,
          displayName: clean,
          role: 'external',
          isTeam: false,
          prsOpened: 0,
          prsOpen: 0,
          prsOpenUnmerged: 0,
          prsDraft: 0,
          prsUnreviewed: 0,
          prsReviewed: 0,
          prsApproved: 0,
          prsChangesRequested: 0,
          prsMerged: 0,
          prsClosedUnmerged: 0,
          prsReviewedByThem: 0,
          reviewRequestsPending: 0,
          issuesOpened: 0,
          issuesOpen: 0,
          issuesClosed: 0,
          issuesAssignedOpen: 0,
          prsAuthored: [],
          prsToReview: [],
          issuesAuthored: [],
          issuesAssigned: [],
        });
      }
      return personMap.get(extKey);
    };

    const summary = {
      prsTotal: 0,
      prsOpen: 0,
      prsDraft: 0,
      prsUnreviewed: 0,
      prsReviewed: 0,
      prsApproved: 0,
      prsChangesRequested: 0,
      prsOpenUnmerged: 0,
      prsMerged: 0,
      prsClosedUnmerged: 0,
      issuesTotal: 0,
      issuesOpen: 0,
      issuesClosed: 0,
      stalePrs7d: 0,
    };

    const needsReviewQueue = [];
    let reposVisible = 0;

    for (const r of cache.repos || []) {
      const repoName = String(r.repo || '').trim();
      if (!repoName) continue;
      const mapped = repoMap.get(repoName.toLowerCase()) || null;
      const visibility = r.isPrivate ? 'private' : (mapped?.visibility || 'public');
      if (publicOnly && visibility !== 'public') continue;
      reposVisible++;

      const projRollup = {
        projectId: mapped?.id || null,
        projectName: mapped?.name || repoName.split('/')[1] || repoName,
        repo: repoName,
        category: mapped?.category || 'other',
        visibility,
        prsTotal: 0,
        prsOpen: 0,
        prsDraft: 0,
        prsUnreviewed: 0,
        prsReviewed: 0,
        prsApproved: 0,
        prsChangesRequested: 0,
        prsOpenUnmerged: 0,
        prsMerged: 0,
        prsClosedUnmerged: 0,
        issuesTotal: 0,
        issuesOpen: 0,
        issuesClosed: 0,
        stalePrs7d: 0,
        prs: [],
        issues: [],
      };

      for (const p of r.prs || []) {
        const state = p.state === 'MERGED' ? 'merged' : p.state === 'CLOSED' ? 'closed' : 'open';
        const author = String(p.author || 'unknown');
        const humanReviewers = (Array.isArray(p.humanReviewers) ? p.humanReviewers : []).map((rv) => ({
          login: rv.login,
          rbacId: mapRbacId(rv.login),
          state: rv.state,
          submittedAt: rv.submittedAt || '',
          isBot: false,
        }));
        const botReviewers = (Array.isArray(p.botReviewers) ? p.botReviewers : []).map((rv) => ({
          login: rv.login,
          rbacId: null,
          state: rv.state,
          submittedAt: rv.submittedAt || '',
          isBot: true,
        }));
        const ageDays = ageInDays(p.createdAt, nowMs);
        const item = {
          id: `pr-${repoName}#${p.number}`,
          number: Number(p.number),
          title: redact(String(p.title || '')).slice(0, 160),
          repo: repoName,
          projectId: projRollup.projectId,
          projectName: projRollup.projectName,
          category: projRollup.category,
          visibility,
          author,
          authorRbacId: mapRbacId(author),
          state,
          draft: Boolean(p.draft),
          createdAt: p.createdAt || '',
          updatedAt: p.updatedAt || '',
          mergedAt: p.mergedAt || '',
          closedAt: p.closedAt || '',
          ageDays,
          reviewState: p.reviewState || 'unreviewed',
          humanReviewers,
          botReviewers,
          requestedReviewers: Array.isArray(p.requestedReviewers) ? p.requestedReviewers : [],
          labels: Array.isArray(p.labels) ? p.labels.slice(0, 6) : [],
          url: p.url || `https://github.com/${repoName}/pull/${p.number}`,
        };

        projRollup.prs.push(item);
        projRollup.prsTotal++;
        summary.prsTotal++;

        if (state === 'open') {
          projRollup.prsOpen++;
          summary.prsOpen++;
          projRollup.prsOpenUnmerged++;
          summary.prsOpenUnmerged++;
          if (item.draft) {
            projRollup.prsDraft++;
            summary.prsDraft++;
          }
          if (ageDays >= 7) {
            projRollup.stalePrs7d++;
            summary.stalePrs7d++;
          }
          if (item.reviewState === 'unreviewed') {
            projRollup.prsUnreviewed++;
            summary.prsUnreviewed++;
            if (!item.draft) needsReviewQueue.push(item);
          } else {
            projRollup.prsReviewed++;
            summary.prsReviewed++;
            if (item.reviewState === 'approved') {
              projRollup.prsApproved++;
              summary.prsApproved++;
            } else if (item.reviewState === 'changes_requested') {
              projRollup.prsChangesRequested++;
              summary.prsChangesRequested++;
            }
          }
        } else if (state === 'merged') {
          projRollup.prsMerged++;
          summary.prsMerged++;
        } else {
          projRollup.prsClosedUnmerged++;
          summary.prsClosedUnmerged++;
        }

        // Attribute to author
        const authorPerson = ensurePerson(author);
        if (authorPerson) {
          authorPerson.prsOpened++;
          authorPerson.prsAuthored.push(item);
          if (state === 'open') {
            authorPerson.prsOpen++;
            authorPerson.prsOpenUnmerged++;
            if (item.draft) authorPerson.prsDraft++;
            if (item.reviewState === 'unreviewed') authorPerson.prsUnreviewed++;
            else {
              authorPerson.prsReviewed++;
              if (item.reviewState === 'approved') authorPerson.prsApproved++;
              else if (item.reviewState === 'changes_requested') authorPerson.prsChangesRequested++;
            }
          } else if (state === 'merged') {
            authorPerson.prsMerged++;
          } else {
            authorPerson.prsClosedUnmerged++;
          }
        }

        // Attribute human reviews given
        for (const rv of humanReviewers) {
          const revPerson = ensurePerson(rv.login);
          if (revPerson) revPerson.prsReviewedByThem++;
        }

        // Attribute pending review requests on open PRs
        if (state === 'open') {
          for (const reqLogin of item.requestedReviewers) {
            const reqPerson = ensurePerson(reqLogin);
            if (reqPerson) {
              reqPerson.reviewRequestsPending++;
              reqPerson.prsToReview.push(item);
            }
          }
        }
      }

      for (const iss of r.issues || []) {
        const state = iss.state === 'CLOSED' ? 'closed' : 'open';
        const author = String(iss.author || 'unknown');
        const assignees = Array.isArray(iss.assignees) ? iss.assignees.filter(Boolean) : [];
        const item = {
          id: `iss-${repoName}#${iss.number}`,
          number: Number(iss.number),
          title: redact(String(iss.title || '')).slice(0, 160),
          repo: repoName,
          projectId: projRollup.projectId,
          projectName: projRollup.projectName,
          category: projRollup.category,
          visibility,
          author,
          authorRbacId: mapRbacId(author),
          assignees,
          assigneeRbacIds: assignees.map(mapRbacId).filter(Boolean),
          state,
          createdAt: iss.createdAt || '',
          updatedAt: iss.updatedAt || '',
          closedAt: iss.closedAt || '',
          ageDays: ageInDays(iss.createdAt, nowMs),
          labels: Array.isArray(iss.labels) ? iss.labels.slice(0, 6) : [],
          url: iss.url || `https://github.com/${repoName}/issues/${iss.number}`,
        };

        projRollup.issues.push(item);
        projRollup.issuesTotal++;
        summary.issuesTotal++;
        if (state === 'open') {
          projRollup.issuesOpen++;
          summary.issuesOpen++;
        } else {
          projRollup.issuesClosed++;
          summary.issuesClosed++;
        }

        const authorPerson = ensurePerson(author);
        if (authorPerson) {
          authorPerson.issuesOpened++;
          authorPerson.issuesAuthored.push(item);
          if (state === 'open') authorPerson.issuesOpen++;
          else authorPerson.issuesClosed++;
        }

        if (state === 'open') {
          for (const asg of assignees) {
            const asgPerson = ensurePerson(asg);
            if (asgPerson) {
              asgPerson.issuesAssignedOpen++;
              asgPerson.issuesAssigned.push(item);
            }
          }
        }
      }

      if (projRollup.prsTotal > 0 || projRollup.issuesTotal > 0) {
        // Put open PRs first (unreviewed first, then oldest), then merged/closed
        projRollup.prs.sort((a, b) => {
          const rank = (x) => x.state === 'open' ? (x.reviewState === 'unreviewed' ? 0 : 1) : x.state === 'merged' ? 2 : 3;
          return rank(a) - rank(b) || String(b.updatedAt).localeCompare(String(a.updatedAt));
        });
        projRollup.issues.sort((a, b) => {
          const rank = (x) => x.state === 'open' ? 0 : 1;
          return rank(a) - rank(b) || String(b.updatedAt).localeCompare(String(a.updatedAt));
        });
        byProject.push(projRollup);
      }
    }

    byProject.sort((a, b) =>
      (b.prsOpen - a.prsOpen)
      || (b.prsUnreviewed - a.prsUnreviewed)
      || (b.issuesOpen - a.issuesOpen)
      || (b.prsTotal + b.issuesTotal) - (a.prsTotal + a.issuesTotal)
    );

    needsReviewQueue.sort((a, b) => b.ageDays - a.ageDays || String(a.createdAt).localeCompare(String(b.createdAt)));

    const byPerson = Array.from(personMap.values()).sort((a, b) => {
      if (a.isTeam !== b.isTeam) return a.isTeam ? -1 : 1;
      if (a.isTeam && b.isTeam) {
        if (a.role !== b.role) return a.role === 'superadmin' ? -1 : 1;
        return (b.prsOpen + b.issuesOpen) - (a.prsOpen + a.issuesOpen);
      }
      return (b.prsOpened + b.issuesOpened) - (a.prsOpened + a.issuesOpened);
    });

    // Keep per-person item lists tidy (open first, capped at 50)
    for (const p of byPerson) {
      p.prsAuthored.sort((a, b) => {
        const rank = (x) => x.state === 'open' ? 0 : x.state === 'merged' ? 1 : 2;
        return rank(a) - rank(b) || String(b.updatedAt).localeCompare(String(a.updatedAt));
      });
      p.prsAuthored = p.prsAuthored.slice(0, 50);
      p.issuesAuthored.sort((a, b) => (a.state === 'open' ? 0 : 1) - (b.state === 'open' ? 0 : 1) || String(b.updatedAt).localeCompare(String(a.updatedAt)));
      p.issuesAuthored = p.issuesAuthored.slice(0, 50);
      p.issuesAssigned = p.issuesAssigned.slice(0, 30);
    }

    return {
      generatedAt: new Date().toISOString(),
      lastSyncedAt: cache.retrievedAt || bundle.generatedAt || new Date().toISOString(),
      source: cache.source || 'none',
      viewerId: viewerId || null,
      viewerRole: viewerRole || 'guest',
      publicOnly,
      reposScanned: cache.reposScanned || reposVisible,
      reposWithActivity: byProject.length,
      summary,
      byProject,
      byPerson,
      needsReviewQueue: needsReviewQueue.slice(0, 60),
    };
  }

  function collectSnapshotEvents(bundle, repoMap) {
    const events = [];
    const deepScan = safeJson(path.join(rootDir, 'src/data/generated/github-deep-scan.json'), []);
    const unified = safeJson(path.join(rootDir, 'src/data/generated/unified-extras-projects.json'), { newItems: [] });
    const decidenso = safeJson(path.join(rootDir, 'src/data/generated/decidenso-scan.json'), null);
    const byId = new Map((bundle.projects || []).map((p) => [p.id, p]));

    for (const item of deepScan) {
      const p = byId.get(item.id);
      if (!p) continue;
      const baseUrl = p.repoUrl || `https://github.com/${item.repoFullName}`;
      for (const c of (item.commits || []).slice(0, 6)) {
        const msg = redact(String(c.message || '').split('\n')[0]);
        const isMerge = /^merge pull request #(\d+)/i.test(msg);
        events.push({
          id: `snap-commit-${p.id}-${c.sha}`,
          kind: isMerge ? 'pr_merged' : 'push',
          repo: item.repoFullName,
          projectId: p.id,
          projectName: p.name,
          category: p.category,
          visibility: p.visibility || 'private',
          actor: item.repoFullName.split('/')[0],
          title: isMerge ? msg.slice(0, 120) : `Commit ${c.sha}: ${msg.slice(0, 110)}`,
          detail: `Default branch: ${item.defaultBranch || 'main'}`,
          ref: c.sha,
          url: `${baseUrl}/commit/${c.sha}`,
          timestamp: c.date ? `${c.date}T12:00:00Z` : '',
          date: c.date || '',
          source: 'repo-snapshot',
        });
      }
      for (const r of (item.releases || []).slice(0, 3)) {
        events.push({
          id: `snap-rel-${p.id}-${r.tag}`,
          kind: 'release',
          repo: item.repoFullName,
          projectId: p.id,
          projectName: p.name,
          category: p.category,
          visibility: p.visibility || 'private',
          actor: item.repoFullName.split('/')[0],
          title: `Release ${r.tag}${r.name && r.name !== r.tag ? ` — ${redact(r.name).slice(0, 80)}` : ''}`,
          detail: 'Published GitHub release',
          ref: r.tag,
          url: `${baseUrl}/releases/tag/${encodeURIComponent(r.tag)}`,
          timestamp: r.publishedAt ? `${r.publishedAt}T12:00:00Z` : '',
          date: r.publishedAt || '',
          source: 'repo-snapshot',
        });
      }
      for (const pr of (item.openPRs || []).slice(0, 4)) {
        events.push({
          id: `snap-pr-${p.id}-${pr.number}`,
          kind: 'pr_opened',
          repo: item.repoFullName,
          projectId: p.id,
          projectName: p.name,
          category: p.category,
          visibility: p.visibility || 'private',
          actor: item.repoFullName.split('/')[0],
          title: `Open PR #${pr.number}: ${redact(pr.title).slice(0, 110)}`,
          detail: 'Awaiting review / merge',
          ref: `#${pr.number}`,
          url: `${baseUrl}/pull/${pr.number}`,
          timestamp: p.pushedAt || '',
          date: (p.pushedAt || '').slice(0, 10),
          source: 'repo-snapshot',
        });
      }
      for (const iss of (item.openIssues || []).slice(0, 3)) {
        events.push({
          id: `snap-iss-${p.id}-${iss.number}`,
          kind: 'issue_opened',
          repo: item.repoFullName,
          projectId: p.id,
          projectName: p.name,
          category: p.category,
          visibility: p.visibility || 'private',
          actor: item.repoFullName.split('/')[0],
          title: `Open issue #${iss.number}: ${redact(iss.title).slice(0, 110)}`,
          detail: 'Open tracked issue',
          ref: `#${iss.number}`,
          url: `${baseUrl}/issues/${iss.number}`,
          timestamp: p.pushedAt || '',
          date: (p.pushedAt || '').slice(0, 10),
          source: 'repo-snapshot',
        });
      }
    }

    for (const n of unified.newItems || []) {
      const p = byId.get(n.id);
      if (!p) continue;
      for (const c of (n.commits || []).slice(0, 4)) {
        const msg = redact(String(c.message || '').split('\n')[0]);
        events.push({
          id: `snap-local-${p.id}-${c.sha}`,
          kind: /^merge pull request/i.test(msg) ? 'pr_merged' : 'push',
          repo: p.repoFullName,
          projectId: p.id,
          projectName: p.name,
          category: p.category,
          visibility: p.visibility || 'private',
          actor: p.sourceOrg || 'local',
          title: `Commit ${c.sha}: ${msg.slice(0, 110)}`,
          detail: `Branch: ${p.defaultBranch || 'main'}`,
          ref: c.sha,
          url: p.repoUrl || '',
          timestamp: c.date ? `${c.date}T12:00:00Z` : '',
          date: c.date || '',
          source: 'repo-snapshot',
        });
      }
    }

    if (decidenso && byId.has(decidenso.id)) {
      const p = byId.get(decidenso.id);
      for (const c of decidenso.commits || []) {
        events.push({
          id: `snap-decidenso-${c.sha}`,
          kind: 'push',
          repo: decidenso.repoFullName,
          projectId: p.id,
          projectName: p.name,
          category: p.category,
          visibility: 'private',
          actor: 'Decidenso',
          title: `Commit ${c.sha}: ${redact(c.message).slice(0, 110)}`,
          detail: 'Decidenso org repository',
          ref: c.sha,
          url: decidenso.orgUrl,
          timestamp: c.date ? `${c.date}T12:00:00Z` : '',
          date: c.date || '',
          source: 'repo-snapshot',
        });
      }
    }

    for (const ev of events) {
      const mapped = repoMap.get(ev.repo.toLowerCase());
      if (mapped) {
        ev.projectId = mapped.id;
        ev.projectName = mapped.name;
        ev.category = mapped.category;
      }
    }
    return events;
  }

  function buildFeedPayload({ publicOnly = false, viewerId = null, viewerRole = 'guest', eventsOverride = null, trackerOverride = null } = {}) {
    const { bundle, repoMap } = loadRepoMap();
    const cache = eventsOverride || safeJson(cachePath, { retrievedAt: null, events: [] });
    const liveEvents = (cache.events || []).map((ev) => {
      const mapped = repoMap.get(String(ev.repo || '').toLowerCase());
      return mapped
        ? { ...ev, projectId: mapped.id, projectName: mapped.name, category: mapped.category, visibility: mapped.visibility }
        : ev;
    });
    const snapEvents = collectSnapshotEvents(bundle, repoMap);

    const seen = new Set();
    const combined = [];
    for (const ev of [...liveEvents, ...snapEvents]) {
      if (!ev || !ev.timestamp) continue;
      if (publicOnly && ev.visibility !== 'public') continue;
      const sig = `${ev.repo.toLowerCase()}|${ev.kind}|${ev.ref || ev.id}`;
      if (seen.has(sig)) continue;
      seen.add(sig);
      combined.push(ev);
    }

    combined.sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)));

    const anchorMs = combined.length > 0 ? Math.max(Date.now(), Date.parse(combined[0].timestamp) || Date.now()) : Date.now();
    const anchorDate = new Date(anchorMs);
    anchorDate.setUTCHours(0, 0, 0, 0);
    const dayCounts = new Map();
    for (let i = 83; i >= 0; i--) {
      const d = new Date(anchorDate.getTime() - i * 86400000).toISOString().slice(0, 10);
      dayCounts.set(d, { date: d, count: 0, pushes: 0, prs: 0, issues: 0, releases: 0 });
    }

    const repoStats = new Map();
    const now7 = anchorDate.getTime() - 7 * 86400000;
    const now30 = anchorDate.getTime() - 30 * 86400000;
    const activeRepos7d = new Set();
    const activeRepos30d = new Set();
    let pushes = 0;
    let prsMerged = 0;
    let prsOpened = 0;
    let issues = 0;
    let releases = 0;

    for (const ev of combined) {
      if (ev.kind === 'push') pushes++;
      else if (ev.kind === 'pr_merged') prsMerged++;
      else if (ev.kind === 'pr_opened') prsOpened++;
      else if (ev.kind === 'issue_opened' || ev.kind === 'issue_closed' || ev.kind === 'issue_comment') issues++;
      else if (ev.kind === 'release') releases++;

      const ms = Date.parse(ev.timestamp) || 0;
      if (ms >= now7) activeRepos7d.add(ev.repo);
      if (ms >= now30) activeRepos30d.add(ev.repo);

      const cell = dayCounts.get(ev.date);
      if (cell) {
        cell.count++;
        if (ev.kind === 'push') cell.pushes++;
        else if (ev.kind.startsWith('pr_') || ev.kind === 'review') cell.prs++;
        else if (ev.kind.startsWith('issue')) cell.issues++;
        else if (ev.kind === 'release') cell.releases++;
      }

      const rk = ev.repo;
      const rs = repoStats.get(rk) || {
        repo: rk,
        projectId: ev.projectId,
        projectName: ev.projectName,
        category: ev.category,
        count: 0,
        pushes: 0,
        prs: 0,
        issues: 0,
        releases: 0,
        latestAt: ev.timestamp,
      };
      rs.count++;
      if (ev.kind === 'push') rs.pushes++;
      else if (ev.kind.startsWith('pr_') || ev.kind === 'review') rs.prs++;
      else if (ev.kind.startsWith('issue')) rs.issues++;
      else if (ev.kind === 'release') rs.releases++;
      if (ev.timestamp > rs.latestAt) rs.latestAt = ev.timestamp;
      repoStats.set(rk, rs);
    }

    const repoVelocity = Array.from(repoStats.values())
      .sort((a, b) => b.count - a.count || String(b.latestAt).localeCompare(String(a.latestAt)))
      .slice(0, 10);

    const latestHighlight = combined.find((e) => ['pr_merged', 'push', 'release', 'pr_opened'].includes(e.kind)) || combined[0] || null;
    const tracker = buildTrackerPayload({ publicOnly, viewerId, viewerRole, trackerOverride });

    return {
      generatedAt: new Date().toISOString(),
      lastSyncedAt: cache.retrievedAt || bundle.generatedAt || new Date().toISOString(),
      liveCount: liveEvents.length,
      stats: {
        totalEvents: combined.length,
        pushes,
        prsMerged,
        prsOpened,
        issues,
        releases,
        activeRepos7d: activeRepos7d.size,
        activeRepos30d: activeRepos30d.size,
        trackedRepos: (bundle.projects || []).filter((p) => !publicOnly || p.visibility === 'public').length,
      },
      latestHighlight,
      dailyHeatmap: Array.from(dayCounts.values()),
      repoVelocity,
      events: combined.slice(0, 260),
      tracker,
    };
  }

  async function refreshTrackerData({ token = '', persist = true } = {}) {
    const { bundle } = loadRepoMap();
    const repoNames = getTrackedRepoNames(bundle);
    const BATCH_SIZE = 8;
    const collected = [];
    let succeededBatches = 0;

    for (let i = 0; i < repoNames.length; i += BATCH_SIZE) {
      const batch = repoNames.slice(i, i + BATCH_SIZE);
      const res = await runGraphQL(buildTrackerBatchQuery(batch), token);
      const data = res?.data;
      if (!data) continue;
      succeededBatches++;

      for (let j = 0; j < batch.length; j++) {
        const node = data[`r${j}`];
        if (!node || !node.nameWithOwner) continue;
        const prs = (node.pullRequests?.nodes || []).filter(Boolean).map((pr) => {
          const rev = computeReviewSummary(pr);
          return {
            number: pr.number,
            title: redact(String(pr.title || '')).slice(0, 180),
            state: pr.state,
            draft: Boolean(pr.isDraft),
            createdAt: pr.createdAt || '',
            updatedAt: pr.updatedAt || '',
            mergedAt: pr.mergedAt || '',
            closedAt: pr.closedAt || '',
            url: pr.url || '',
            author: pr.author?.login || 'unknown',
            labels: (pr.labels?.nodes || []).map((l) => l?.name).filter(Boolean).slice(0, 6),
            reviewState: rev.reviewState,
            humanReviewers: rev.humanReviewers,
            botReviewers: rev.botReviewers,
            requestedReviewers: rev.requestedReviewers,
          };
        });
        const issues = (node.issues?.nodes || []).filter(Boolean).map((iss) => ({
          number: iss.number,
          title: redact(String(iss.title || '')).slice(0, 180),
          state: iss.state,
          createdAt: iss.createdAt || '',
          updatedAt: iss.updatedAt || '',
          closedAt: iss.closedAt || '',
          url: iss.url || '',
          author: iss.author?.login || 'unknown',
          assignees: (iss.assignees?.nodes || []).map((a) => a?.login).filter(Boolean).slice(0, 5),
          labels: (iss.labels?.nodes || []).map((l) => l?.name).filter(Boolean).slice(0, 6),
        }));
        collected.push({
          repo: node.nameWithOwner,
          isPrivate: Boolean(node.isPrivate),
          prs,
          issues,
        });
      }
    }

    const trackerCache = collected.length > 0
      ? {
          retrievedAt: new Date().toISOString(),
          source: token ? 'github-graphql-token' : 'gh-cli-graphql',
          reposScanned: repoNames.length,
          repos: collected,
        }
      : null;

    if (persist && trackerCache) {
      writeAtomic(resolvedTrackerPath, trackerCache);
    }
    return {
      reposScanned: repoNames.length,
      reposCollected: collected.length,
      succeededBatches,
      retrievedAt: new Date().toISOString(),
      trackerCache,
    };
  }

  async function refreshLiveEvents({ token = '', persist = true } = {}) {
    const { repoMap } = loadRepoMap();
    const rawLists = await Promise.all(LIVE_ENDPOINTS.map((ep) => fetchEndpointEvents(ep, token)));
    const seen = new Set();
    const normalized = [];
    for (const list of rawLists) {
      for (const rawEv of list) {
        if (!rawEv?.id || seen.has(rawEv.id)) continue;
        seen.add(rawEv.id);
        const norm = normalizeGitHubEvent(rawEv, repoMap);
        if (norm) normalized.push(norm);
      }
    }
    normalized.sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)));
    const eventsCache = normalized.length > 0
      ? {
          retrievedAt: new Date().toISOString(),
          source: token ? 'github-rest-token' : 'gh-cli',
          events: normalized,
        }
      : null;
    if (persist && eventsCache) {
      writeAtomic(cachePath, eventsCache);
    }
    let trackerMeta = { reposCollected: 0, reposScanned: 0, trackerCache: null };
    try {
      trackerMeta = await refreshTrackerData({ token, persist });
    } catch {}
    return {
      fetched: normalized.length,
      trackerRepos: trackerMeta.reposCollected,
      trackerScanned: trackerMeta.reposScanned,
      retrievedAt: new Date().toISOString(),
      eventsCache,
      trackerCache: trackerMeta.trackerCache,
    };
  }

  return { buildFeedPayload, buildTrackerPayload, refreshLiveEvents, refreshTrackerData };
}

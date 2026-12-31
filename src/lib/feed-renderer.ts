import { ICONS } from './ide-icons';
import { esc } from './ide-renderers';
import type {
  FeedEvent,
  FeedEventKind,
  FeedHeatmapCell,
  FeedPayload,
  FeedTrackerPayload,
  IdeProject,
  SidebarGroup,
  TrackerIssueItem,
  TrackerPersonRollup,
  TrackerPrItem,
  TrackerProjectRollup,
} from './ide-types';

export type FeedViewMode = 'stream' | 'projects' | 'members' | 'needs-review';
export type FeedTrackerFilter = '' | 'unreviewed' | 'reviewed' | 'open_unmerged' | 'merged' | 'issues_open';

export interface FeedUiState {
  viewMode: FeedViewMode;
  search: string;
  kindFilter: string; // '' | 'push' | 'pr_merged' | 'pr' | 'issue' | 'release'
  groupFilter: string; // '' | sidebar group id
  stackMode: 'burst' | 'repo' | 'flat';
  expandedStacks: Set<string>;
  expandedProjects: Set<string>;
  selectedMemberKey: string; // '' = all members table, or rbacId / 'gh:login'
  showExternalMembers: boolean;
  trackerFilter: FeedTrackerFilter;
  dismissedHighlightId?: string;
}

export function relativeTime(iso: string): string {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso.slice(0, 10);
  const diff = Math.max(0, Date.now() - ms);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  return iso.slice(0, 10);
}

function eventBadge(kind: FeedEventKind): { label: string; tone: string; icon: string } {
  switch (kind) {
    case 'pr_merged':
      return { label: 'Merged', tone: 'purple', icon: ICONS.gitMerge };
    case 'pr_opened':
      return { label: 'PR Opened', tone: 'ok', icon: ICONS.gitPr };
    case 'pr_closed':
      return { label: 'PR Closed', tone: 'muted', icon: ICONS.gitPr };
    case 'push':
      return { label: 'Pushed', tone: 'accent', icon: ICONS.gitCommit };
    case 'release':
      return { label: 'Released', tone: 'amber', icon: ICONS.tag };
    case 'issue_opened':
      return { label: 'Issue', tone: 'warn', icon: ICONS.info };
    case 'issue_closed':
      return { label: 'Closed', tone: 'ok', icon: ICONS.check };
    case 'issue_comment':
      return { label: 'Comment', tone: 'muted', icon: ICONS.info };
    case 'review':
      return { label: 'Reviewed', tone: 'accent', icon: ICONS.check };
    default:
      return { label: 'Created', tone: 'muted', icon: ICONS.plus };
  }
}

function reviewStatePill(pr: TrackerPrItem): string {
  if (pr.state === 'merged') {
    const revNote = pr.humanReviewers.length > 0 ? ` · ${pr.humanReviewers.map((r) => `@${r.rbacId || r.login}`).slice(0, 2).join(', ')}` : '';
    return `<span class="feed-pill feed-pill--purple">${ICONS.gitMerge} Merged${esc(revNote)}</span>`;
  }
  if (pr.state === 'closed') {
    return `<span class="feed-pill feed-pill--muted">Closed (unmerged)</span>`;
  }
  if (pr.draft) {
    return `<span class="feed-pill feed-pill--muted">Draft</span>`;
  }
  switch (pr.reviewState) {
    case 'approved':
      return `<span class="feed-pill feed-pill--ok">${ICONS.check} Approved</span>`;
    case 'changes_requested':
      return `<span class="feed-pill feed-pill--warn">Changes req.</span>`;
    case 'commented':
      return `<span class="feed-pill feed-pill--accent">Reviewed (comment)</span>`;
    default:
      return `<span class="feed-pill feed-pill--amber">Not reviewed</span>`;
  }
}

function renderReviewerSummary(pr: TrackerPrItem): string {
  const parts: string[] = [];
  if (pr.humanReviewers.length > 0) {
    parts.push(
      pr.humanReviewers
        .map((r) => {
          const st = r.state === 'APPROVED' ? '✓' : r.state === 'CHANGES_REQUESTED' ? '!' : '·';
          return `<span class="trk-rev trk-rev--${r.state.toLowerCase()}">${st} @${esc(r.rbacId || r.login)}</span>`;
        })
        .join(' ')
    );
  }
  if (pr.requestedReviewers.length > 0) {
    parts.push(`<span class="trk-rev trk-rev--req">Req: ${pr.requestedReviewers.map((l) => `@${esc(l)}`).join(', ')}</span>`);
  }
  if (pr.humanReviewers.length === 0 && pr.botReviewers.length > 0) {
    parts.push(`<span class="trk-rev trk-rev--bot">Bot only (${esc(pr.botReviewers.map((b) => b.login).slice(0, 2).join(', '))})</span>`);
  }
  return parts.length ? parts.join(' ') : '<span class="trk-muted">No reviewers yet</span>';
}

function renderHeatmapSvg(cells: FeedHeatmapCell[]): string {
  if (!cells.length) return '';
  const max = Math.max(1, ...cells.map((c) => c.count));
  const levelOf = (n: number) => {
    if (n <= 0) return 0;
    const ratio = n / max;
    if (n === 1 || ratio <= 0.2) return 1;
    if (ratio <= 0.45) return 2;
    if (ratio <= 0.72) return 3;
    return 4;
  };

  const cols: FeedHeatmapCell[][] = [];
  for (let i = 0; i < cells.length; i += 7) {
    cols.push(cells.slice(i, i + 7));
  }
  const cellSize = 12;
  const gap = 3;
  const w = cols.length * (cellSize + gap) - gap + 4;
  const h = 7 * (cellSize + gap) - gap + 4;

  const rects = cols.map((col, cx) =>
    col.map((c, ry) => {
      const lv = levelOf(c.count);
      const x = 2 + cx * (cellSize + gap);
      const y = 2 + ry * (cellSize + gap);
      const tip = `${c.date}: ${c.count} event${c.count === 1 ? '' : 's'} (${c.pushes} pushes, ${c.prs} PRs, ${c.issues} issues)`;
      return `<rect class="hm-cell hm-cell--${lv}" x="${x}" y="${y}" width="${cellSize}" height="${cellSize}" rx="2.5"><title>${esc(tip)}</title></rect>`;
    }).join('')
  ).join('');

  const startLabel = cells[0]?.date || '';
  const endLabel = cells[cells.length - 1]?.date || '';
  return `
    <div class="feed-viz-card">
      <div class="feed-viz-card__head">
        <div>
          <h3 class="feed-viz-card__title">Activity Pulse (12 Weeks)</h3>
          <span class="feed-viz-card__sub mono">${esc(startLabel)} → ${esc(endLabel)}</span>
        </div>
        <div class="hm-legend" aria-hidden="true">
          <span>Less</span>
          <i class="hm-swatch hm-cell--0"></i>
          <i class="hm-swatch hm-cell--1"></i>
          <i class="hm-swatch hm-cell--2"></i>
          <i class="hm-swatch hm-cell--3"></i>
          <i class="hm-swatch hm-cell--4"></i>
          <span>More</span>
        </div>
      </div>
      <div class="hm-svg-wrap">
        <svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="12-week repository activity heatmap">${rects}</svg>
      </div>
    </div>`;
}

function renderVelocityCard(feed: FeedPayload): string {
  const rows = feed.repoVelocity.slice(0, 7);
  const max = Math.max(1, ...rows.map((r) => r.count));
  return `
    <div class="feed-viz-card">
      <div class="feed-viz-card__head">
        <div>
          <h3 class="feed-viz-card__title">Most Active Repositories</h3>
          <span class="feed-viz-card__sub">Pushes · PRs · Issues</span>
        </div>
        <span class="feed-viz-card__legend">
          <span><i class="vdot vdot--push"></i>Push</span>
          <span><i class="vdot vdot--pr"></i>PR</span>
          <span><i class="vdot vdot--issue"></i>Issue</span>
        </span>
      </div>
      <div class="vel-list">
        ${rows.length ? rows.map((r) => {
          const wPush = Math.round((r.pushes / max) * 100);
          const wPr = Math.round((r.prs / max) * 100);
          const wIss = Math.round((r.issues / max) * 100);
          const wOther = Math.max(0, Math.round((r.count / max) * 100) - wPush - wPr - wIss);
          return `<div class="vel-row">
            ${r.projectId
              ? `<button type="button" class="vel-row__name link-btn" data-open-project-tab="${esc(r.projectId)}">${esc(r.projectName)}</button>`
              : `<span class="vel-row__name mono">${esc(r.projectName)}</span>`}
            <div class="vel-bar">
              ${wPush ? `<span class="vel-seg vel-seg--push" style="width:${wPush}%"></span>` : ''}
              ${wPr ? `<span class="vel-seg vel-seg--pr" style="width:${wPr}%"></span>` : ''}
              ${wIss ? `<span class="vel-seg vel-seg--issue" style="width:${wIss}%"></span>` : ''}
              ${wOther ? `<span class="vel-seg vel-seg--other" style="width:${wOther}%"></span>` : ''}
            </div>
            <span class="vel-row__count mono num">${r.count}</span>
          </div>`;
        }).join('') : '<p style="margin:8px 0 0;font-size:12.5px;color:var(--text-muted);">No repository activity recorded yet.</p>'}
      </div>
    </div>`;
}

interface FeedStack {
  key: string;
  repo: string;
  projectId: string | null;
  projectName: string;
  category: string;
  latest: FeedEvent;
  items: FeedEvent[];
}

function buildStacks(events: FeedEvent[], mode: 'burst' | 'repo' | 'flat'): FeedStack[] {
  if (mode === 'flat') {
    return events.map((ev) => ({
      key: ev.id,
      repo: ev.repo,
      projectId: ev.projectId,
      projectName: ev.projectName,
      category: ev.category,
      latest: ev,
      items: [ev],
    }));
  }

  if (mode === 'repo') {
    const byRepo = new Map<string, FeedStack>();
    for (const ev of events) {
      const k = `repo:${ev.repo.toLowerCase()}`;
      const existing = byRepo.get(k);
      if (existing) existing.items.push(ev);
      else byRepo.set(k, { key: k, repo: ev.repo, projectId: ev.projectId, projectName: ev.projectName, category: ev.category, latest: ev, items: [ev] });
    }
    return Array.from(byRepo.values());
  }

  const stacks: FeedStack[] = [];
  const dayRepoMap = new Map<string, FeedStack>();
  for (const ev of events) {
    const k = `burst:${ev.date}:${ev.repo.toLowerCase()}`;
    const existing = dayRepoMap.get(k);
    if (existing) existing.items.push(ev);
    else {
      const st: FeedStack = { key: k, repo: ev.repo, projectId: ev.projectId, projectName: ev.projectName, category: ev.category, latest: ev, items: [ev] };
      dayRepoMap.set(k, st);
      stacks.push(st);
    }
  }
  return stacks;
}

function summarizeStackKinds(items: FeedEvent[]): string {
  let pushes = 0;
  let merged = 0;
  let prs = 0;
  let issues = 0;
  let releases = 0;
  for (const it of items) {
    if (it.kind === 'push') pushes++;
    else if (it.kind === 'pr_merged') merged++;
    else if (it.kind === 'pr_opened' || it.kind === 'pr_closed' || it.kind === 'review') prs++;
    else if (it.kind.startsWith('issue')) issues++;
    else if (it.kind === 'release') releases++;
  }
  const parts: string[] = [];
  if (merged) parts.push(`<span class="feed-pill feed-pill--purple">${merged} merged</span>`);
  if (pushes) parts.push(`<span class="feed-pill feed-pill--accent">${pushes} push${pushes === 1 ? '' : 'es'}</span>`);
  if (prs) parts.push(`<span class="feed-pill feed-pill--ok">${prs} PR${prs === 1 ? '' : 's'}</span>`);
  if (issues) parts.push(`<span class="feed-pill feed-pill--warn">${issues} issue${issues === 1 ? '' : 's'}</span>`);
  if (releases) parts.push(`<span class="feed-pill feed-pill--amber">${releases} release${releases === 1 ? '' : 's'}</span>`);
  return parts.join('');
}

function renderPrDetailRows(prs: TrackerPrItem[], showProject = false): string {
  if (!prs.length) return '<div class="trk-empty">No matching pull requests.</div>';
  return `<div class="trk-subtable">
    ${prs.map((pr) => `<div class="trk-subrow">
      <div class="trk-subrow__state">${reviewStatePill(pr)}</div>
      <div class="trk-subrow__main">
        <div class="trk-subrow__title">
          ${showProject && pr.projectId
            ? `<button type="button" class="link-btn trk-proj-inline" data-open-project-tab="${esc(pr.projectId)}">${esc(pr.projectName)}</button> `
            : showProject ? `<span class="trk-proj-inline mono">${esc(pr.repo)}</span> ` : ''}
          <code class="feed-ref">#${pr.number}</code>
          <a class="trk-link" href="${esc(pr.url)}" target="_blank" rel="noopener noreferrer">${esc(pr.title)}</a>
          ${pr.labels.slice(0, 3).map((l) => `<span class="trk-label">${esc(l)}</span>`).join('')}
        </div>
        <div class="trk-subrow__meta mono">
          <span>by @${esc(pr.authorRbacId || pr.author)}</span>
          <span>${pr.state === 'open' ? `${pr.ageDays}d open` : relativeTime(pr.mergedAt || pr.closedAt || pr.updatedAt)}</span>
          <span class="trk-sep">·</span>
          ${renderReviewerSummary(pr)}
        </div>
      </div>
      <div class="trk-subrow__act">
        <a class="link-btn" href="${esc(pr.url)}" target="_blank" rel="noopener noreferrer">${ICONS.external}</a>
      </div>
    </div>`).join('')}
  </div>`;
}

function renderIssueDetailRows(issues: TrackerIssueItem[], showProject = false): string {
  if (!issues.length) return '<div class="trk-empty">No matching issues.</div>';
  return `<div class="trk-subtable">
    ${issues.map((iss) => `<div class="trk-subrow">
      <div class="trk-subrow__state">
        <span class="feed-pill feed-pill--${iss.state === 'open' ? 'warn' : 'ok'}">${iss.state === 'open' ? 'Open' : 'Closed'}</span>
      </div>
      <div class="trk-subrow__main">
        <div class="trk-subrow__title">
          ${showProject && iss.projectId
            ? `<button type="button" class="link-btn trk-proj-inline" data-open-project-tab="${esc(iss.projectId)}">${esc(iss.projectName)}</button> `
            : showProject ? `<span class="trk-proj-inline mono">${esc(iss.repo)}</span> ` : ''}
          <code class="feed-ref">#${iss.number}</code>
          <a class="trk-link" href="${esc(iss.url)}" target="_blank" rel="noopener noreferrer">${esc(iss.title)}</a>
          ${iss.labels.slice(0, 3).map((l) => `<span class="trk-label">${esc(l)}</span>`).join('')}
        </div>
        <div class="trk-subrow__meta mono">
          <span>by @${esc(iss.authorRbacId || iss.author)}</span>
          <span>${iss.state === 'open' ? `${iss.ageDays}d open` : `closed ${relativeTime(iss.closedAt || iss.updatedAt)}`}</span>
          ${iss.assignees.length ? `<span class="trk-sep">·</span><span>assigned: ${iss.assignees.map((a) => `@${esc(a)}`).join(', ')}</span>` : ''}
        </div>
      </div>
      <div class="trk-subrow__act">
        <a class="link-btn" href="${esc(iss.url)}" target="_blank" rel="noopener noreferrer">${ICONS.external}</a>
      </div>
    </div>`).join('')}
  </div>`;
}

function renderTrackerFilterBar(ui: FeedUiState, summary: FeedTrackerPayload['summary']): string {
  const filters: Array<{ id: FeedTrackerFilter; label: string; count?: number }> = [
    { id: '', label: 'All' },
    { id: 'unreviewed', label: 'Not Reviewed', count: summary.prsUnreviewed },
    { id: 'reviewed', label: 'Reviewed', count: summary.prsReviewed },
    { id: 'open_unmerged', label: 'Open & Unmerged', count: summary.prsOpenUnmerged },
    { id: 'merged', label: 'Merged', count: summary.prsMerged },
    { id: 'issues_open', label: 'Open Issues', count: summary.issuesOpen },
  ];
  return `<div class="feed-kind-pills" role="group" aria-label="Filter tracker status">
    ${filters.map((f) => `<button type="button" class="feed-kind-pill ${ui.trackerFilter === f.id ? 'is-active' : ''}" data-feed-tracker-filter="${f.id}">${f.label}${typeof f.count === 'number' ? ` <span class="trk-pill-n num">${f.count}</span>` : ''}</button>`).join('')}
  </div>`;
}

function renderScopeBanner(tracker: FeedTrackerPayload): string {
  const roleLabel = tracker.publicOnly
    ? 'Public repos only (sign in for full RBAC team & private breakdown)'
    : tracker.viewerId
      ? `Signed in as @${tracker.viewerId} (${tracker.viewerRole}) · Private + Public repos`
      : 'Local workspace · All tracked repositories visible (Private + Public)';
  return `<div class="trk-scope-row">
    <span class="trk-scope-row__txt">${ICONS.shield} <strong>RBAC Scope:</strong> ${esc(roleLabel)}</span>
    <span class="mono trk-muted">Synced ${esc(relativeTime(tracker.lastSyncedAt))} · ${tracker.reposWithActivity}/${tracker.reposScanned} repos active · ${esc(tracker.source)}</span>
  </div>`;
}

function filterPrList(prs: TrackerPrItem[], filter: FeedTrackerFilter): TrackerPrItem[] {
  if (filter === 'unreviewed') return prs.filter((p) => p.state === 'open' && p.reviewState === 'unreviewed');
  if (filter === 'reviewed') return prs.filter((p) => p.reviewState !== 'unreviewed');
  if (filter === 'open_unmerged') return prs.filter((p) => p.state === 'open');
  if (filter === 'merged') return prs.filter((p) => p.state === 'merged');
  return prs;
}

function renderProjectTrackerView(
  tracker: FeedTrackerPayload,
  groups: SidebarGroup[],
  projById: Map<string, IdeProject>,
  ui: FeedUiState
): string {
  const q = ui.search.trim().toLowerCase();
  const groupById = new Map(groups.map((g) => [g.id, g]));

  const rows: TrackerProjectRollup[] = tracker.byProject
    .map((p) => {
      const liveProj = p.projectId ? projById.get(p.projectId) : null;
      return liveProj ? { ...p, projectName: liveProj.name, category: liveProj.category } : p;
    })
    .filter((p) => {
      if (ui.groupFilter && p.category !== ui.groupFilter) return false;
      if (ui.trackerFilter === 'unreviewed' && p.prsUnreviewed === 0) return false;
      if (ui.trackerFilter === 'reviewed' && p.prsReviewed === 0) return false;
      if (ui.trackerFilter === 'open_unmerged' && p.prsOpenUnmerged === 0) return false;
      if (ui.trackerFilter === 'merged' && p.prsMerged === 0) return false;
      if (ui.trackerFilter === 'issues_open' && p.issuesOpen === 0) return false;
      if (q) {
        const hay = `${p.projectName} ${p.repo} ${p.prs.map((x) => `${x.title} ${x.author}`).join(' ')} ${p.issues.map((x) => `${x.title} ${x.author}`).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

  return `
    ${renderScopeBanner(tracker)}
    <div class="feed-toolbar">
      ${renderTrackerFilterBar(ui, tracker.summary)}
      <div class="feed-toolbar__right">
        <input type="search" class="ide-input" style="min-width:200px;height:32px;" data-feed-search placeholder="Filter project, PR, author…" value="${esc(ui.search)}" />
        <select class="ide-select" data-feed-group aria-label="Filter by sidebar group">
          <option value="">All groups</option>
          ${groups.map((g) => `<option value="${esc(g.id)}" ${ui.groupFilter === g.id ? 'selected' : ''}>${esc(g.label)}</option>`).join('')}
        </select>
      </div>
    </div>

    <div class="feed-stream-meta">
      <span>Showing <strong>${rows.length}</strong> repositories · Click any row to inspect PRs, review states & open issues inline</span>
      <button type="button" class="link-btn" data-feed-trk-proj-toggle-all>${ui.expandedProjects.size > 0 ? 'Collapse all' : 'Expand top 5'}</button>
    </div>

    <div class="trk-table-wrap">
      <div class="trk-head trk-grid-proj">
        <span>Project / Repository</span>
        <span class="num">Open PRs</span>
        <span class="num">Not Rev.</span>
        <span class="num">Reviewed</span>
        <span class="num">Merged</span>
        <span class="num">Issues</span>
      </div>
      ${rows.length === 0
        ? '<div class="notice-bar notice-bar--info" style="margin:12px 0;">No repositories match the active tracker filters.</div>'
        : rows.map((p) => {
          const isOpen = ui.expandedProjects.has(p.repo);
          const grpLabel = groupById.get(p.category)?.label || '';
          const shownPrs = ui.trackerFilter === 'issues_open' ? [] : filterPrList(p.prs, ui.trackerFilter).slice(0, 20);
          const shownIssues = ui.trackerFilter && ui.trackerFilter !== 'issues_open'
            ? []
            : (ui.trackerFilter === 'issues_open' ? p.issues.filter((i) => i.state === 'open') : p.issues).slice(0, 15);
          return `<div class="trk-row-group ${isOpen ? 'is-expanded' : ''}">
            <div class="trk-row trk-grid-proj" role="button" tabindex="0" aria-expanded="${isOpen ? 'true' : 'false'}" data-feed-trk-proj="${esc(p.repo)}">
              <div class="trk-name-cell">
                <span class="trk-chev">${isOpen ? ICONS.chevronDown : ICONS.chevronRight}</span>
                <div class="trk-name-stack">
                  <div class="trk-name-top">
                    ${p.projectId
                      ? `<button type="button" class="feed-repo-btn" data-open-project-tab="${esc(p.projectId)}" data-stop-prop="1">${esc(p.projectName)}</button>`
                      : `<span class="feed-repo-btn">${esc(p.projectName)}</span>`}
                    ${grpLabel ? `<span class="stage-pill">${esc(grpLabel)}</span>` : ''}
                    ${p.visibility === 'private' ? '<span class="trk-vis-dot" title="Private repository">private</span>' : ''}
                    ${p.stalePrs7d > 0 ? `<span class="feed-pill feed-pill--warn" title="Open PRs older than 7 days">${p.stalePrs7d} stale</span>` : ''}
                  </div>
                  <span class="mono trk-sub">${esc(p.repo)}</span>
                </div>
              </div>
              <span class="num trk-metric ${p.prsOpen > 0 ? 'is-strong' : 'trk-muted'}">${p.prsOpen}${p.prsDraft > 0 ? `<small title="Draft PRs"> (${p.prsDraft}d)</small>` : ''}</span>
              <span class="num trk-metric ${p.prsUnreviewed > 0 ? 'is-amber' : 'trk-muted'}">${p.prsUnreviewed}</span>
              <span class="num trk-metric ${p.prsReviewed > 0 ? 'is-ok' : 'trk-muted'}">${p.prsReviewed}</span>
              <span class="num trk-metric ${p.prsMerged > 0 ? 'is-purple' : 'trk-muted'}">${p.prsMerged}</span>
              <span class="num trk-metric ${p.issuesOpen > 0 ? 'is-warn' : 'trk-muted'}">${p.issuesOpen}<small class="trk-muted">/${p.issuesTotal}</small></span>
            </div>
            ${isOpen ? `<div class="trk-expand">
              ${shownPrs.length > 0 ? `<div class="trk-expand__sec">
                <div class="trk-expand__lbl">${ICONS.gitPr} Pull Requests (${shownPrs.length})</div>
                ${renderPrDetailRows(shownPrs, false)}
              </div>` : ''}
              ${shownIssues.length > 0 ? `<div class="trk-expand__sec">
                <div class="trk-expand__lbl">${ICONS.info} Issues (${shownIssues.length})</div>
                ${renderIssueDetailRows(shownIssues, false)}
              </div>` : ''}
              ${shownPrs.length === 0 && shownIssues.length === 0 ? '<div class="trk-empty">No items match the current status filter inside this repository.</div>' : ''}
            </div>` : ''}
          </div>`;
        }).join('')}
    </div>`;
}

function renderMemberDetailPanel(m: TrackerPersonRollup, ui: FeedUiState): string {
  const q = ui.search.trim().toLowerCase();
  const matchPr = (pr: TrackerPrItem) => !q || `${pr.repo} ${pr.projectName} ${pr.title} ${pr.author}`.toLowerCase().includes(q);
  const matchIss = (iss: TrackerIssueItem) => !q || `${iss.repo} ${iss.projectName} ${iss.title} ${iss.author}`.toLowerCase().includes(q);

  const authored = filterPrList(m.prsAuthored, ui.trackerFilter).filter(matchPr);
  const toRev = m.prsToReview.filter(matchPr);
  const issAuth = (ui.trackerFilter === 'issues_open' ? m.issuesAuthored.filter((i) => i.state === 'open') : m.issuesAuthored).filter(matchIss);
  const issAsg = m.issuesAssigned.filter(matchIss);

  return `<div class="trk-member-detail">
    <div class="trk-member-head">
      <div>
        <h3 class="trk-member-title">${esc(m.displayName)} <span class="mono trk-muted">@${esc(m.githubHandle)}</span></h3>
        <span class="trk-sub">${m.isTeam ? `RBAC Account: ${esc(m.role)}` : 'External GitHub contributor'}${m.aliasOf ? ` · Shares GitHub handle @${esc(m.githubHandle)} with @${esc(m.aliasOf)}` : ` · ${m.prsReviewedByThem} human review${m.prsReviewedByThem === 1 ? '' : 's'} submitted · ${m.reviewRequestsPending} pending review request${m.reviewRequestsPending === 1 ? '' : 's'}`}</span>
      </div>
      ${m.aliasOf
        ? `<button type="button" class="ide-btn ide-btn--bordered" data-feed-member="${esc(m.aliasOf)}">View combined activity on @${esc(m.aliasOf)} →</button>`
        : `<div class="trk-member-kpis">
        <span><strong class="num">${m.prsOpen}</strong> open PRs</span>
        <span><strong class="num ${m.prsUnreviewed > 0 ? 'is-amber' : ''}">${m.prsUnreviewed}</strong> not reviewed</span>
        <span><strong class="num is-ok">${m.prsReviewed}</strong> reviewed</span>
        <span><strong class="num is-purple">${m.prsMerged}</strong> merged</span>
        <span><strong class="num ${m.issuesOpen > 0 ? 'is-warn' : ''}">${m.issuesOpen}</strong> open issues</span>
      </div>`}
    </div>

    ${m.aliasOf
      ? `<div class="trk-empty" style="margin-top:8px;">All PRs, reviews, and issues for <strong>@${esc(m.githubHandle)}</strong> are rolled up once under <strong>@${esc(m.aliasOf)}</strong> to avoid double-counting.</div>`
      : `${toRev.length > 0 ? `<div class="trk-expand__sec">
      <div class="trk-expand__lbl">${ICONS.shield} Requested To Review (${toRev.length})</div>
      ${renderPrDetailRows(toRev, true)}
    </div>` : ''}

    <div class="trk-expand__sec">
      <div class="trk-expand__lbl">${ICONS.gitPr} Pull Requests Opened by @${esc(m.displayName)} (${authored.length})</div>
      ${renderPrDetailRows(authored, true)}
    </div>

    <div class="trk-expand__sec">
      <div class="trk-expand__lbl">${ICONS.info} Issues Opened (${issAuth.length})</div>
      ${renderIssueDetailRows(issAuth, true)}
    </div>

    ${issAsg.length > 0 ? `<div class="trk-expand__sec">
      <div class="trk-expand__lbl">${ICONS.check} Open Issues Assigned (${issAsg.length})</div>
      ${renderIssueDetailRows(issAsg, true)}
    </div>` : ''}`}

    ${m.rbacId === 'inkesk' ? `<div id="inkesk-team-pat-slot" class="trk-expand__sec"></div>` : ''}
  </div>`;
}

function renderMemberTrackerView(tracker: FeedTrackerPayload, ui: FeedUiState): string {
  const team = tracker.byPerson.filter((p) => p.isTeam);
  const externals = tracker.byPerson.filter((p) => !p.isTeam);
  const visibleRoster = ui.showExternalMembers ? [...team, ...externals] : team;
  const selected = ui.selectedMemberKey
    ? tracker.byPerson.find((p) => p.key === ui.selectedMemberKey) || null
    : null;

  return `
    ${renderScopeBanner(tracker)}
    <div class="feed-toolbar">
      <div class="feed-kind-pills" role="tablist" aria-label="Select team member">
        <button type="button" class="feed-kind-pill ${!ui.selectedMemberKey ? 'is-active' : ''}" data-feed-member="">All Team (${team.length})</button>
        ${tracker.viewerId ? `<button type="button" class="feed-kind-pill ${ui.selectedMemberKey === tracker.viewerId ? 'is-active' : ''}" data-feed-member="${esc(tracker.viewerId)}">Mine (@${esc(tracker.viewerId)})</button>` : ''}
        ${team.map((m) => `<button type="button" class="feed-kind-pill ${ui.selectedMemberKey === m.key ? 'is-active' : ''}" data-feed-member="${esc(m.key)}">@${esc(m.rbacId || m.displayName)}${m.prsOpen > 0 ? ` <span class="trk-pill-n num">${m.prsOpen}</span>` : ''}</button>`).join('')}
      </div>
      <div class="feed-toolbar__right">
        <input type="search" class="ide-input" style="min-width:190px;height:32px;" data-feed-search placeholder="Filter PR/issue title…" value="${esc(ui.search)}" />
        <button type="button" class="ide-btn ide-btn--bordered" data-feed-toggle-ext>${ui.showExternalMembers ? 'Hide External' : `Show External (${externals.length})`}</button>
      </div>
    </div>

    ${selected ? renderMemberDetailPanel(selected, ui) : `
      <div class="trk-table-wrap">
        <div class="trk-head trk-grid-member">
          <span>Member / GitHub</span>
          <span class="num">Open PRs</span>
          <span class="num">Not Rev.</span>
          <span class="num">Reviewed</span>
          <span class="num">Merged</span>
          <span class="num">Rev. Given</span>
          <span class="num">Issues</span>
        </div>
        ${visibleRoster.map((m) => `<div class="trk-row-group">
          <div class="trk-row trk-grid-member" role="button" tabindex="0" data-feed-member="${esc(m.key)}">
            <div class="trk-name-cell">
              <div class="trk-avatar ${m.role === 'superadmin' ? 'is-admin' : m.isTeam ? 'is-team' : 'is-ext'}">${esc(m.displayName.slice(0, 1).toUpperCase())}</div>
              <div class="trk-name-stack">
                <div class="trk-name-top">
                  <strong>${esc(m.displayName)}</strong>
                  ${m.role === 'superadmin' ? '<span class="stage-pill">Superadmin</span>' : m.isTeam ? '<span class="stage-pill">Team</span>' : '<span class="trk-vis-dot">external</span>'}
                  ${m.reviewRequestsPending > 0 ? `<span class="feed-pill feed-pill--amber">${m.reviewRequestsPending} to review</span>` : ''}
                </div>
                <span class="mono trk-sub">@${esc(m.githubHandle)}${m.aliasOf ? ` · alias of @${esc(m.aliasOf)}` : ''}</span>
              </div>
            </div>
            ${m.aliasOf
              ? `<span class="num trk-metric trk-muted">—</span>
            <span class="num trk-metric trk-muted">—</span>
            <span class="num trk-metric trk-muted">—</span>
            <span class="num trk-metric trk-muted">—</span>
            <span class="num trk-metric trk-muted">—</span>
            <span class="num trk-metric trk-muted">—</span>`
              : `<span class="num trk-metric ${m.prsOpen > 0 ? 'is-strong' : 'trk-muted'}">${m.prsOpen}${m.prsDraft > 0 ? `<small> (${m.prsDraft}d)</small>` : ''}</span>
            <span class="num trk-metric ${m.prsUnreviewed > 0 ? 'is-amber' : 'trk-muted'}">${m.prsUnreviewed}</span>
            <span class="num trk-metric ${m.prsReviewed > 0 ? 'is-ok' : 'trk-muted'}">${m.prsReviewed}</span>
            <span class="num trk-metric ${m.prsMerged > 0 ? 'is-purple' : 'trk-muted'}">${m.prsMerged}</span>
            <span class="num trk-metric ${m.prsReviewedByThem > 0 ? 'is-accent' : 'trk-muted'}">${m.prsReviewedByThem}</span>
            <span class="num trk-metric ${m.issuesOpen > 0 ? 'is-warn' : 'trk-muted'}">${m.issuesOpen}<small class="trk-muted">/${m.issuesOpened}</small></span>`}
          </div>
        </div>`).join('')}
      </div>
    `}`;
}

function renderNeedsReviewView(tracker: FeedTrackerPayload, ui: FeedUiState): string {
  const q = ui.search.trim().toLowerCase();
  const queue = tracker.needsReviewQueue.filter((pr) => {
    if (ui.groupFilter && pr.category !== ui.groupFilter) return false;
    if (q && !`${pr.repo} ${pr.projectName} ${pr.title} ${pr.author}`.toLowerCase().includes(q)) return false;
    return true;
  });

  return `
    ${renderScopeBanner(tracker)}
    <div class="feed-toolbar">
      <span class="trk-muted" style="font-size:12.5px;">Open, non-draft PRs with <strong>zero human reviews</strong> across tracked repos, sorted oldest first. Bot reviews (e.g. Copilot) are noted separately.</span>
      <div class="feed-toolbar__right">
        <input type="search" class="ide-input" style="min-width:200px;height:32px;" data-feed-search placeholder="Filter repo, PR, author…" value="${esc(ui.search)}" />
      </div>
    </div>
    ${queue.length === 0
      ? '<div class="notice-bar notice-bar--info">All open non-draft PRs have received at least one human review!</div>'
      : renderPrDetailRows(queue, true)}`;
}

export function renderFeedView(
  feed: FeedPayload | null,
  projects: IdeProject[],
  groups: SidebarGroup[],
  ui: FeedUiState,
  refreshing = false
): string {
  if (!feed) {
    return `<div class="doc-container doc-container--wide">
      <div class="scope-crumb"><span>Global</span><span>/</span><span>Activity Feed</span></div>
      <header class="page-header"><div class="page-header__copy"><h1 class="page-title">Activity Feed</h1><p class="page-subtitle">Loading live GitHub repository activity, stacked updates, PR/issue tracker, and velocity graphs…</p></div></header>
      <div class="notice-bar notice-bar--info">Fetching repository feed from server…</div>
    </div>`;
  }

  const groupById = new Map(groups.map((g) => [g.id, g]));
  const projById = new Map(projects.map((p) => [p.id, p]));
  const q = ui.search.trim().toLowerCase();
  const tracker = feed.tracker || null;

  const enriched = feed.events.map((ev) => {
    const p = ev.projectId ? projById.get(ev.projectId) : null;
    return p ? { ...ev, projectName: p.name, category: p.category } : ev;
  });

  const filtered = enriched.filter((ev) => {
    if (ui.kindFilter === 'push' && ev.kind !== 'push') return false;
    if (ui.kindFilter === 'pr_merged' && ev.kind !== 'pr_merged') return false;
    if (ui.kindFilter === 'pr' && !ev.kind.startsWith('pr_') && ev.kind !== 'review') return false;
    if (ui.kindFilter === 'issue' && !ev.kind.startsWith('issue')) return false;
    if (ui.kindFilter === 'release' && ev.kind !== 'release') return false;
    if (ui.groupFilter && ev.category !== ui.groupFilter) return false;
    if (q && !`${ev.repo} ${ev.projectName} ${ev.title} ${ev.detail} ${ev.actor} ${ev.ref}`.toLowerCase().includes(q)) return false;
    return true;
  });

  const stacks = buildStacks(filtered, ui.stackMode);
  const hl = feed.latestHighlight && feed.latestHighlight.id !== ui.dismissedHighlightId ? feed.latestHighlight : null;
  const hlBadge = hl ? eventBadge(hl.kind) : null;

  const sum = tracker?.summary;

  return `
  <div class="doc-container doc-container--wide">
    <div class="home-hero">
      <div class="scope-crumb"><span>Global</span><span>/</span><span>Activity Feed</span></div>
      <header class="page-header page-header--hero">
        <div class="page-header__copy">
          <h1 class="page-title">Activity Feed</h1>
          <p class="page-subtitle">Live GitHub commits, PR review status, issues, and releases across tracked repositories — inspect as a stacked stream, project-wise, or member-wise under RBAC visibility rules.</p>
        </div>
        <div class="page-actions">
          <button type="button" class="ide-btn ide-btn--bordered" data-open-kind="home">${ICONS.home} Portfolio</button>
          <button type="button" class="ide-btn ide-btn--bordered" data-open-kind="resources">${ICONS.bookmark} Resources</button>
          <button type="button" class="ide-btn ide-btn--primary" data-feed-refresh ${refreshing ? 'disabled' : ''}>${ICONS.refresh} ${refreshing ? 'Syncing…' : 'Sync Live'}</button>
        </div>
      </header>

      ${hl && hlBadge ? `
        <div class="feed-notif" role="status">
          <span class="feed-notif__pulse" aria-hidden="true"></span>
          <span class="feed-pill feed-pill--${hlBadge.tone}">${hlBadge.icon} ${esc(hlBadge.label)}</span>
          <div class="feed-notif__body">
            ${hl.projectId
              ? `<button type="button" class="link-btn" data-open-project-tab="${esc(hl.projectId)}">${esc(hl.projectName)}</button>`
              : `<strong>${esc(hl.repo)}</strong>`}
            <span class="feed-notif__msg">${esc(hl.title)}</span>
            <span class="feed-notif__time mono">${esc(relativeTime(hl.timestamp))} · @${esc(hl.actor)}</span>
          </div>
          <div class="feed-notif__actions">
            ${hl.url ? `<a class="ide-btn ide-btn--bordered" href="${esc(hl.url)}" target="_blank" rel="noopener noreferrer">Inspect ${ICONS.external}</a>` : ''}
            <button type="button" class="ide-btn ide-btn--icon ide-btn--ghost" data-feed-dismiss-hl="${esc(hl.id)}" aria-label="Dismiss notification">${ICONS.close}</button>
          </div>
        </div>` : ''}

      <div class="stat-strip">
        <div class="stat-cell"><div class="stat-cell__label">Open PRs</div><div class="stat-cell__value num">${sum ? sum.prsOpen : feed.stats.prsOpened}</div></div>
        <div class="stat-cell"><div class="stat-cell__label">Not Reviewed</div><div class="stat-cell__value num ${sum && sum.prsUnreviewed > 0 ? 'is-amber' : ''}">${sum ? sum.prsUnreviewed : '—'}</div></div>
        <div class="stat-cell"><div class="stat-cell__label">Merged PRs</div><div class="stat-cell__value num">${sum ? sum.prsMerged : feed.stats.prsMerged}</div></div>
        <div class="stat-cell"><div class="stat-cell__label">Open Issues</div><div class="stat-cell__value num">${sum ? sum.issuesOpen : feed.stats.issues}</div></div>
        <div class="stat-cell"><div class="stat-cell__label">Pushes</div><div class="stat-cell__value num">${feed.stats.pushes}</div></div>
        <div class="stat-cell"><div class="stat-cell__label">Active (30d)</div><div class="stat-cell__value num">${feed.stats.activeRepos30d}<span class="stat-cell__of">/${feed.stats.trackedRepos}</span></div></div>
      </div>
    </div>

    <div class="feed-viz-grid">
      ${renderHeatmapSvg(feed.dailyHeatmap)}
      ${renderVelocityCard(feed)}
    </div>

    <nav class="feed-mode-tabs" role="tablist" aria-label="Feed view mode">
      <button type="button" role="tab" aria-selected="${ui.viewMode === 'stream'}" class="feed-mode-tab ${ui.viewMode === 'stream' ? 'is-active' : ''}" data-feed-view-mode="stream">${ICONS.gitCommit} Stream <span class="trk-tab-n num">${feed.events.length}</span></button>
      <button type="button" role="tab" aria-selected="${ui.viewMode === 'projects'}" class="feed-mode-tab ${ui.viewMode === 'projects' ? 'is-active' : ''}" data-feed-view-mode="projects">${ICONS.layers} By Project <span class="trk-tab-n num">${tracker ? tracker.byProject.length : 0}</span></button>
      <button type="button" role="tab" aria-selected="${ui.viewMode === 'members'}" class="feed-mode-tab ${ui.viewMode === 'members' ? 'is-active' : ''}" data-feed-view-mode="members">${ICONS.users} By Member <span class="trk-tab-n num">${tracker ? tracker.byPerson.filter((p) => p.isTeam).length : 0}</span></button>
      <button type="button" role="tab" aria-selected="${ui.viewMode === 'needs-review'}" class="feed-mode-tab ${ui.viewMode === 'needs-review' ? 'is-active' : ''}" data-feed-view-mode="needs-review">${ICONS.shield} Needs Review <span class="trk-tab-n num ${tracker && tracker.needsReviewQueue.length > 0 ? 'is-amber' : ''}">${tracker ? tracker.needsReviewQueue.length : 0}</span></button>
    </nav>

    ${ui.viewMode === 'projects'
      ? (tracker ? renderProjectTrackerView(tracker, groups, projById, ui) : '<div class="notice-bar notice-bar--info">No PR/Issue tracker cache yet. Click <strong>Sync Live</strong>.</div>')
      : ui.viewMode === 'members'
        ? (tracker ? renderMemberTrackerView(tracker, ui) : '<div class="notice-bar notice-bar--info">No PR/Issue tracker cache yet. Click <strong>Sync Live</strong>.</div>')
        : ui.viewMode === 'needs-review'
          ? (tracker ? renderNeedsReviewView(tracker, ui) : '<div class="notice-bar notice-bar--info">No PR/Issue tracker cache yet. Click <strong>Sync Live</strong>.</div>')
          : `
      <div class="feed-toolbar">
        <div class="feed-kind-pills" role="tablist" aria-label="Filter by event type">
          ${[
            { id: '', label: 'All' },
            { id: 'push', label: 'Pushes' },
            { id: 'pr_merged', label: 'Merged PRs' },
            { id: 'pr', label: 'All PRs' },
            { id: 'issue', label: 'Issues' },
            { id: 'release', label: 'Releases' },
          ].map((k) => `<button type="button" class="feed-kind-pill ${ui.kindFilter === k.id ? 'is-active' : ''}" data-feed-kind="${k.id}">${k.label}</button>`).join('')}
        </div>
        <div class="feed-toolbar__right">
          <input type="search" class="ide-input" style="min-width:200px;height:32px;" data-feed-search placeholder="Filter repo, commit, PR…" value="${esc(ui.search)}" />
          <select class="ide-select" data-feed-group aria-label="Filter by sidebar group">
            <option value="">All groups</option>
            ${groups.map((g) => `<option value="${esc(g.id)}" ${ui.groupFilter === g.id ? 'selected' : ''}>${esc(g.label)}</option>`).join('')}
          </select>
          <div class="segmented-tabs" role="group" aria-label="Stacking mode">
            <button type="button" class="${ui.stackMode === 'burst' ? 'is-active' : ''}" data-feed-stack-mode="burst" title="Stack multiple updates in the same repo on the same day">Stacked</button>
            <button type="button" class="${ui.stackMode === 'repo' ? 'is-active' : ''}" data-feed-stack-mode="repo" title="Group all events by repository">By Repo</button>
            <button type="button" class="${ui.stackMode === 'flat' ? 'is-active' : ''}" data-feed-stack-mode="flat" title="Show every event unstacked">Flat</button>
          </div>
        </div>
      </div>

      <div class="feed-stream-meta">
        <span>Showing <strong>${stacks.length}</strong> ${ui.stackMode === 'flat' ? 'events' : 'repo groups'} (${filtered.length} events)</span>
        <div style="display:flex;align-items:center;gap:12px;">
          <span class="mono" style="font-size:11.5px;color:var(--text-muted);">Synced ${esc(relativeTime(feed.lastSyncedAt))} · ${feed.liveCount} live</span>
          ${ui.stackMode !== 'flat' ? `<button type="button" class="link-btn" data-feed-toggle-all>${ui.expandedStacks.size > 0 ? 'Collapse all' : 'Expand all'}</button>` : ''}
        </div>
      </div>

      <div class="feed-stream">
        ${stacks.length === 0
          ? `<div class="notice-bar notice-bar--info">No events match your current filters. Clear search or click <strong>Sync Live</strong> to pull fresh GitHub activity.</div>`
          : stacks.slice(0, 80).map((st) => {
            const isStack = st.items.length > 1;
            const isOpen = isStack && ui.expandedStacks.has(st.key);
            const b = eventBadge(st.latest.kind);
            const grpLabel = groupById.get(st.category)?.label || '';

            if (!isStack) {
              const ev = st.latest;
              return `<article class="feed-item">
                <div class="feed-item__icon feed-pill--${b.tone}">${b.icon}</div>
                <div class="feed-item__body">
                  <div class="feed-item__top">
                    ${ev.projectId
                      ? `<button type="button" class="feed-repo-btn" data-open-project-tab="${esc(ev.projectId)}">${esc(ev.projectName)}</button>`
                      : `<span class="feed-repo-btn">${esc(ev.repo)}</span>`}
                    ${grpLabel ? `<span class="stage-pill">${esc(grpLabel)}</span>` : ''}
                    <span class="feed-pill feed-pill--${b.tone}">${esc(b.label)}</span>
                    ${ev.ref ? `<code class="feed-ref">${esc(ev.ref)}</code>` : ''}
                    <span class="feed-item__time mono">${esc(relativeTime(ev.timestamp))}</span>
                  </div>
                  <div class="feed-item__title">${esc(ev.title)}</div>
                  ${ev.detail ? `<div class="feed-item__detail">${esc(ev.detail)}</div>` : ''}
                  <div class="feed-item__foot">
                    <span class="mono">@${esc(ev.actor)} · ${esc(ev.repo)}</span>
                    <div class="feed-item__links">
                      ${ev.projectId ? `<button type="button" class="link-btn" data-open-project-tab="${esc(ev.projectId)}" data-target-section="changelog">Changelog</button>` : ''}
                      ${ev.url ? `<a class="link-btn" href="${esc(ev.url)}" target="_blank" rel="noopener noreferrer">GitHub ${ICONS.external}</a>` : ''}
                    </div>
                  </div>
                </div>
              </article>`;
            }

            return `<article class="feed-stack ${isOpen ? 'is-expanded' : ''}">
              <div class="feed-stack__head" role="button" tabindex="0" aria-expanded="${isOpen ? 'true' : 'false'}" data-feed-stack-toggle="${esc(st.key)}">
                <div class="feed-stack__chev">${isOpen ? ICONS.chevronDown : ICONS.chevronRight}</div>
                <div class="feed-item__body">
                  <div class="feed-item__top">
                    ${st.projectId
                      ? `<button type="button" class="feed-repo-btn" data-open-project-tab="${esc(st.projectId)}" data-stop-prop="1">${esc(st.projectName)}</button>`
                      : `<span class="feed-repo-btn">${esc(st.repo)}</span>`}
                    ${grpLabel ? `<span class="stage-pill">${esc(grpLabel)}</span>` : ''}
                    <span class="feed-stack__badge">${ICONS.layers} ${st.items.length} events stacked</span>
                    ${summarizeStackKinds(st.items)}
                    <span class="feed-item__time mono">${esc(relativeTime(st.latest.timestamp))}</span>
                  </div>
                  <div class="feed-item__title">${esc(st.latest.title)}</div>
                  <div class="feed-item__foot">
                    <span class="mono">${esc(st.repo)} · Latest by @${esc(st.latest.actor)} · Click to ${isOpen ? 'collapse' : `expand all ${st.items.length}`}</span>
                  </div>
                </div>
              </div>
              ${isOpen ? `<div class="feed-stack__list">
                ${st.items.map((ev) => {
                  const eb = eventBadge(ev.kind);
                  return `<div class="feed-subrow">
                    <span class="feed-pill feed-pill--${eb.tone}">${eb.icon} ${esc(eb.label)}</span>
                    <div class="feed-subrow__main">
                      <div class="feed-subrow__title">
                        ${ev.ref ? `<code class="feed-ref">${esc(ev.ref)}</code> ` : ''}${esc(ev.title)}
                      </div>
                      ${ev.detail ? `<div class="feed-subrow__detail">${esc(ev.detail)}</div>` : ''}
                    </div>
                    <div class="feed-subrow__meta mono">
                      <span>@${esc(ev.actor)}</span>
                      <span>${esc(relativeTime(ev.timestamp))}</span>
                      ${ev.url ? `<a class="link-btn" href="${esc(ev.url)}" target="_blank" rel="noopener noreferrer">${ICONS.external}</a>` : ''}
                    </div>
                  </div>`;
                }).join('')}
              </div>` : ''}
            </article>`;
          }).join('')}
      </div>`}
  </div>`;
}

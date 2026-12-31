import { ICONS } from './ide-icons';
import { renderProjectPinnedTasksCard, renderProjectTasksSection, type TasksUiState } from './tasks-renderer';
import { renderSafeMarkdown } from './workspace-markdown';
import {
  PROJECT_SECTIONS,
  type IdeBundle,
  type IdeConnector,
  type IdeProject,
  type IdeProjectPapersState,
  type IdeResource,
  type IdeTab,
  type IdeUploadedPaper,
  type ProjectSection,
  type ResourceItem,
  type SidebarGroup,
  type TasksState,
  type WikiPageMeta,
} from './ide-types';

export function esc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function cap(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
}

function evBadge(label: string): string {
  const cls = label.toLowerCase().replace(/[^a-z]+/g, '-');
  return `<span class="ev-label ev-label--${esc(cls)}">${esc(label)}</span>`;
}

function healthDot(health: string): string {
  return `<span class="status-dot status-dot--${esc(health)}" aria-hidden="true"></span>`;
}

function mermaidBlock(code: string): string {
  return `<div class="mermaid-box"><pre class="mermaid">${esc(code)}</pre></div>`;
}

function barChart(rows: Array<{ label: string; value: number; max: number; tone?: 'ok' | 'warn' | 'accent'; suffix?: string }>): string {
  return `<div class="chart-card">${rows.map((r) => {
    const pct = r.max > 0 ? Math.max(2, Math.round((r.value / r.max) * 100)) : 0;
    const fill = r.tone === 'ok' ? 'chart-bar-fill--ok' : r.tone === 'warn' ? 'chart-bar-fill--warn' : '';
    return `<div class="chart-row"><span class="mono" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(r.label)}</span><div class="chart-bar-track"><div class="chart-bar-fill ${fill}" style="width:${pct}%"></div></div><span class="mono" style="text-align:right;color:var(--text-muted);">${r.value}${esc(r.suffix || '')}</span></div>`;
  }).join('')}</div>`;
}

function stageDistributionSvg(projects: IdeProject[]): string {
  const counts = new Map<string, number>();
  for (const p of projects) counts.set(p.stage, (counts.get(p.stage) || 0) + 1);
  const rows = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return barChart(rows.map(([label, value]) => ({
    label,
    value,
    max,
    tone: label.includes('Empty') || label.includes('Scaffold') ? 'warn' : 'ok',
  })));
}

function groupDisplayHtml(g: SidebarGroup): string {
  return g.brand ? `<span class="brand-kicker">${esc(g.brand)}</span> ${esc(g.label)}` : esc(g.label);
}

export function groupDisplayText(g: SidebarGroup): string {
  return g.brand ? `${g.brand} · ${g.label}` : g.label;
}

export function renderHomeView(
  bundle: IdeBundle,
  orderedProjects: IdeProject[],
  groups: SidebarGroup[],
  pinnedProjectIds: string[] = []
): string {
  const pinnedGroups = groups.filter((g) => g.pinned);
  const pinnedCount = pinnedGroups.reduce((acc, g) => acc + orderedProjects.filter((p) => p.category === g.id).length, 0);
  const pinnedProjects = pinnedProjectIds
    .map((id) => orderedProjects.find((p) => p.id === id))
    .filter(Boolean) as IdeProject[];
  const topChats = [...orderedProjects].sort((a, b) => b.chatCount - a.chatCount).slice(0, 8);
  const topDocs = [...orderedProjects].sort((a, b) => b.totalDocsDiscovered - a.totalDocsDiscovered).slice(0, 8);
  const attention = orderedProjects.filter((p) => p.stale || p.isEmpty || p.isScaffold);
  const s = bundle.conversationStats;

  const renderGroupTable = (g: SidebarGroup, limit = 0) => {
    const list = orderedProjects.filter((p) => p.category === g.id);
    const shown = limit > 0 ? list.slice(0, limit) : list;
    return `
      <div class="section-heading">
        <h2>${groupDisplayHtml(g)} <span class="count-pill">${list.length}</span></h2>
        <button type="button" class="link-btn" data-open-category="${esc(g.id)}">Open group tab →</button>
      </div>
      <div class="data-table-wrap">
        <table class="data-table">
          <thead><tr><th>Project</th><th>Stage</th><th>Docs</th><th>Chats</th><th>Artifacts</th><th>Score</th><th>Last Push</th><th>Paper</th></tr></thead>
          <tbody>
            ${shown.length ? shown.map((p) => `<tr>
              <td><button type="button" class="link-btn" data-open-project-tab="${esc(p.id)}">${healthDot(p.health)} ${esc(p.name)}</button></td>
              <td><span class="stage-pill">${esc(p.stage)}</span></td>
              <td class="mono num">${p.totalDocsDiscovered}</td>
              <td class="mono num">${p.chatCount}</td>
              <td class="mono num">${p.artifactCount}</td>
              <td class="mono num">${p.completenessScore}%</td>
              <td class="mono num">${esc(p.pushedDate)}</td>
              <td><button type="button" class="link-btn" data-open-project-tab="${esc(p.id)}" data-target-section="paper">Paper</button></td>
            </tr>`).join('') : `<tr><td colspan="8" style="text-align:center;color:var(--text-muted);padding:16px;">No projects in ${esc(g.label)} yet — drag any project into this header in the sidebar.</td></tr>`}
          </tbody>
        </table>
      </div>`;
  };

  const primaryGroups = pinnedGroups.length > 0 ? pinnedGroups : groups.slice(0, 2);
  const primaryIds = new Set(primaryGroups.map((g) => g.id));
  const secondaryGroups = groups.filter((g) => !primaryIds.has(g.id));
  const secondaryProjects = orderedProjects.filter((p) => !primaryIds.has(p.category));

  return `
  <div class="doc-container doc-container--wide">
    <div class="home-hero">
      <div class="scope-crumb"><span>Global</span><span>/</span><span>Command Center</span></div>
      <header class="page-header page-header--hero">
        <div class="page-header__copy">
          <h1 class="page-title">OSKA Wiki</h1>
          <p class="page-subtitle">Self-hosted documentation hub, technical research papers, full-archive conversation intelligence (${s.uniqueConversationIds || 0} sessions · ${s.totalMBRead || '0'} MB read), and knowledge graph across ${groups.length} customizable project groups.</p>
        </div>
        <div class="page-actions">
          <button type="button" class="ide-btn ide-btn--bordered" data-open-manage-groups>${ICONS.sliders} Groups</button>
          <button type="button" class="ide-btn ide-btn--bordered" data-open-kind="connectors">${ICONS.plug} Connectors</button>
          <button type="button" class="ide-btn ide-btn--primary" data-open-kind="handoff-rollup">${ICONS.activity} Handoff Rollup</button>
        </div>
      </header>

      <div class="stat-strip">
        <div class="stat-cell"><div class="stat-cell__label">Projects</div><div class="stat-cell__value num">${orderedProjects.length}</div></div>
        <div class="stat-cell"><div class="stat-cell__label">Core &amp; Anex</div><div class="stat-cell__value num">${pinnedCount}</div></div>
        <div class="stat-cell"><div class="stat-cell__label">Docs Indexed</div><div class="stat-cell__value num">${bundle.totalDocsDiscovered.toLocaleString()}</div></div>
        <div class="stat-cell"><div class="stat-cell__label">Chats Scanned</div><div class="stat-cell__value num">${(s.transcriptFullScanned || 0) + (s.transcriptCompactScanned || 0) + (s.ftsFallbackScanned || 0)}</div></div>
        <div class="stat-cell"><div class="stat-cell__label">MD Artifacts</div><div class="stat-cell__value num">${(s.mdArtifactsScanned || 0).toLocaleString()}</div></div>
        <div class="stat-cell"><div class="stat-cell__label">Pinned Items</div><div class="stat-cell__value num">${pinnedProjects.length}</div></div>
      </div>
    </div>

    ${pinnedProjects.length > 0 ? `
      <div class="section-heading">
        <h2>${ICONS.pin} Pinned Projects <span class="count-pill">${pinnedProjects.length}</span></h2>
        <button type="button" class="link-btn" data-open-manage-groups>Manage pinned →</button>
      </div>
      <div class="pinned-grid">
        ${pinnedProjects.map((p) => `<div class="pinned-card">
          <div class="pinned-card__top">
            <button type="button" class="pinned-card__title" data-open-project-tab="${esc(p.id)}">${healthDot(p.health)} ${esc(p.name)}</button>
            <span class="stage-pill">${esc(p.categoryLabel)}</span>
          </div>
          <p class="pinned-card__summary">${esc(p.summary)}</p>
          <div class="pinned-card__foot">
            <span class="mono" style="font-size:11.5px;color:var(--text-muted);">${esc(p.primaryLanguage)} · ${p.totalDocsDiscovered} docs · ${p.completenessScore}%</span>
            <div style="display:flex;gap:8px;">
              <button type="button" class="link-btn" data-open-project-tab="${esc(p.id)}" data-target-section="paper">Paper</button>
              <button type="button" class="link-btn" data-open-project-tab="${esc(p.id)}">Open →</button>
            </div>
          </div>
        </div>`).join('')}
      </div>` : ''}

    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:18px;">
      <div>
        <div class="section-heading"><h2>Top Discussion Volume (Chats)</h2><button type="button" class="link-btn" data-open-kind="research-report">Full report →</button></div>
        ${barChart(topChats.map((p) => ({ label: p.name, value: p.chatCount, max: Math.max(1, topChats[0]?.chatCount || 1), tone: 'accent' })))}
      </div>
      <div>
        <div class="section-heading"><h2>Documentation Depth (*.md Discovered)</h2><button type="button" class="link-btn" data-open-kind="reference">Index →</button></div>
        ${barChart(topDocs.map((p) => ({ label: p.name, value: p.totalDocsDiscovered, max: Math.max(1, topDocs[0]?.totalDocsDiscovered || 1), tone: 'ok' })))}
      </div>
    </div>

    ${primaryGroups.map((g) => renderGroupTable(g)).join('')}

    <div class="section-heading"><h2>Portfolio Stage Distribution</h2></div>
    ${stageDistributionSvg(orderedProjects)}

    ${secondaryGroups.length > 0 ? `
      <div class="section-heading">
        <h2>Other Groups</h2>
        <button type="button" class="link-btn" data-open-kind="handoff-rollup">Full handoff →</button>
      </div>
      <div class="group-chip-bar">
        ${secondaryGroups.map((g) => `<button type="button" class="ide-btn ide-btn--bordered" data-open-category="${esc(g.id)}">${groupDisplayHtml(g)} <span class="count-pill">${orderedProjects.filter((p) => p.category === g.id).length}</span></button>`).join('')}
      </div>
      <div class="data-table-wrap">
        <table class="data-table">
          <thead><tr><th>Project</th><th>Group</th><th>Stage</th><th>Docs</th><th>Chats</th><th>Score</th><th>Last Push</th></tr></thead>
          <tbody>
            ${[...secondaryProjects].sort((a, b) => b.chatCount - a.chatCount || b.totalDocsDiscovered - a.totalDocsDiscovered).slice(0, 14).map((p) => `<tr>
              <td><button type="button" class="link-btn" data-open-project-tab="${esc(p.id)}">${healthDot(p.health)} ${esc(p.name)}</button></td>
              <td>${esc(p.categoryLabel.replace(' Projects', ''))}</td>
              <td><span class="stage-pill">${esc(p.stage)}</span></td>
              <td class="mono num">${p.totalDocsDiscovered}</td>
              <td class="mono num">${p.chatCount}</td>
              <td class="mono num">${p.completenessScore}%</td>
              <td class="mono num">${esc(p.pushedDate)}</td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>` : ''}

    <div class="section-heading"><h2>Needs Attention <span class="count-pill">${attention.length}</span></h2><button type="button" class="link-btn" data-open-kind="candidates">Unlisted Extras &amp; Candidates →</button></div>
    <div class="data-table-wrap">
      <table class="data-table">
        <thead><tr><th>Project</th><th>Group</th><th>Stage</th><th>Flag</th><th>Last Push</th></tr></thead>
        <tbody>
          ${attention.map((p) => `<tr>
            <td><button type="button" class="link-btn" data-open-project-tab="${esc(p.id)}">${esc(p.name)}</button></td>
            <td>${esc(p.categoryLabel.replace(' Projects', ''))}</td>
            <td><span class="stage-pill">${esc(p.stage)}</span></td>
            <td>${p.isEmpty ? evBadge('Needs verification') + ' Empty repo' : p.stale ? evBadge('Stale') + ` ${p.pushedAgeDays}d` : evBadge('Needs verification') + ' Scaffold'}</td>
            <td class="mono num">${esc(p.pushedDate)}</td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>
  </div>`;
}

export function renderCategoryView(projects: IdeProject[], group: SidebarGroup, filterText = '', filterStatus = ''): string {
  const all = projects.filter((p) => p.category === group.id);
  const q = filterText.trim().toLowerCase();
  const filtered = all.filter((p) => {
    const mq = !q || `${p.name} ${p.summary} ${p.primaryLanguage} ${p.topics.join(' ')} ${p.sourceOrg}`.toLowerCase().includes(q);
    const ms = !filterStatus || p.status === filterStatus || p.health === filterStatus;
    return mq && ms;
  });
  return `<div class="doc-container doc-container--wide">
    <div class="scope-crumb"><button type="button" data-open-kind="home">Global</button>${group.brand ? `<span>/</span><span>${esc(group.brand)}</span>` : ''}<span>/</span><span>${esc(group.label)}</span></div>
    <header class="page-header">
      <div class="page-header__copy">
        <h1 class="page-title">${groupDisplayHtml(group)}</h1>
        <p class="page-subtitle">${esc(group.description || `Projects organized under ${group.label}. Drag projects in the sidebar or click Edit Group to customize.`)}</p>
      </div>
      <div class="page-actions">
        <button type="button" class="ide-btn ide-btn--bordered" data-edit-group="${esc(group.id)}">${ICONS.edit} Edit Group</button>
        <button type="button" class="ide-btn ide-btn--bordered" data-open-manage-groups>${ICONS.sliders} Manage Groups</button>
      </div>
    </header>
    <div class="filter-bar">
      <input type="search" class="ide-input" data-cat-filter="text" placeholder="Filter ${esc(group.label)}…" value="${esc(filterText)}" />
      <select class="ide-select" data-cat-filter="status"><option value="">All statuses &amp; health</option><option value="active" ${filterStatus === 'active' ? 'selected' : ''}>Active</option><option value="research" ${filterStatus === 'research' ? 'selected' : ''}>Research</option><option value="planned" ${filterStatus === 'planned' ? 'selected' : ''}>Planned</option><option value="healthy" ${filterStatus === 'healthy' ? 'selected' : ''}>Healthy</option><option value="at-risk" ${filterStatus === 'at-risk' ? 'selected' : ''}>At Risk</option></select>
      <span class="filter-bar__count">${filtered.length} of ${all.length}</span>
    </div>
    <div class="data-table-wrap"><table class="data-table"><thead><tr><th>Project</th><th>Stage</th><th>Health</th><th>Org</th><th>Language</th><th>Docs</th><th>Chats</th><th>Score</th><th>Paper</th></tr></thead><tbody>
    ${filtered.length ? filtered.map((p) => `<tr><td><button type="button" class="link-btn" data-open-project-tab="${esc(p.id)}">${esc(p.name)}</button></td><td>${esc(p.stage)}</td><td><span style="display:inline-flex;align-items:center;gap:5px;">${healthDot(p.health)} ${esc(cap(p.health))}</span></td><td class="mono">${esc(p.sourceOrg)}</td><td class="mono">${esc(p.primaryLanguage !== 'Unknown' ? p.primaryLanguage : '—')}</td><td class="mono">${p.totalDocsDiscovered}</td><td class="mono">${p.chatCount}</td><td class="mono">${p.completenessScore}%</td><td><button type="button" class="link-btn" data-open-project-tab="${esc(p.id)}" data-target-section="paper">Paper</button></td></tr>`).join('') : `<tr><td colspan="9" style="text-align:center;color:var(--text-muted);padding:20px;">No projects in ${esc(group.label)} yet. Drag any project onto this group header in the sidebar, or right-click a project to move it here.</td></tr>`}
    </tbody></table></div></div>`;
}

function renderCuratedVibhuSection(p: IdeProject): string {
  const merged = (p.mergedSources && p.mergedSources.length)
    ? `<div class="notice-bar notice-bar--ok"><strong>Unified companion sources:</strong> Merged ${p.mergedSources.map((m) => `<code>${esc(m)}</code>`).join(', ')} directly into this project page.</div>`
    : '';
  if (!p.curated) {
    const featHtml = (p.features && p.features.length)
      ? `<div class="prose-block"><h2>Key Features &amp; Scope (from README)</h2><ul>${p.features.map((f) => `<li>${esc(f)}</li>`).join('')}</ul></div>`
      : '';
    return `${merged}${featHtml}`;
  }
  const tableHtml = p.curated.trainedModels?.length
    ? `<div class="prose-block"><h2>Trained Model Wave Status (Exact Results)</h2></div>
      <div class="data-table-wrap"><table class="data-table"><thead><tr><th>Model / Run</th><th>Size</th><th>Dataset</th><th>Measured Result</th><th>Status</th></tr></thead><tbody>
      ${p.curated.trainedModels.map((m) => `<tr><td class="mono"><strong>${esc(m.run)}</strong></td><td>${esc(m.size)}</td><td>${esc(m.data)}</td><td>${esc(m.result)}</td><td>${esc(m.status)}</td></tr>`).join('')}
      </tbody></table></div>`
    : '';
  const realismHtml = p.curated.modelRealism
    ? `<div class="prose-block"><h2>Current State &amp; Reality Check</h2><p>${esc(p.curated.modelRealism)}</p></div>`
    : '';
  return `
    ${merged}
    <div class="prose-block">
      <h2>Core Subsystems &amp; Key Highlights</h2>
      <ul>${p.curated.highlights.map((h) => `<li>${renderSafeMarkdown(h).replace(/^<p>|<\/p>$/g, '')}</li>`).join('')}</ul>
    </div>
    ${tableHtml}
    ${realismHtml}`;
}

export function resolveActivePaper(
  papersState: IdeProjectPapersState | null | undefined,
  selectedPaperId?: string
): { activePaper: IdeUploadedPaper | null; bestPdfPaper: IdeUploadedPaper | null; allPapers: IdeUploadedPaper[] } {
  const allPapers = papersState?.papers || [];
  const activePaper = selectedPaperId === '__auto__'
    ? null
    : (selectedPaperId ? allPapers.find((x) => x.id === selectedPaperId) : null)
      || (papersState?.activePaperId ? allPapers.find((x) => x.id === papersState.activePaperId) : null)
      || allPapers[0]
      || null;
  const bestPdfPaper = (activePaper?.kind === 'pdf' ? activePaper : allPapers.find((x) => x.kind === 'pdf')) || null;
  return { activePaper, bestPdfPaper, allPapers };
}

function renderResearchPaper(
  p: IdeProject,
  papersState: IdeProjectPapersState | null | undefined,
  paperViewMode: 'formatted' | 'pdf',
  selectedPaperId?: string
): string {
  const { activePaper, bestPdfPaper, allPapers } = resolveActivePaper(papersState, selectedPaperId);
  const docs = p.docs || [];
  const crossChecks = p.crossChecks || [];
  const whatsLeft = p.whatsLeft || [];
  const intel = p.intel;
  const sessions = intel?.sessions || [];
  const artifacts = intel?.artifacts || [];
  const decisions = intel?.decisions || [];
  const milestones = intel?.milestones || [];
  const bugs = intel?.bugs || [];

  const controlsBar = `
    <div class="paper-controls">
      <div class="paper-controls__group">
        <div class="segmented-tabs" role="tablist" aria-label="Research paper display mode">
          <button type="button" role="tab" class="${paperViewMode === 'formatted' ? 'is-active' : ''}" aria-selected="${paperViewMode === 'formatted' ? 'true' : 'false'}" data-paper-mode="formatted">${ICONS.paper} Formatted Paper</button>
          <button type="button" role="tab" class="${paperViewMode === 'pdf' ? 'is-active' : ''}" aria-selected="${paperViewMode === 'pdf' ? 'true' : 'false'}" data-paper-mode="pdf">${ICONS.filePdf} View as PDF${bestPdfPaper ? '' : ' (Upload)'}</button>
        </div>
        ${allPapers.length > 0 ? `
          <select class="ide-select" data-paper-select aria-label="Select research paper source" style="max-width:260px;">
            ${allPapers.map((up) => `<option value="${esc(up.id)}" ${activePaper?.id === up.id ? 'selected' : ''}>[${up.kind.toUpperCase()}] ${esc(up.title.slice(0, 42))}</option>`).join('')}
            <option value="__auto__" ${!activePaper ? 'selected' : ''}>Auto-Synthesized Wiki Paper</option>
          </select>
          ${activePaper ? `<button type="button" class="ide-btn ide-btn--bordered ide-btn--danger" data-paper-delete="${esc(activePaper.id)}" title="Delete uploaded paper">${ICONS.trash}</button>` : ''}
        ` : ''}
      </div>
      <div class="paper-controls__group">
        <button type="button" class="ide-btn ide-btn--bordered" data-open-upload-paper="${esc(p.id)}">${ICONS.upload} Upload Paper</button>
        <button type="button" class="ide-btn ide-btn--bordered" data-action-export-paper-md="${esc(p.id)}">${ICONS.download} Export .md</button>
        <button type="button" class="ide-btn ide-btn--primary" data-action-print-paper="${esc(p.id)}">${ICONS.print} Print / Save PDF</button>
      </div>
    </div>`;

  // 1. Inline PDF viewer mode
  if (paperViewMode === 'pdf') {
    if (!bestPdfPaper) {
      return `
        ${controlsBar}
        <div class="paper-sheet">
          <div class="notice-bar notice-bar--info" style="padding:18px 20px;">
            <p style="margin:0 0 12px;"><strong>No PDF research paper uploaded for ${esc(p.name)} yet.</strong> Upload a <code>.pdf</code> file to open it inline right here (saved in <code>papers/${esc(p.id)}/</code>), or generate a publication-formatted PDF from the formatted paper.</p>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="ide-btn ide-btn--primary" data-open-upload-paper="${esc(p.id)}">${ICONS.upload} Upload PDF Paper</button>
              <button type="button" class="ide-btn ide-btn--bordered" data-action-print-paper="${esc(p.id)}">${ICONS.print} Print / Save Formatted Paper as PDF</button>
            </div>
          </div>
        </div>`;
    }
    const sizeLabel = bestPdfPaper.sizeBytes >= 1048576
      ? `${(bestPdfPaper.sizeBytes / 1048576).toFixed(2)} MB`
      : `${Math.max(1, Math.round(bestPdfPaper.sizeBytes / 1024))} KB`;
    return `
      ${controlsBar}
      <div class="pdf-viewer-wrap">
        <div class="pdf-viewer-bar">
          <div>
            <strong>${esc(bestPdfPaper.title)}</strong>
            <span class="mono" style="margin-left:8px;color:var(--text-muted);">${esc(bestPdfPaper.originalFilename)} · ${sizeLabel}${bestPdfPaper.pageCount ? ` · ${bestPdfPaper.pageCount} pages` : ''}</span>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="ide-btn ide-btn--bordered" data-paper-mode="formatted">${ICONS.paper} Formatted View</button>
            <a class="ide-btn ide-btn--bordered" href="${esc(bestPdfPaper.fileUrl)}" target="_blank" rel="noopener noreferrer">Open in New Tab ${ICONS.external}</a>
            <a class="ide-btn ide-btn--primary" href="${esc(bestPdfPaper.fileUrl)}?download=1">${ICONS.download} Download PDF</a>
          </div>
        </div>
        <iframe class="pdf-viewer-frame" src="${esc(bestPdfPaper.fileUrl)}#view=FitH" title="${esc(bestPdfPaper.title)} (PDF)"></iframe>
      </div>`;
  }

  // 2. Uploaded Research Paper (formatted cleanly into the open-canvas academic paper layout!)
  if (activePaper) {
    const sizeLabel = activePaper.sizeBytes >= 1048576
      ? `${(activePaper.sizeBytes / 1048576).toFixed(2)} MB`
      : `${Math.max(1, Math.round(activePaper.sizeBytes / 1024))} KB`;
    return `
      ${controlsBar}
      <article class="paper-sheet">
        <div class="paper-header">
          <div class="paper-kicker">Uploaded Research Paper · ${esc(activePaper.kind.toUpperCase())}${activePaper.pageCount ? ` · ${activePaper.pageCount} Pages` : ''}</div>
          <h1 class="paper-title">${esc(activePaper.title)}</h1>
          ${activePaper.authors ? `<p class="paper-authors">${esc(activePaper.authors)}</p>` : ''}
          <div class="paper-meta">${esc(p.categoryLabel)} · ${esc(p.repoFullName)} · ${esc(activePaper.originalFilename)} (${sizeLabel}) · Uploaded ${esc(activePaper.uploadedAt.slice(0, 10))}</div>
          ${activePaper.kind === 'pdf' ? `<div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap;"><button type="button" class="ide-btn ide-btn--bordered" data-paper-mode="pdf">${ICONS.filePdf} View Original Uploaded PDF</button><a class="ide-btn ide-btn--bordered" href="${esc(activePaper.fileUrl)}?download=1">${ICONS.download} Download PDF</a></div>` : ''}
        </div>

        ${activePaper.abstract ? `<div class="paper-abstract"><strong>Abstract.</strong> ${esc(activePaper.abstract)}${activePaper.keywords.length ? `<div class="paper-keywords"><strong>Keywords:</strong> ${esc(activePaper.keywords.join(' · '))}</div>` : ''}</div>` : (activePaper.keywords.length ? `<div class="paper-keywords" style="margin-bottom:20px;"><strong>Keywords:</strong> ${esc(activePaper.keywords.join(' · '))}</div>` : '')}

        ${activePaper.formattedMarkdown
          ? `<div class="paper-body-md">${renderSafeMarkdown(activePaper.formattedMarkdown)}</div>`
          : `<div class="notice-bar notice-bar--info">No extractable text layer was detected in <code>${esc(activePaper.originalFilename)}</code> (likely a scanned or vector-only PDF). Click <strong>View Original Uploaded PDF</strong> above to open it directly, or re-upload with optional formatted Markdown notes.</div>`}
      </article>`;
  }

  // 3. Default Auto-Synthesized Wiki Research Paper (numbered academic sections!)
  let sec = 1;
  const keywords = p.topics.slice(0, 8);
  return `
  ${controlsBar}
  <article class="paper-sheet">
    <div class="paper-header">
      <div class="paper-kicker">OSKA Wiki · Technical Research Paper</div>
      <h1 class="paper-title">${esc(p.name)}: Architecture, Capabilities &amp; Roadmap</h1>
      <p class="paper-authors">${esc(p.sourceOrg)} Engineering · ${esc(p.categoryLabel)}</p>
      <div class="paper-meta">${esc(p.repoFullName)} · ${esc(p.stage)} · Verified ${esc(p.lastVerified)}</div>
    </div>

    <div class="paper-abstract">
      <strong>Abstract.</strong> ${esc(p.curated?.modelRealism || `This paper documents the system design, repository structure, technology stack, milestones, and remaining engineering work for ${p.name} (${p.primaryLanguage}).`)}
      ${keywords.length ? `<div class="paper-keywords"><strong>Keywords:</strong> ${esc(keywords.join(' · '))}</div>` : ''}
    </div>

    ${p.mermaidDiagram ? `<div class="prose-block"><h2>${sec++}. System Architecture &amp; Data Flow</h2></div>${mermaidBlock(p.mermaidDiagram)}<div class="paper-figure-caption">Figure 1: System architecture and component boundaries for ${esc(p.name)}.</div>` : ''}

    ${p.curated ? `<div class="prose-block"><h2>${sec++}. Core Subsystems &amp; Key Highlights</h2><ul>${p.curated.highlights.map((h) => `<li>${renderSafeMarkdown(h).replace(/^<p>|<\/p>$/g, '')}</li>`).join('')}</ul></div>` : (p.features?.length ? `<div class="prose-block"><h2>${sec++}. Core Features &amp; Scope</h2><ul>${p.features.map((f) => `<li>${esc(f)}</li>`).join('')}</ul></div>` : '')}

    ${p.curated?.trainedModels?.length ? `<div class="prose-block"><h2>${sec++}. Model Training &amp; Evaluation Results</h2></div>
      <div class="data-table-wrap"><table class="data-table"><thead><tr><th>Model / Run</th><th>Size</th><th>Dataset</th><th>Measured Result</th><th>Status</th></tr></thead><tbody>
      ${p.curated.trainedModels.map((m) => `<tr><td class="mono nowrap"><strong>${esc(m.run)}</strong></td><td>${esc(m.size)}</td><td>${esc(m.data)}</td><td>${esc(m.result)}</td><td>${esc(m.status)}</td></tr>`).join('')}
      </tbody></table></div>` : ''}

    ${p.discussedTechs.length ? `<div class="prose-block"><h2>${sec++}. Technology Footprint</h2></div>${barChart(p.discussedTechs.slice(0, 8).map((t) => ({ label: t.name, value: t.count, max: Math.max(1, p.discussedTechs[0]?.count || 1), tone: 'accent' })))}` : ''}

    ${milestones.length ? `<div class="prose-block"><h2>${sec++}. Key Milestones &amp; Shipped Work</h2><ul>${milestones.slice(0, 10).map((m) => `<li>${esc(m.text)}</li>`).join('')}</ul></div>` : ''}

    ${decisions.length ? `<div class="prose-block"><h2>${sec++}. Architectural Decisions &amp; Trade-offs</h2><ul>${decisions.slice(0, 10).map((d) => `<li>${esc(d.text)}</li>`).join('')}</ul></div>` : ''}

    ${bugs.length ? `<div class="prose-block"><h2>${sec++}. Known Friction, Bugs &amp; Fixes</h2><ul>${bugs.slice(0, 8).map((b) => `<li>${esc(b.text)}</li>`).join('')}</ul></div>` : ''}

    <div class="prose-block"><h2>${sec++}. Engineering Completeness Profile (${p.completenessScore}%)</h2></div>
    ${barChart([
      { label: 'README', value: p.hasReadme ? 100 : 0, max: 100, tone: p.hasReadme ? 'ok' : 'warn', suffix: '%' },
      { label: 'Documentation', value: Math.min(100, p.totalDocsDiscovered * 8), max: 100, tone: p.totalDocsDiscovered ? 'ok' : 'warn', suffix: '%' },
      { label: 'CI Workflows', value: p.hasCI ? 100 : 0, max: 100, tone: p.hasCI ? 'ok' : 'warn', suffix: '%' },
      { label: 'Automated Tests', value: p.hasTests ? 100 : 0, max: 100, tone: p.hasTests ? 'ok' : 'warn', suffix: '%' },
      { label: 'Releases', value: p.hasRelease ? 100 : 0, max: 100, tone: p.hasRelease ? 'ok' : 'warn', suffix: '%' },
    ])}

    <div class="prose-block">
      <h2>${sec++}. Continuation Plan &amp; Open Gaps</h2>
      <p>${esc(p.whereWorkStopped)}</p>
      <ul class="checklist">${whatsLeft.map((w) => `<li><span class="mono" style="color:var(--text-muted);">[ ]</span><span>${esc(w)}</span></li>`).join('')}</ul>
    </div>

    <details class="provenance-footer">
      <summary>References, Evidence Cross-Check &amp; Audit Provenance (${docs.length} docs · ${sessions.length} sessions · ${artifacts.length} artifacts)</summary>
      <div class="provenance-footer__body">
        <div class="data-table-wrap"><table class="data-table"><thead><tr><th>Claim</th><th class="nowrap">Status</th><th>Evidence</th><th class="nowrap">Source</th></tr></thead><tbody>
          ${crossChecks.map((c) => `<tr><td>${esc(c.claim)}</td><td class="nowrap">${evBadge(c.label)}</td><td>${esc(c.evidence)}</td><td class="mono nowrap">${esc(c.citation)}</td></tr>`).join('')}
        </tbody></table></div>
        <p style="margin:10px 0 6px;"><strong>Primary documentation files:</strong></p>
        <ul style="margin:0;padding-left:18px;">
          <li>Repository: <a href="${esc(p.repoUrl)}" target="_blank" rel="noopener noreferrer" style="color:var(--accent-hover);">${esc(p.repoUrl)}</a></li>
          ${docs.slice(0, 12).map((d) => `<li><code>${esc(d.path)}</code> <span style="color:var(--text-muted);">(${d.size.toLocaleString()} B · ${esc(d.source)})</span></li>`).join('')}
        </ul>
      </div>
    </details>
  </article>`;
}

export function renderProjectView(
  bundle: IdeBundle,
  allProjects: IdeProject[],
  p: IdeProject,
  activeSection: ProjectSection,
  ghAuthedUser: string | null,
  loadingState: 'idle' | 'loading' | 'error' = 'idle',
  papersState?: IdeProjectPapersState | null,
  paperViewMode: 'formatted' | 'pdf' = 'formatted',
  selectedPaperId?: string,
  isPinned = false,
  tasksState?: TasksState,
  projectTasksUi?: TasksUiState,
  wikiPages: WikiPageMeta[] = []
): string {
  const crumb = `<div class="scope-crumb"><button type="button" data-open-category="${esc(p.category)}">${esc(p.categoryLabel)}</button><span>/</span><span>${esc(p.sourceOrg)}</span><span>/</span><span>${esc(p.name)}</span>${activeSection !== 'overview' ? `<span>/</span><span>${esc(PROJECT_SECTIONS.find((s) => s.id === activeSection)?.label || activeSection)}</span>` : ''}${activeSection === 'paper' && paperViewMode === 'pdf' ? '<span>/</span><span>PDF</span>' : ''}</div>`;
  const actionsHtml = `<div class="page-actions">
        <button type="button" class="ide-btn ide-btn--bordered ${isPinned ? 'is-pinned-btn' : ''}" data-toggle-pin-project="${esc(p.id)}" title="${isPinned ? 'Unpin project from top of sidebar' : 'Pin project to top of sidebar'}">${ICONS.pin} ${isPinned ? 'Pinned' : 'Pin'}</button>
        <button type="button" class="ide-btn ide-btn--bordered" data-open-new-issue="${esc(p.id)}">${ICONS.plus} Issue</button>
        <button type="button" class="ide-btn ide-btn--bordered" data-open-edit-project="${esc(p.id)}">${ICONS.edit} ${ghAuthedUser ? 'Edit &amp; PR' : 'Edit'}</button>
        <a class="ide-btn ide-btn--bordered" href="${esc(p.repoUrl)}" target="_blank" rel="noopener noreferrer">GitHub ${ICONS.external}</a>
      </div>`;
  // On Research Paper view, skip the redundant double title — let the paper itself lead cleanly on the open canvas!
  const header = activeSection === 'paper'
    ? `<div class="compact-action-bar">${crumb}${actionsHtml}</div>`
    : `${crumb}<header class="page-header"><div class="page-header__copy"><h1 class="page-title">${esc(p.name)}</h1><p class="page-subtitle">${esc(p.summary)}</p></div>${actionsHtml}</header>`;

  if (loadingState === 'loading' && !p.detailLoaded) {
    return `<div class="doc-container">${header}<div class="notice-bar notice-bar--info">Loading documentation and architecture details…</div></div>`;
  }
  if (loadingState === 'error' && !p.detailLoaded) {
    return `<div class="doc-container">${header}<div class="notice-bar">Failed to load <code>/data/projects/${esc(p.id)}.json</code>. Refresh the tab or check your server.</div></div>`;
  }

  const docs = p.docs || [];
  const allDocPaths = p.allDocPaths || [];
  const buckets = p.rootBuckets || { source: [], config: [], docs: [], tests: [], ci: [], other: [] };
  const commits = p.commits || [];
  const openIssues = p.openIssues || [];
  const openPRs = p.openPRs || [];
  const workflows = p.workflows || [];
  const releases = p.releases || [];
  const completed = p.completed || [];
  const whatsLeft = p.whatsLeft || [];
  const crossChecks = p.crossChecks || [];
  const intel = p.intel;

  const sectionBody = (() => {
    const safeTasks: TasksState = tasksState || { version: 1, lists: [{ id: 'my-tasks', name: 'My Tasks', color: 'blue', visibility: 'team' }], items: [] };
    const safeUi: TasksUiState = projectTasksUi || {
      activeView: '__all__',
      projectFilter: p.id,
      assigneeFilter: '',
      search: '',
      sortBy: 'order',
      viewMode: 'list',
      expandedTaskIds: new Set(),
      showCompleted: false,
    };
    const linkedPages = wikiPages.filter((pg) => (pg.linkedProjectIds || []).includes(p.id) || pg.projectId === p.id);

    switch (activeSection) {
      case 'tasks':
        return renderProjectTasksSection(p, safeTasks, allProjects, bundle.principals, safeUi);

      case 'paper':
        return renderResearchPaper(p, papersState, paperViewMode, selectedPaperId);

      case 'overview':
        return `
          ${p.isEmpty || p.stale ? `<div class="notice-bar"><strong>Status note:</strong> ${p.isEmpty ? 'Empty repository on GitHub (0 files, 0 commits).' : `Last push was ${esc(p.pushedDate)} (${p.pushedAgeDays} days ago).`}</div>` : ''}
          ${renderProjectPinnedTasksCard(p, safeTasks)}
          ${linkedPages.length ? `<div class="proj-pages-strip">
            <span class="proj-pages-strip__label">${ICONS.fileText} Notes &amp; Pages</span>
            <div class="proj-pages-strip__items">
              ${linkedPages.map((pg) => `<button type="button" class="res-proj-chip" data-open-page-id="${esc(pg.id)}">${esc(pg.title)} <span class="res-proj-chip__arrow">↗</span></button>`).join('')}
              <button type="button" class="ide-btn ide-btn--bordered" style="height:24px;padding:0 8px;font-size:11.5px;" data-new-page-for="${esc(p.id)}">${ICONS.plus} New Page</button>
            </div>
          </div>` : ''}
          ${p.mermaidDiagram ? mermaidBlock(p.mermaidDiagram) : ''}
          ${renderCuratedVibhuSection(p)}
          <div class="prose-block">
            <h2>Where Work Left Off</h2>
            <p>${esc(p.whereWorkStopped)}</p>
            <p><strong>Recommended next step:</strong> ${esc(p.recommendedNextStep)}</p>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin:14px 0 24px;">
              <button type="button" class="ide-btn ide-btn--primary" data-project-section="tasks">${ICONS.checkSquare} Project Tasks</button>
              <button type="button" class="ide-btn ide-btn--bordered" data-project-section="paper">${ICONS.paper} Research Paper</button>
              <button type="button" class="ide-btn ide-btn--bordered" data-project-section="documentation">${ICONS.book} Browse ${docs.length} Docs</button>
              <button type="button" class="ide-btn ide-btn--bordered" data-new-page-for="${esc(p.id)}">${ICONS.fileText} New Wiki Page</button>
            </div>
          </div>
          ${p.topics.length ? `<div style="margin:0 0 24px;"><div class="inspector-title">Topics</div><div class="topic-list">${p.topics.map((t) => `<span class="topic-tag">${esc(t)}</span>`).join('')}</div></div>` : ''}
          ${p.readmeContent ? `<div class="prose-block"><h2>README Documentation</h2></div><div class="doc-reader__pane" style="margin-top:10px;"><div class="md-prose">${renderSafeMarkdown(p.readmeContent)}</div></div>` : ''}`;

      case 'documentation': {
        if (docs.length === 0) return '<div class="notice-bar">No <code>*.md</code> documentation files found yet.</div>';
        const first = docs[0];
        return `
          <div class="prose-block" style="max-width:none;"><p style="margin:0;color:var(--text-muted);font-size:13px;">Select any file on the left to read the full rendered document (${docs.length} loaded of ${p.totalDocsDiscovered} discovered · source: <code>${esc(p.docsSource)}</code>).</p></div>
          <div class="doc-reader" data-doc-reader="${esc(p.id)}">
            <div class="doc-reader__list" role="tablist" aria-label="Project documentation files">
              ${docs.map((d, idx) => `<button type="button" class="doc-reader__item ${idx === 0 ? 'is-active' : ''}" data-doc-idx="${idx}" role="tab" aria-selected="${idx === 0 ? 'true' : 'false'}"><span>${esc(d.path.split('/').pop() || d.path)}</span><span class="doc-reader__meta">${esc(d.path.includes('/') ? d.path.split('/').slice(0, -1).join('/') : 'root')} · ${Math.max(1, Math.round(d.size / 1024))} KB</span></button>`).join('')}
            </div>
            <div class="doc-reader__pane">
              <div class="doc-reader__bar">
                <code data-doc-active-path>${esc(first.path)}</code>
                <span style="color:var(--text-muted);" data-doc-active-meta>${first.size.toLocaleString()} B · ${esc(first.source)}${first.truncatedLarge ? ' · excerpted (large file)' : ''}</span>
              </div>
              <div class="md-prose" data-doc-active-body>${renderSafeMarkdown(first.content)}</div>
            </div>
          </div>
          ${allDocPaths.length > docs.length ? `<details class="provenance-footer"><summary>Additional indexed paths not loaded inline (${allDocPaths.length - docs.length})</summary><div class="provenance-footer__body"><ul style="margin:0;padding-left:18px;">${allDocPaths.slice(docs.length).map((ap) => `<li><code>${esc(ap.path)}</code> (${ap.size.toLocaleString()} B)</li>`).join('')}</ul></div></details>` : ''}`;
      }

      case 'architecture':
        return `
          <div class="prose-block"><h2>System Architecture Diagram</h2></div>
          ${p.mermaidDiagram ? mermaidBlock(p.mermaidDiagram) : ''}
          <div class="prose-block"><h2>Repository Anatomy (${p.rootCount} root entries)</h2></div>
          ${p.isEmpty ? '<p class="prose-block">Empty repository.</p>' : `<div class="data-table-wrap"><table class="data-table"><thead><tr><th>Layer</th><th>Detected Entries</th></tr></thead><tbody>
            <tr><td><strong>Source / Modules</strong></td><td class="mono">${esc(buckets.source.join(', ') || 'None at root')}</td></tr>
            <tr><td><strong>Config / Manifests</strong></td><td class="mono">${esc(buckets.config.join(', ') || 'None at root')}</td></tr>
            <tr><td><strong>Documentation</strong></td><td class="mono">${esc(buckets.docs.join(', ') || 'None at root')}</td></tr>
            <tr><td><strong>Tests &amp; QA</strong></td><td class="mono">${esc(buckets.tests.join(', ') || 'None at root')}</td></tr>
            <tr><td><strong>CI / Containers</strong></td><td class="mono">${esc(buckets.ci.join(', ') || 'None at root')}</td></tr>
            <tr><td><strong>Other</strong></td><td class="mono">${esc(buckets.other.join(', ') || '—')}</td></tr>
          </tbody></table></div>`}
          <div class="prose-block"><h2>README Structural Outline</h2>${p.readmeHeadings?.length ? `<ul>${p.readmeHeadings.map((h) => `<li style="margin-left:${Math.max(0, h.level - 1) * 14}px">${esc(h.text)}</li>`).join('')}</ul>` : '<p>No README headings detected.</p>'}</div>`;

      case 'research':
        return `
          <div class="prose-block"><h2>Evidence Cross-Check</h2></div>
          <div class="data-table-wrap"><table class="data-table"><thead><tr><th>Claim</th><th>Label</th><th>Evidence</th><th>Citation</th></tr></thead><tbody>${crossChecks.map((c) => `<tr><td>${esc(c.claim)}</td><td>${evBadge(c.label)}</td><td>${esc(c.evidence)}</td><td class="mono">${esc(c.citation)}</td></tr>`).join('')}</tbody></table></div>
          ${p.discussedTechs.length ? `<div class="prose-block"><h2>Discussed Stack Frequency</h2></div>${barChart(p.discussedTechs.slice(0, 8).map((t) => ({ label: t.name, value: t.count, max: Math.max(1, p.discussedTechs[0]?.count || 1) })))}` : ''}
          ${intel?.artifacts.length ? `<div class="prose-block"><h2>Session Artifacts (${intel.artifacts.length})</h2></div><div class="data-table-wrap"><table class="data-table"><thead><tr><th>Session</th><th>Archive</th><th>Artifact</th><th>Size</th><th>Summary</th></tr></thead><tbody>${intel.artifacts.map((a) => `<tr><td class="mono">#${esc(a.conversationId)}</td><td class="mono">${esc(a.source)}</td><td class="mono">${esc(a.file)}</td><td class="mono">${a.size.toLocaleString()} B</td><td>${esc(a.summary)}</td></tr>`).join('')}</tbody></table></div>` : ''}
          <div class="prose-block"><h2>Connected Conversations (${intel?.sessions.length || 0} of ${p.chatCount})</h2></div>
          ${intel?.sessions.length ? `<div class="data-table-wrap"><table class="data-table"><thead><tr><th>Date</th><th>Ref / Source</th><th>Title / Topic</th><th>Msgs</th><th>Refs</th><th>Latest State</th></tr></thead><tbody>${intel.sessions.map((s) => `<tr><td class="mono">${esc(s.date || '—')}</td><td class="mono">#${esc(s.id)}<div style="font-size:10.5px;color:var(--text-muted);">${esc(s.source)}</div></td><td><strong>${esc(s.title || 'Untitled')}</strong>${s.topic && s.topic !== s.title ? `<div style="font-size:11.5px;color:var(--text-muted);">${esc(s.topic.slice(0, 120))}</div>` : ''}</td><td class="mono">${s.msgCount}</td><td class="mono">${esc(s.refs.slice(0, 4).join(' '))}</td><td>${esc(s.lastState.slice(0, 180))}</td></tr>`).join('')}</tbody></table></div>` : '<p class="prose-block">No matching prose sessions found.</p>'}`;

      case 'demonstrations':
        return `<div class="prose-block"><h2>Demonstrations</h2>${p.homepageUrl ? `<p>Homepage / demo: <a href="${esc(p.homepageUrl)}" target="_blank" rel="noopener noreferrer" style="color:var(--accent-hover);">${esc(p.homepageUrl)}</a></p>` : '<p>No verified demonstration link recorded yet. Add one under <strong>Resources</strong>.</p>'}</div>`;

      case 'decisions':
        return `
          <div class="prose-block"><h2>Decisions &amp; Trade-offs (${intel?.decisions.length || 0})</h2>${intel?.decisions.length ? `<ul>${intel.decisions.map((d) => `<li>${esc(d.text)}</li>`).join('')}</ul>` : '<p>No explicit decisions recorded yet.</p>'}</div>
          <div class="prose-block"><h2>Milestones &amp; Shipped Work (${intel?.milestones.length || 0})</h2>${intel?.milestones.length ? `<ul>${intel.milestones.map((m) => `<li>${esc(m.text)}</li>`).join('')}</ul>` : '<p>No milestones recorded yet.</p>'}</div>
          <div class="prose-block"><h2>Bugs, Fixes &amp; Known Friction (${intel?.bugs.length || 0})</h2>${intel?.bugs.length ? `<ul>${intel.bugs.map((b) => `<li>${esc(b.text)}</li>`).join('')}</ul>` : '<p>No bug notes recorded yet.</p>'}</div>
          <details class="provenance-footer"><summary>Source dates &amp; session references</summary><div class="provenance-footer__body"><p style="margin:0;">Decisions/milestones extracted from verified commits and accessible project discussions (${esc(intel?.earliestDate || '—')} – ${esc(intel?.latestDate || '—')}).</p></div></details>`;

      case 'development':
        return `<div class="prose-block"><h2>Development Profile</h2><ul><li><strong>Language:</strong> <code>${esc(p.primaryLanguage)}</code></li><li><strong>Discussed stack:</strong> ${p.discussedTechs.length ? p.discussedTechs.map((t) => `<code>${esc(t.name)}</code> (${t.count})`).join(', ') : 'None'}</li><li><strong>Referenced Issues/PRs:</strong> ${p.topRefs.length ? p.topRefs.map((r) => `<code>${esc(r.ref)}</code>`).join(', ') : 'None'}</li><li><strong>CI workflows:</strong> ${workflows.length ? workflows.map((w) => `<code>${esc(w)}</code>`).join(', ') : p.hasCI ? '<code>.github/</code> present' : 'None detected'}</li><li><strong>Tests:</strong> ${p.hasTests ? 'Detected' : 'Not detected at root'}</li></ul><h2>Open Issues (${openIssues.length}) &amp; PRs (${openPRs.length})</h2>${openIssues.length ? `<ul>${openIssues.map((i) => `<li>#${i.number}: ${esc(i.title)}</li>`).join('')}</ul>` : '<p>No open issues.</p>'}${openPRs.length ? `<ul>${openPRs.map((pr) => `<li>PR #${pr.number}: ${esc(pr.title)}</li>`).join('')}</ul>` : '<p>No open PRs.</p>'}</div>`;

      case 'operations':
        return `<div class="prose-block"><h2>Operations</h2><ul><li><strong>Default branch:</strong> <code>${esc(p.defaultBranch)}</code></li><li><strong>License:</strong> <code>${esc(p.license)}</code></li><li><strong>Containers:</strong> ${p.hasDocker ? 'Present' : 'Not detected'}</li><li><strong>Releases:</strong> ${releases.length ? releases.map((r) => `<code>${esc(r.tag)}</code> (${esc(r.publishedAt)})`).join(', ') : 'None'}</li><li><strong>Visibility:</strong> <code>${esc(p.visibility)}</code></li></ul></div>`;

      case 'handoff':
        return `<div class="notice-bar notice-bar--info"><strong>Stopping point:</strong> ${esc(p.whereWorkStopped)}</div>
          <div class="prose-block"><h2>Verified Present</h2><ul class="checklist">${completed.map((c) => `<li><span class="mono" style="color:var(--status-ok);">[x]</span><span>${esc(c)}</span></li>`).join('')}</ul>
          <h2>What's Left</h2><ul class="checklist">${whatsLeft.map((w) => `<li><span class="mono" style="color:var(--text-muted);">[ ]</span><span>${esc(w)}</span></li>`).join('')}</ul>
          ${intel?.todos.length ? `<h2>Follow-Up Engineering Notes (${intel.todos.length})</h2><ul class="checklist">${intel.todos.map((t) => `<li><span class="mono" style="color:var(--accent-hover);">[→]</span><span>${esc(t.text)}</span></li>`).join('')}</ul>` : ''}</div>`;

      case 'changelog':
        return `<div class="prose-block"><h2>Recent Commit Timeline</h2></div>${commits.length ? `<div class="data-table-wrap"><table class="data-table"><thead><tr><th>Date</th><th>SHA</th><th>Message</th></tr></thead><tbody>${commits.map((c) => `<tr><td class="mono">${esc(c.date)}</td><td class="mono">${esc(c.sha)}</td><td>${esc(c.message)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="prose-block">No commits yet.</p>'}`;

      case 'related': {
        const rels = bundle.relationships.filter((r) => r.source === p.id || r.target === p.id);
        const relProjs = p.relatedIds.map((id) => allProjects.find((x) => x.id === id)).filter(Boolean) as IdeProject[];
        return `<div class="prose-block"><h2>Related Projects</h2></div>${relProjs.length ? `<div class="data-table-wrap"><table class="data-table"><thead><tr><th class="nowrap">Project</th><th class="nowrap">Category</th><th class="nowrap">Stage</th></tr></thead><tbody>${relProjs.map((rp) => `<tr><td class="nowrap"><button type="button" class="link-btn" data-open-project-tab="${esc(rp.id)}">${esc(rp.name)}</button></td><td class="nowrap">${esc(rp.categoryLabel)}</td><td class="nowrap">${esc(rp.stage)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="prose-block">No direct project edges linked yet.</p>'}${rels.length ? `<div class="data-table-wrap"><table class="data-table"><thead><tr><th class="nowrap">Source</th><th class="nowrap">Relation</th><th class="nowrap">Target</th><th>Rationale</th></tr></thead><tbody>${rels.map((r) => `<tr><td class="mono nowrap">${esc(r.source)}</td><td class="mono nowrap">${esc(r.relation)}</td><td class="mono nowrap">${esc(r.target)}</td><td>${esc(r.rationale)}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
      }
    }
  })();

  return `<div class="doc-container">${header}${sectionBody}</div>`;
}

export function renderConnectorsView(connectors: IdeConnector[], ghUser: string | null): string {
  return `<div class="doc-container"><div class="scope-crumb"><button type="button" data-open-kind="home">Global</button><span>/</span><span>Connectors &amp; Auth</span></div>
    <header class="page-header"><div><h1 class="page-title">Connectors &amp; GitHub Auth</h1><p class="page-subtitle">Manage repo connectors, universal workspace JSON export/import, and session-scoped GitHub Live Edit Auth.</p></div></header>
    <div class="section-heading"><h2>GitHub Live Edit Authentication</h2></div>
    <div class="form-card">${ghUser
      ? `<div class="notice-bar notice-bar--ok">Connected as <strong>@${esc(ghUser)}</strong> (<code>sessionStorage</code> only).</div><button type="button" class="ide-btn ide-btn--bordered ide-btn--danger" data-gh-logout>Disconnect</button>`
      : `<p style="font-size:13px;color:var(--text-secondary);margin-top:0;">Fine-grained PAT scoped to <code>ZenOska/info-website</code> (stored only in <code>sessionStorage</code>, never committed).</p><form data-gh-auth-form style="display:flex;gap:8px;flex-wrap:wrap;"><input type="password" name="token" class="ide-input" style="flex:1;min-width:240px;" placeholder="github_pat_…" autocomplete="off" required /><button type="submit" class="ide-btn ide-btn--primary">Connect GitHub</button></form>`}</div>
    <div class="section-heading"><h2>Universal Workspace Persistence</h2></div>
    <div class="form-card" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;"><button type="button" class="ide-btn ide-btn--bordered" data-ws-export>Export JSON</button><label class="ide-btn ide-btn--bordered" style="cursor:pointer;">Import JSON<input type="file" accept="application/json" data-ws-import style="display:none;" /></label><button type="button" class="ide-btn ide-btn--bordered" data-open-manage-groups>Manage Groups</button><button type="button" class="ide-btn ide-btn--bordered" data-reset-sidebar-order>Reset Groups &amp; Order</button></div>
    <div class="section-heading"><h2>Configured Connectors (${connectors.length})</h2></div>
    <div class="data-table-wrap"><table class="data-table"><thead><tr><th>Connector</th><th>Type</th><th>Status</th><th>Endpoint</th><th></th></tr></thead><tbody>${connectors.map((c) => `<tr><td><strong>${esc(c.name)}</strong><div style="font-size:11.5px;color:var(--text-muted);">${esc(c.description)}</div></td><td class="mono">${esc(c.kind)}</td><td>${evBadge(c.status)}</td><td class="mono"><a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer" style="color:var(--accent-hover);">${esc(c.url)}</a></td><td>${c.id.startsWith('conn-custom-') ? `<button type="button" class="ide-btn ide-btn--bordered ide-btn--danger" data-del-connector="${esc(c.id)}">Remove</button>` : ''}</td></tr>`).join('')}</tbody></table></div>
    <div class="section-heading"><h2>Add Custom Connector</h2></div>
    <form class="form-card" data-add-connector-form><div class="form-grid"><div class="form-field"><label>Name</label><input class="ide-input" name="name" required /></div><div class="form-field"><label>Type</label><select class="ide-select" name="kind"><option value="github-org">github-org</option><option value="github-repo">github-repo</option><option value="docs-site">docs-site</option><option value="oidc">oidc</option><option value="custom">custom</option></select></div><div class="form-field"><label>URL</label><input class="ide-input" name="url" type="url" required placeholder="https://…" /></div><div class="form-field"><label>Description</label><input class="ide-input" name="description" /></div></div><button type="submit" class="ide-btn ide-btn--primary">Add Connector</button></form></div>`;
}

export function renderResourcesView(resources: IdeResource[], projects: IdeProject[], filterScope = ''): string {
  const filtered = filterScope ? resources.filter((r) => r.scope === filterScope) : resources;
  return `<div class="doc-container"><div class="scope-crumb"><button type="button" data-open-kind="home">Global</button><span>/</span><span>Resources</span></div>
    <header class="page-header"><div><h1 class="page-title">Resources</h1><p class="page-subtitle">Store specs, papers, designs, datasets, demos, and links scoped globally or per project.</p></div></header>
    <div class="filter-bar"><select class="ide-select" data-res-scope-filter><option value="">All scopes</option><option value="global" ${filterScope === 'global' ? 'selected' : ''}>Global</option>${projects.map((p) => `<option value="${esc(p.id)}" ${filterScope === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select><span class="filter-bar__count">${filtered.length} saved</span></div>
    <div class="data-table-wrap"><table class="data-table"><thead><tr><th>Resource</th><th>Type</th><th>Scope</th><th>Added</th><th></th></tr></thead><tbody>${filtered.length ? filtered.map((r) => `<tr><td><a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer" style="color:var(--accent-hover);font-weight:500;">${esc(r.title)}</a><div style="font-size:11.5px;color:var(--text-muted);">${esc(r.note)}</div></td><td class="mono">${esc(r.kind)}</td><td class="mono">${esc(r.scope === 'global' ? 'Global' : projects.find((p) => p.id === r.scope)?.name || r.scope)}</td><td class="mono">${esc(r.addedAt)}</td><td><button type="button" class="ide-btn ide-btn--bordered ide-btn--danger" data-del-resource="${esc(r.id)}">Remove</button></td></tr>`).join('') : '<tr><td colspan="5" style="text-align:center;color:var(--text-muted);padding:20px;">No resources yet.</td></tr>'}</tbody></table></div>
    <div class="section-heading"><h2>Save Resource</h2></div>
    <form class="form-card" data-add-resource-form><div class="form-grid"><div class="form-field"><label>Title</label><input class="ide-input" name="title" required /></div><div class="form-field"><label>URL</label><input class="ide-input" name="url" type="url" required placeholder="https://…" /></div><div class="form-field"><label>Type</label><select class="ide-select" name="kind"><option value="spec">spec</option><option value="paper">paper</option><option value="design">design</option><option value="dataset">dataset</option><option value="demo">demo</option><option value="link">link</option></select></div><div class="form-field"><label>Scope</label><select class="ide-select" name="scope"><option value="global">Global</option>${projects.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select></div></div><div class="form-field" style="margin-bottom:12px;"><label>Note</label><input class="ide-input" name="note" /></div><button type="submit" class="ide-btn ide-btn--primary">Save Resource</button></form></div>`;
}

export function renderStaticView(bundle: IdeBundle, projects: IdeProject[], tab: IdeTab, groups: SidebarGroup[]): string {
  switch (tab.kind) {
    case 'candidates':
      return `<div class="doc-container doc-container--wide"><div class="scope-crumb"><button type="button" data-open-kind="home">Global</button><span>/</span><span>Candidates &amp; Unlisted Extras/</span></div>
        <header class="page-header"><div><h1 class="page-title">Unlisted Projects for Approval</h1><p class="page-subtitle">Surfaced from <strong>${bundle.candidates.length}</strong> conversation candidates, <strong>${bundle.discoveredOrgRepos.length}</strong> GitHub org/repo references, <strong>${bundle.extrasUnlisted.length}</strong> top-level <code>Extras/</code> dirs, and <strong>${bundle.extrasNestedUnlisted.length}</strong> nested dirs. None added to main categories without your approval.</p></div></header>
        <div class="notice-bar"><strong>Excluded &amp; unreadable:</strong> Separate <code>devbuildz</code> catalog excluded due to naming collisions. Unreadable local dirs (${bundle.extrasSummary.unreadableCount}): <code>${esc(bundle.extrasSummary.unreadablePaths.join(', ') || 'none')}</code>.</div>
        <div class="section-heading"><h2>1. Discovered in Conversations (${bundle.candidates.length})</h2></div>
        <div class="data-table-wrap"><table class="data-table"><thead><tr><th>Candidate</th><th>Aliases</th><th>Category</th><th>Chats (User)</th><th>Span</th><th>Confidence</th><th>Action</th></tr></thead><tbody>
        ${bundle.candidates.map((c) => `<tr><td><strong>${esc(c.name)}</strong></td><td class="mono">${esc(c.aliases.slice(0, 3).join(', '))}</td><td>${esc(c.likelyCategory)}</td><td class="mono">${c.conversationCount} (${c.directUserMentions})</td><td class="mono">${esc(c.earliestDate)} → ${esc(c.latestDate)}</td><td>${evBadge(c.confidence)}</td><td class="mono">${esc(c.action)}</td></tr>`).join('')}
        </tbody></table></div>
        <div class="section-heading"><h2>2. Unlisted GitHub Repos Mentioned in Chats (${bundle.discoveredOrgRepos.length})</h2></div>
        <div class="data-table-wrap"><table class="data-table"><thead><tr><th>Repository</th><th>Chats</th><th>Hits</th><th>Span</th></tr></thead><tbody>
        ${bundle.discoveredOrgRepos.map((r) => `<tr><td class="mono"><strong>${esc(r.repo)}</strong></td><td class="mono">${r.conversationCount}</td><td class="mono">${r.hits}</td><td class="mono">${esc(r.earliestDate)} → ${esc(r.latestDate)}</td></tr>`).join('')}
        </tbody></table></div>
        <div class="section-heading"><h2>3. Unlisted Top-Level <code>Extras/</code> Directories (${bundle.extrasUnlisted.length})</h2></div>
        <div class="data-table-wrap"><table class="data-table"><thead><tr><th>Directory</th><th>Kind</th><th>Stack</th><th>Remote</th><th>Summary</th></tr></thead><tbody>
        ${bundle.extrasUnlisted.map((e) => `<tr><td class="mono"><strong>${esc(e.location)}</strong></td><td>${esc(e.kind)}</td><td class="mono">${esc(e.stack)}</td><td class="mono">${esc(e.remote)}</td><td>${esc(e.summary)}</td></tr>`).join('')}
        </tbody></table></div>
        <div class="section-heading"><h2>4. Unlisted Nested Directories (<code>ZenOska/</code>, <code>eOzkull/</code>, <code>pending-projects/</code>, <code>da-tum/</code>, <code>.project-study/</code> — ${bundle.extrasNestedUnlisted.length})</h2></div>
        <div class="data-table-wrap"><table class="data-table"><thead><tr><th>Directory</th><th>Kind</th><th>Stack</th><th>Remote</th><th>Summary</th></tr></thead><tbody>
        ${bundle.extrasNestedUnlisted.map((e) => `<tr><td class="mono"><strong>${esc(e.location)}</strong></td><td>${esc(e.kind)}</td><td class="mono">${esc(e.stack)}</td><td class="mono">${esc(e.remote)}</td><td>${esc(e.summary)}</td></tr>`).join('')}
        </tbody></table></div></div>`;

    case 'handoff-rollup': {
      const block = (g: SidebarGroup) => {
        const list = projects.filter((p) => p.category === g.id);
        return `<div class="section-heading"><h2>${groupDisplayHtml(g)} <span class="mono" style="font-size:12px;color:var(--text-muted);font-weight:500;">(${list.length})</span></h2><button type="button" class="link-btn" data-open-category="${esc(g.id)}">Open group →</button></div><div class="data-table-wrap"><table class="data-table"><thead><tr><th>Project</th><th>Stage</th><th>Last Commit</th><th>Docs</th><th>Chats</th><th>Score</th><th>I/PR</th><th>Paper</th></tr></thead><tbody>${list.length ? list.map((p) => `<tr><td><button type="button" class="link-btn" data-open-project-tab="${esc(p.id)}" data-target-section="handoff">${esc(p.name)}</button></td><td>${esc(p.stage)}</td><td class="mono">${esc(p.lastCommitShort)}</td><td class="mono">${p.totalDocsDiscovered}</td><td class="mono">${p.chatCount}</td><td class="mono">${p.completenessScore}%</td><td class="mono">${p.issueCount}/${p.prCount}</td><td><button type="button" class="link-btn" data-open-project-tab="${esc(p.id)}" data-target-section="paper">Paper</button></td></tr>`).join('') : `<tr><td colspan="8" style="text-align:center;color:var(--text-muted);padding:14px;">No projects in ${esc(g.label)}.</td></tr>`}</tbody></table></div>`;
      };
      return `<div class="doc-container doc-container--wide"><div class="scope-crumb"><button type="button" data-open-kind="home">Global</button><span>/</span><span>Handoff Rollup</span></div><header class="page-header"><div><h1 class="page-title">Where We Left Off / What's Left</h1></div></header>${groups.map(block).join('')}</div>`;
    }

    case 'graph':
      return `<div class="doc-container doc-container--wide"><div class="scope-crumb"><button type="button" data-open-kind="home">Global</button><span>/</span><span>Knowledge Graph</span></div><header class="page-header"><div><h1 class="page-title">Knowledge Graph</h1><p class="page-subtitle">Interactive graph plus accessible table mirroring every relationship.</p></div></header>
      <div class="filter-bar"><input type="search" class="ide-input" data-graph-search placeholder="Filter…" /><select class="ide-select" data-graph-rel><option value="">All relation types</option>${['depends-on','related-to','implements','uses','replaces','blocked-by','demonstrates','documented-by','shares-component-with'].map((r) => `<option value="${r}">${r}</option>`).join('')}</select><span class="filter-bar__count" data-graph-count>${bundle.relationships.length} relationships</span></div>
      <div class="graph-canvas" data-graph-canvas role="img" aria-label="Interactive node-link graph"></div>
      <div class="data-table-wrap"><table class="data-table" data-graph-table><thead><tr><th>Source</th><th>Relation</th><th>Target</th><th>Rationale</th><th>Confidence</th></tr></thead><tbody>${bundle.relationships.map((r) => `<tr data-rel="${esc(r.relation)}" data-hay="${esc(`${r.source} ${r.relation} ${r.target} ${r.rationale}`.toLowerCase())}"><td class="mono">${projects.some((p) => p.id === r.source) ? `<button type="button" class="link-btn" data-open-project-tab="${esc(r.source)}">${esc(r.source)}</button>` : esc(r.source)}</td><td class="mono">${esc(r.relation)}</td><td class="mono">${projects.some((p) => p.id === r.target) ? `<button type="button" class="link-btn" data-open-project-tab="${esc(r.target)}">${esc(r.target)}</button>` : esc(r.target)}</td><td>${esc(r.rationale)}</td><td>${evBadge(cap(r.confidence))}</td></tr>`).join('')}</tbody></table></div></div>`;

    case 'research-report': {
      const s = bundle.conversationStats;
      const top = [...projects].sort((a, b) => b.chatCount - a.chatCount);
      return `<div class="doc-container doc-container--wide"><div class="scope-crumb"><button type="button" data-open-kind="home">Global</button><span>/</span><span>Research Report</span></div>
        <header class="page-header"><div><h1 class="page-title">Full-Archive Conversation Research Report</h1><p class="page-subtitle">Stream-scanned across <code>antigravity</code>, <code>antigravity-ide</code>, <code>antigravity-backup</code>, SQLite FTS (<code>conversation_summaries.db</code>), and <code>recovered_chat_history.md</code> (${esc(s.earliestDate || '—')} → ${esc(s.latestDate || '—')}).</p></div></header>
        <div class="stat-strip">
          <div class="stat-cell"><div class="stat-cell__label">Unique IDs</div><div class="stat-cell__value">${s.uniqueConversationIds || 0}</div></div>
          <div class="stat-cell"><div class="stat-cell__label">Full Transcripts</div><div class="stat-cell__value">${s.transcriptFullScanned || 0}</div></div>
          <div class="stat-cell"><div class="stat-cell__label">Compact + FTS</div><div class="stat-cell__value">${(s.transcriptCompactScanned || 0) + (s.ftsFallbackScanned || 0)}</div></div>
          <div class="stat-cell"><div class="stat-cell__label">MB Read</div><div class="stat-cell__value">${s.totalMBRead || '0'}</div></div>
          <div class="stat-cell"><div class="stat-cell__label">User Msgs</div><div class="stat-cell__value">${(s.userMessagesParsed || 0).toLocaleString()}</div></div>
          <div class="stat-cell"><div class="stat-cell__label">Assistant Msgs</div><div class="stat-cell__value">${(s.assistantMessagesParsed || 0).toLocaleString()}</div></div>
        </div>
        <div class="notice-bar notice-bar--info"><strong>Honest coverage audit:</strong> <code>${s.noTextAccessible || 0}</code> unique conversation ID(s) had zero accessible text body; <code>${s.mdArtifactsScanned || 0}</code> Markdown artifacts (${s.mdArtifactsMB || '0'} MB) read; <code>recovered_chat_history.md</code>: ${s.recoveredMdScanned ? 'scanned' : 'not found'}. Current session &amp; child browser subagent excluded to prevent self-echo.</div>
        <div class="section-heading"><h2>Conversation Coverage Chart</h2></div>
        ${barChart(top.slice(0, 14).map((p) => ({ label: p.name, value: p.chatCount, max: Math.max(1, top[0]?.chatCount || 1) })))}
        <div class="section-heading"><h2>Project Matrix (All ${projects.length})</h2></div>
        <div class="data-table-wrap"><table class="data-table"><thead><tr><th>Project</th><th>Category</th><th>Chats</th><th>User Hits</th><th>Artifacts</th><th>Decisions</th><th>Milestones</th><th>Docs Found</th><th>Paper</th></tr></thead><tbody>${top.map((p) => `<tr><td><button type="button" class="link-btn" data-open-project-tab="${esc(p.id)}">${esc(p.name)}</button></td><td>${esc(p.categoryLabel.replace(' Projects', ''))}</td><td class="mono">${p.chatCount}</td><td class="mono">${p.userMentionCount}</td><td class="mono">${p.artifactCount}</td><td class="mono">${p.decisionCount}</td><td class="mono">${p.milestoneCount}</td><td class="mono">${p.totalDocsDiscovered}</td><td><button type="button" class="link-btn" data-open-project-tab="${esc(p.id)}" data-target-section="paper">Paper</button></td></tr>`).join('')}</tbody></table></div></div>`;
    }

    case 'operations':
      return `<div class="doc-container doc-container--wide"><div class="scope-crumb"><button type="button" data-open-kind="home">Global</button><span>/</span><span>Operations &amp; RBAC</span></div><header class="page-header"><div><h1 class="page-title">Operations, RBAC &amp; Self-Hosting</h1><p class="page-subtitle">Production Node 22 server with salted <code>scrypt</code> auth, HttpOnly sessions, per-user workspace persistence, and append-only audit logging.</p></div></header>
      <div class="section-heading"><h2>Configured Principals (5 Accounts)</h2></div>
      <div class="data-table-wrap"><table class="data-table"><thead><tr><th>User ID</th><th>Role</th><th>Scope</th><th>Perms</th></tr></thead><tbody>${bundle.principals.map((u) => `<tr><td class="mono"><strong>${esc(u.id)}</strong></td><td>${esc(u.role)}</td><td>${esc(u.description)}</td><td class="mono">${u.permissions.length}</td></tr>`).join('')}</tbody></table></div>
      <div class="section-heading"><h2>Live Admin Console &amp; Audit Log</h2><button type="button" class="ide-btn ide-btn--bordered" data-admin-refresh>${ICONS.refresh} Refresh</button></div>
      <div id="admin-console-slot" class="form-card"><p style="margin:0;color:var(--text-muted);font-size:13px;">Sign in as superadmin (<code>inkesk</code>) to manage accounts, issue temporary password resets, and view the live append-only audit log.</p></div></div>`;

    case 'demos':
      return `<div class="doc-container"><header class="page-header"><div><h1 class="page-title">Demonstrations</h1></div></header><div class="prose-block"><pre>pnpm install\npnpm check\npnpm build\npnpm preview</pre></div></div>`;

    case 'decisions':
      return `<div class="doc-container"><header class="page-header"><div><h1 class="page-title">Decisions &amp; ADRs</h1></div></header><div class="data-table-wrap"><table class="data-table"><thead><tr><th>ADR</th><th>Title</th><th>Summary</th></tr></thead><tbody><tr><td class="mono">ADR-0001</td><td>Stack</td><td>Astro 5 + TypeScript + Mermaid + Cytoscape.js.</td></tr><tr><td class="mono">ADR-0002</td><td>Source of Truth</td><td>Git snapshots separated from manual overrides.</td></tr><tr><td class="mono">ADR-0003</td><td>Visibility Gate</td><td>BUILD_VISIBILITY=public omits private repos, lazy JSON, &amp; edges.</td></tr><tr><td class="mono">ADR-0004</td><td>Category Mapping</td><td>OSKA (10), eOzkahq incl. CodeAtlas (8), Independent (9).</td></tr><tr><td class="mono">ADR-0005</td><td>RBAC</td><td>inkesk superadmin + 4 equal team accounts.</td></tr><tr><td class="mono">ADR-0006</td><td>Chrome-Style Tabs &amp; Research Papers</td><td>Tab groups, drag sidebar, Mermaid diagrams, GFM Markdown reader, Research Paper per project.</td></tr><tr><td class="mono">ADR-0007</td><td>Lazy Per-Project JSON Architecture</td><td>Lightweight core index in HTML; full docs, sessions, and artifacts fetched on demand from /data/projects/&lt;id&gt;.json.</td></tr></tbody></table></div></div>`;

    case 'conventions':
      return `<div class="doc-container"><header class="page-header"><div><h1 class="page-title">Team Conventions</h1></div></header><div class="prose-block"><p>Private repos use the OSS Triage Skill; public repos additionally enforce AgentScan (<code>@unveil/identity</code>) guardrails.</p></div></div>`;

    case 'reference':
      return `<div class="doc-container doc-container--wide"><header class="page-header"><div><h1 class="page-title">Project Index (A–Z)</h1></div></header><div class="data-table-wrap"><table class="data-table"><thead><tr><th>Project</th><th>Category</th><th>Stage</th><th>Language</th><th>Docs</th><th>Chats</th><th>Score</th></tr></thead><tbody>${[...projects].sort((a, b) => a.name.localeCompare(b.name)).map((p) => `<tr><td><button type="button" class="link-btn" data-open-project-tab="${esc(p.id)}">${esc(p.name)}</button></td><td>${esc(p.categoryLabel.replace(' Projects', ''))}</td><td>${esc(p.stage)}</td><td class="mono">${esc(p.primaryLanguage !== 'Unknown' ? p.primaryLanguage : '—')}</td><td class="mono">${p.totalDocsDiscovered}</td><td class="mono">${p.chatCount}</td><td class="mono">${p.completenessScore}%</td></tr>`).join('')}</tbody></table></div></div>`;

    case 'glossary':
      return `<div class="doc-container"><header class="page-header"><div><h1 class="page-title">Evidence Labels &amp; Glossary</h1></div></header><div class="data-table-wrap"><table class="data-table"><thead><tr><th>Label</th><th>Meaning</th></tr></thead><tbody><tr><td>${evBadge('Verified')}</td><td>Confirmed in live repository artifacts.</td></tr><tr><td>${evBadge('Conversation-derived')}</td><td>Extracted from accessible Antigravity chats/artifacts.</td></tr><tr><td>${evBadge('Conflicting')}</td><td>Disagreement or duplicate repo flagged.</td></tr><tr><td>${evBadge('Stale')}</td><td>More than 60 days since last GitHub push.</td></tr><tr><td>${evBadge('Needs verification')}</td><td>Requires human maintainer verification.</td></tr></tbody></table></div></div>`;

    case 'about':
    default:
      return `<div class="doc-container"><header class="page-header"><div><h1 class="page-title">About OSKA Wiki</h1></div></header><div class="prose-block"><p>Self-hosted engineering documentation wiki with Chrome-style tabs, collapsible groups, lazy-loaded per-project dossiers, rendered GFM <code>*.md</code> docs, Mermaid diagrams, SVG charts, Research Papers, Connectors, and Resources.</p></div></div>`;
  }
}

export function renderInspector(
  bundle: IdeBundle,
  projects: IdeProject[],
  tab: IdeTab | null,
  allTabs: IdeTab[],
  closedCount: number,
  resourceItems: ResourceItem[] = [],
  tasksState?: TasksState,
  wikiPages: WikiPageMeta[] = []
): string {
  if (!tab) return `<div class="inspector-section"><div class="inspector-title">Inspector</div></div>`;
  const openTasksTotal = (tasksState?.items || []).filter((t) => !t.completed).length;

  if (tab.kind === 'project' && tab.projectId) {
    const p = projects.find((x) => x.id === tab.projectId);
    if (!p) return '';
    const relProjs = p.relatedIds.map((id) => projects.find((x) => x.id === id)).filter(Boolean) as IdeProject[];
    const linkedSkills = resourceItems.filter((it) => (it.linkedProjectIds || []).includes(p.id));
    const projOpenTasks = (tasksState?.items || []).filter((t) => !t.completed && t.projectId === p.id).length;
    const linkedPages = wikiPages.filter((pg) => (pg.linkedProjectIds || []).includes(p.id) || pg.projectId === p.id);
    return `
      <div class="inspector-section">
        <div class="inspector-title">Sections</div>
        <ul class="inspector-list">${PROJECT_SECTIONS.map((s) => `<li><button type="button" class="${(tab.projectSection || 'overview') === s.id ? 'is-active' : ''}" data-project-section="${s.id}" style="justify-content:space-between;"><span>${esc(s.label)}</span>${s.id === 'tasks' && projOpenTasks > 0 ? `<span class="inspector-badge mono">${projOpenTasks}</span>` : ''}</button></li>`).join('')}</ul>
      </div>
      <div class="inspector-section">
        <div class="inspector-title" style="display:flex;align-items:center;justify-content:space-between;">
          <span>Pages / Notes (${linkedPages.length})</span>
          <button type="button" class="link-btn" style="font-size:11px;text-transform:none;letter-spacing:0;" data-new-page-for="${esc(p.id)}">+ New</button>
        </div>
        ${linkedPages.length
          ? `<ul class="inspector-list">${linkedPages.map((pg) => `<li><button type="button" data-open-page-id="${esc(pg.id)}">${ICONS.fileText} <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(pg.title)}</span></button></li>`).join('')}</ul>`
          : `<p style="margin:0;font-size:11.5px;color:var(--text-muted);">No notes linked yet.</p>`}
      </div>
      ${linkedSkills.length ? `<div class="inspector-section">
        <div class="inspector-title" style="display:flex;align-items:center;justify-content:space-between;">
          <span>Linked Resources (${linkedSkills.length})</span>
          <button type="button" class="link-btn" style="font-size:11px;text-transform:none;letter-spacing:0;" data-open-resources-for="${esc(p.id)}">Manage →</button>
        </div>
        <ul class="inspector-list">${linkedSkills.map((sk) => `<li><a class="inspector-ext-link" href="${esc(sk.url)}" target="_blank" rel="noopener noreferrer" title="${esc(sk.description)}"><span>${sk.kind === 'paper' ? ICONS.paper : ICONS.bookmark} ${esc(sk.title)}</span>${ICONS.external}</a></li>`).join('')}</ul>
      </div>` : ''}
      <div class="inspector-section">
        <div class="inspector-title">Project Metadata</div>
        <dl class="inspector-kv">
          <dt>Group</dt><dd>${esc(p.categoryLabel)}</dd>
          <dt>Status</dt><dd>${esc(cap(p.status))}</dd>
          <dt>Stage</dt><dd>${esc(p.stage)}</dd>
          <dt>Health</dt><dd><span style="display:inline-flex;align-items:center;gap:5px;">${healthDot(p.health)} ${esc(cap(p.health))}</span></dd>
          <dt>Score</dt><dd class="mono">${p.completenessScore}%</dd>
          <dt>Scope</dt><dd class="mono">${esc(p.repoFullName)}</dd>
          <dt>Owner</dt><dd>${esc(p.owner)}</dd>
          <dt>Priority</dt><dd>${esc(p.priority)}</dd>
          <dt>Visibility</dt><dd>${esc(cap(p.visibility))}</dd>
          <dt>Language</dt><dd class="mono">${esc(p.primaryLanguage !== 'Unknown' ? p.primaryLanguage : '—')}</dd>
          <dt>Docs</dt><dd class="mono">${p.totalDocsDiscovered} *.md</dd>
          <dt>Chats</dt><dd class="mono">${p.chatCount} (${p.artifactCount} art)</dd>
          <dt>Last Push</dt><dd class="mono">${esc(p.pushedDate)}</dd>
          <dt>Verified</dt><dd class="mono">${esc(p.lastVerified)}</dd>
        </dl>
      </div>
      ${relProjs.length ? `<div class="inspector-section"><div class="inspector-title">Related Projects</div><ul class="inspector-list">${relProjs.map((rp) => `<li><button type="button" data-open-project-tab="${esc(rp.id)}">${ICONS.box} ${esc(rp.name)}</button></li>`).join('')}</ul></div>` : ''}`;
  }
  return `
    <div class="inspector-section"><div class="inspector-title">Quick Jump</div><ul class="inspector-list"><li><button type="button" data-open-kind="feed">${ICONS.feed} Activity Feed</button></li><li><button type="button" data-open-kind="tasks">${ICONS.checkSquare} Tasks (${openTasksTotal})</button></li><li><button type="button" data-open-kind="pages">${ICONS.fileText} Pages / Notes (${wikiPages.length})</button></li><li><button type="button" data-open-kind="resources">${ICONS.bookmark} Resources (${resourceItems.length})</button></li><li><button type="button" data-open-kind="home">${ICONS.home} Portfolio Home</button></li><li><button type="button" data-open-kind="graph">${ICONS.graph} Knowledge Graph</button></li><li><button type="button" data-open-kind="connectors">${ICONS.plug} Connectors</button></li></ul></div>
    <div class="inspector-section"><div class="inspector-title">Workspace State</div><dl class="inspector-kv"><dt>Scope</dt><dd class="mono">${esc(tab.scopeLevel)}</dd><dt>Tabs</dt><dd class="mono">${allTabs.length}</dd><dt>Open Tasks</dt><dd class="mono">${openTasksTotal}</dd><dt>Notes</dt><dd class="mono">${wikiPages.length}</dd><dt>Resources</dt><dd class="mono">${resourceItems.length}</dd><dt>Docs</dt><dd class="mono">${bundle.totalDocsDiscovered}</dd></dl></div>`;
}

import { ICONS } from './ide-icons';
import { esc } from './ide-renderers';
import type { IdeProject, ResourceItem, WikiPageMeta } from './ide-types';

export interface PagesUiState {
  search: string;
  groupFilter: string;    // '' | group name
  topicFilter: string;    // '' | topic
  projectFilter: string;  // '' | projectId
  activePageId: string;
  propsOpen: boolean;
  saveStatus: 'saved' | 'saving' | 'dirty' | 'local-only' | 'error';
}

function pageIcon(icon: string | undefined): string {
  switch (icon) {
    case 'book': return ICONS.book;
    case 'layers': return ICONS.layers;
    case 'flask': return ICONS.flask;
    case 'shield': return ICONS.shield;
    case 'star': return ICONS.star;
    default: return ICONS.fileText;
  }
}

export function renderNotionPagesView(
  pages: WikiPageMeta[],
  projects: IdeProject[],
  ui: PagesUiState,
  resources: ResourceItem[] = []
): string {
  const projById = new Map(projects.map((p) => [p.id, p]));
  const resById = new Map(resources.map((r) => [r.id, r]));
  const pageById = new Map(pages.map((p) => [p.id, p]));

  // Derive groups & topics across all notes
  const groupCounts = new Map<string, number>();
  const topicCounts = new Map<string, number>();
  for (const pg of pages) {
    const grp = pg.group || 'General';
    groupCounts.set(grp, (groupCounts.get(grp) || 0) + 1);
    for (const t of pg.topics || pg.tags || []) {
      topicCounts.set(t, (topicCounts.get(t) || 0) + 1);
    }
  }
  const allGroups = Array.from(new Set(['Playbooks', 'Architecture', 'Research Notes', 'Meeting Notes', 'Scratchpad', ...groupCounts.keys()]));
  const topTopics = Array.from(topicCounts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 18);

  const q = ui.search.trim().toLowerCase();
  const filtered = pages.filter((pg) => {
    if (ui.groupFilter && (pg.group || 'General') !== ui.groupFilter) return false;
    if (ui.topicFilter && !(pg.topics || pg.tags || []).includes(ui.topicFilter)) return false;
    if (ui.projectFilter && !(pg.linkedProjectIds || (pg.projectId ? [pg.projectId] : [])).includes(ui.projectFilter)) return false;
    if (q) {
      const pNames = (pg.linkedProjectIds || []).map((id) => projById.get(id)?.name || '').join(' ');
      if (!`${pg.title} ${pg.group || ''} ${pg.summary} ${(pg.topics || []).join(' ')} ${pNames}`.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  const pinned = filtered.filter((p) => p.pinned);
  const rest = filtered.filter((p) => !p.pinned);
  const activeMeta = pages.find((p) => p.id === ui.activePageId) || filtered[0] || pages[0] || null;

  // Linked entities + automatic Backlinks for activeMeta
  const activeProjIds = activeMeta ? (activeMeta.linkedProjectIds?.length ? activeMeta.linkedProjectIds : (activeMeta.projectId ? [activeMeta.projectId] : [])) : [];
  const activeProjs = activeProjIds.map((id) => projById.get(id)).filter(Boolean) as IdeProject[];
  const activeResIds = activeMeta?.linkedResourceIds || [];
  const activeResources = activeResIds.map((id) => resById.get(id)).filter(Boolean) as ResourceItem[];
  const activeNoteIds = activeMeta?.linkedPageIds || [];
  const activeLinkedNotes = activeNoteIds.map((id) => pageById.get(id)).filter(Boolean) as WikiPageMeta[];
  const backlinks = activeMeta
    ? pages.filter((other) => other.id !== activeMeta.id && (other.linkedPageIds || []).includes(activeMeta.id))
    : [];
  const backlinkedResources = activeMeta
    ? resources.filter((r) => (r.linkedPageIds || []).includes(activeMeta.id) && !activeResIds.includes(r.id))
    : [];

  const statusText =
    ui.saveStatus === 'saving' ? 'Saving…'
    : ui.saveStatus === 'dirty' ? 'Unsaved'
    : ui.saveStatus === 'local-only' ? 'Browser saved'
    : ui.saveStatus === 'error' ? 'Save failed'
    : 'Saved';

  return `
  <div class="doc-container doc-container--wide">
    <div class="pages-shell">
      <!-- Clean Borderless Syna/Notion Left Navigation Rail -->
      <aside class="pages-rail" aria-label="Pages and Notes navigation">
        <div class="pages-rail__top">
          <input type="search" class="ide-input" style="flex:1;height:30px;font-size:12.5px;" data-page-search placeholder="Find notes or topics…" value="${esc(ui.search)}" />
          <button type="button" class="ide-btn ide-btn--primary" style="height:30px;padding:0 10px;" data-page-new title="Create a new Page / Note">${ICONS.plus} New</button>
        </div>

        <!-- Groups / Folders -->
        <div class="res-rail__section">
          <div class="res-rail__title">
            <span>Groups</span>
            ${ui.groupFilter ? `<button type="button" class="link-btn" style="font-size:11px;" data-page-group-filter="">All</button>` : ''}
          </div>
          <button type="button" class="res-rail__btn ${!ui.groupFilter && !ui.topicFilter ? 'is-active' : ''}" data-page-group-filter="">
            <span class="res-rail__main">${ICONS.fileText}<span>All Notes</span></span>
            <span class="res-rail__count mono">${pages.length}</span>
          </button>
          ${Array.from(groupCounts.entries()).map(([grp, count]) => `<button type="button" class="res-rail__btn ${ui.groupFilter === grp ? 'is-active' : ''}" data-page-group-filter="${esc(grp)}">
            <span class="res-rail__main">${ICONS.folder}<span class="res-rail__label">${esc(grp)}</span></span>
            <span class="res-rail__count mono">${count}</span>
          </button>`).join('')}
        </div>

        <!-- Topics Filter -->
        ${topTopics.length ? `<div class="res-rail__section">
          <div class="res-rail__title">
            <span>Topics</span>
            ${ui.topicFilter ? `<button type="button" class="link-btn" style="font-size:11px;" data-page-topic-filter="">Clear</button>` : ''}
          </div>
          <div class="pages-topic-list">
            ${topTopics.map(([topic, count]) => `<button type="button" class="res-tag-mini ${ui.topicFilter === topic ? 'is-active' : ''}" data-page-topic-filter="${esc(topic)}">#${esc(topic)} <span>${count}</span></button>`).join('')}
          </div>
        </div>` : ''}

        <!-- Notes List -->
        <div class="res-rail__section">
          <div class="res-rail__title">Pages / Notes (${filtered.length})</div>
          ${pinned.map((pg) => `<button type="button" class="res-rail__btn ${activeMeta?.id === pg.id ? 'is-active' : ''}" data-page-select="${esc(pg.id)}">
            <span class="res-rail__main">${ICONS.pin}<span class="res-rail__label">${esc(pg.title)}</span></span>
          </button>`).join('')}
          ${rest.map((pg) => `<button type="button" class="res-rail__btn ${activeMeta?.id === pg.id ? 'is-active' : ''}" data-page-select="${esc(pg.id)}">
            <span class="res-rail__main">${pageIcon(pg.icon)}<span class="res-rail__label">${esc(pg.title)}</span></span>
          </button>`).join('')}
          ${filtered.length === 0 ? `<p style="margin:6px 8px;font-size:12px;color:var(--text-muted);">No matching notes.</p>` : ''}
        </div>
      </aside>

      <!-- Open-Canvas Syna/Notion Writing Surface (NO heavy outer box!) -->
      <div class="pages-canvas">
        ${activeMeta ? `
          <div class="pages-topbar">
            <div class="pages-topbar__left">
              <div class="scope-crumb" style="margin:0;">
                <button type="button" data-page-group-filter="${esc(activeMeta.group || 'General')}">${esc(activeMeta.group || 'General')}</button>
                <span>/</span>
                <span class="mono">${esc(activeMeta.id)}.md</span>
              </div>
              <span class="pages-status pages-status--${esc(ui.saveStatus)}" data-page-save-status>${esc(statusText)}</span>
            </div>
            <div class="pages-topbar__right">
              <button type="button" class="ide-btn ide-btn--ghost" data-page-toggle-props>${ICONS.sliders} ${ui.propsOpen ? 'Hide links' : 'Topics & Links'}</button>
              <button type="button" class="ide-btn ide-btn--ghost" data-page-toggle-lock="${esc(activeMeta.id)}" title="${activeMeta.locked ? 'Unlock page for editing' : 'Lock page (read-only)'}">${ICONS.shield} ${activeMeta.locked ? 'Locked' : 'Lock'}</button>
              <button type="button" class="ide-btn ide-btn--ghost" data-page-toggle-pin="${esc(activeMeta.id)}">${ICONS.pin} ${activeMeta.pinned ? 'Pinned' : 'Pin'}</button>
              <button type="button" class="ide-btn ide-btn--ghost" data-page-export-md="${esc(activeMeta.id)}" title="Download .md">${ICONS.download}</button>
              <button type="button" class="ide-btn ide-btn--primary" style="height:28px;" data-page-save-now="${esc(activeMeta.id)}">Save</button>
              <button type="button" class="ide-btn ide-btn--icon ide-btn--danger" data-page-delete="${esc(activeMeta.id)}" title="Delete note">${ICONS.trash}</button>
            </div>
          </div>

          <div class="pages-doc-header">
            <input type="text" class="pages-title-input" data-page-title-input value="${esc(activeMeta.title)}" placeholder="Untitled note" maxlength="140" aria-label="Note title" ${activeMeta.locked ? 'readonly' : ''} />

            <!-- Calm Inline Summary Chips (Group, Topics, Connected Projects & Papers) -->
            <div class="pages-inline-meta">
              <span class="pages-meta-chip">${ICONS.folder} ${esc(activeMeta.group || 'General')}</span>
              ${(activeMeta.topics || []).map((t) => `<button type="button" class="res-tag-mini" data-page-topic-filter="${esc(t)}">#${esc(t)}</button>`).join('')}
              ${activeProjs.map((p) => `<button type="button" class="res-proj-chip" data-open-project-tab="${esc(p.id)}"><span class="status-dot status-dot--${esc(p.health)}"></span><span>${esc(p.name)}</span><span class="res-proj-chip__arrow">↗</span></button>`).join('')}
              ${activeResources.map((r) => `<button type="button" class="res-conn-chip res-conn-chip--res" data-open-resource-item="${esc(r.id)}">${ICONS.bookmark}<span>${esc(r.title.slice(0, 30))}</span></button>`).join('')}
            </div>

            ${ui.propsOpen ? `<div class="pages-props">
              <div class="pages-prop-row">
                <span class="pages-prop-key">Group</span>
                <div class="pages-prop-val">
                  <select class="ide-select" data-page-group-select aria-label="Note group" style="min-width:160px;">
                    ${allGroups.map((g) => `<option value="${esc(g)}" ${(activeMeta.group || 'General') === g ? 'selected' : ''}>${esc(g)}</option>`).join('')}
                  </select>
                  <button type="button" class="ide-btn ide-btn--ghost" style="height:28px;font-size:12px;" data-page-custom-group>+ Custom group</button>
                  <select class="ide-select" data-page-vis-select aria-label="Visibility" style="min-width:120px;margin-left:auto;">
                    <option value="team" ${activeMeta.visibility === 'team' ? 'selected' : ''}>Team internal</option>
                    <option value="public" ${activeMeta.visibility === 'public' ? 'selected' : ''}>Public</option>
                  </select>
                </div>
              </div>
              <div class="pages-prop-row">
                <span class="pages-prop-key">Topics</span>
                <div class="pages-prop-val">
                  <input type="text" class="ide-input" style="height:28px;font-size:12px;flex:1;min-width:200px;" data-page-topics-input value="${esc((activeMeta.topics || []).join(', '))}" placeholder="architecture, rag, decision-theory, sprint…" aria-label="Note topics" />
                </div>
              </div>
              <div class="pages-prop-row">
                <span class="pages-prop-key">Connect Project</span>
                <div class="pages-prop-val">
                  <select class="ide-select" data-page-add-project style="min-width:200px;">
                    <option value="">+ Link an OSKA project…</option>
                    ${projects.filter((p) => !activeProjIds.includes(p.id)).map((p) => `<option value="${esc(p.id)}">${esc(p.name)} (${esc(p.categoryLabel)})</option>`).join('')}
                  </select>
                  ${activeProjs.map((p) => `<span class="pages-rem-chip">${esc(p.name)} <button type="button" data-page-rem-project="${esc(p.id)}" aria-label="Unlink ${esc(p.name)}">×</button></span>`).join('')}
                </div>
              </div>
              <div class="pages-prop-row">
                <span class="pages-prop-key">Connect Ref / Skill</span>
                <div class="pages-prop-val">
                  <select class="ide-select" data-page-add-resource style="min-width:200px;">
                    <option value="">+ Link a Research Paper or Skill…</option>
                    ${resources.filter((r) => !activeResIds.includes(r.id)).map((r) => `<option value="${esc(r.id)}">[${r.kind}] ${esc(r.title.slice(0, 48))}</option>`).join('')}
                  </select>
                  ${activeResources.map((r) => `<span class="pages-rem-chip">${esc(r.title.slice(0, 30))} <button type="button" data-page-rem-resource="${esc(r.id)}" aria-label="Unlink ${esc(r.title)}">×</button></span>`).join('')}
                </div>
              </div>
              <div class="pages-prop-row">
                <span class="pages-prop-key">Connect Note</span>
                <div class="pages-prop-val">
                  <select class="ide-select" data-page-add-note style="min-width:200px;">
                    <option value="">+ Link another Page / Note…</option>
                    ${pages.filter((other) => other.id !== activeMeta.id && !activeNoteIds.includes(other.id)).map((other) => `<option value="${esc(other.id)}">${esc(other.title.slice(0, 48))}</option>`).join('')}
                  </select>
                  ${activeLinkedNotes.map((n) => `<span class="pages-rem-chip">${esc(n.title.slice(0, 30))} <button type="button" data-page-rem-note="${esc(n.id)}" aria-label="Unlink ${esc(n.title)}">×</button></span>`).join('')}
                </div>
              </div>
            </div>` : ''}
          </div>

          <div class="notion-editor-host ${activeMeta.locked ? 'is-locked' : ''}" data-notion-editor-mount="${esc(activeMeta.id)}">
            <div style="padding:24px;color:var(--text-muted);font-size:13px;">Loading block editor…</div>
          </div>

          ${(activeLinkedNotes.length || backlinks.length || backlinkedResources.length) ? `<div class="pages-backlinks">
            <div class="pages-backlinks__title">Connected Notes &amp; Backlinks</div>
            <div class="pages-inline-meta">
              ${activeLinkedNotes.map((n) => `<button type="button" class="res-conn-chip res-conn-chip--note" data-page-select="${esc(n.id)}">${ICONS.fileText}<span>${esc(n.title)}</span></button>`).join('')}
              ${backlinks.map((b) => `<button type="button" class="res-conn-chip res-conn-chip--note" data-page-select="${esc(b.id)}" title="Referenced by ${esc(b.title)}">← ${esc(b.title)}</button>`).join('')}
              ${backlinkedResources.map((r) => `<button type="button" class="res-conn-chip res-conn-chip--res" data-open-resource-item="${esc(r.id)}">${ICONS.bookmark}<span>${esc(r.title.slice(0, 32))}</span></button>`).join('')}
            </div>
          </div>` : ''}
        ` : `<div class="notice-bar notice-bar--info">No notes yet. Click <strong>+ New</strong> to create your first Page / Note.</div>`}
      </div>
    </div>
  </div>`;
}

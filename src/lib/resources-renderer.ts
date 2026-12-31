import { ICONS } from './ide-icons';
import { esc } from './ide-renderers';
import type {
  IdeProject,
  ResourceCategory,
  ResourceGroup,
  ResourceItem,
  ResourceKind,
  ResourcesLibraryState,
  WikiPageMeta,
} from './ide-types';

export interface ResourcesUiState {
  search: string;
  activeCategory: string; // '__all__' | '__starred__' | categoryId
  activeGroup: string;    // '__all__' | groupId
  kindFilter: string;     // '' | ResourceKind
  tagFilter: string;      // '' | tag
  projectFilter: string;  // '' | projectId
  focusItemId: string;    // '' | resourceId (jumped from cross-link)
  sortBy: 'starred' | 'recent' | 'alpha' | 'stars';
  viewMode: 'cards' | 'list';
}

function formatStars(n?: number): string {
  if (!n || n <= 0) return '';
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k`;
  return String(n);
}

function kindMeta(kind: ResourceKind): { label: string; tone: string } {
  switch (kind) {
    case 'skill': return { label: 'Skill', tone: 'purple' };
    case 'paper': return { label: 'Paper Ref', tone: 'amber' };
    case 'repo': return { label: 'Repo', tone: 'accent' };
    case 'spec': return { label: 'Spec', tone: 'ok' };
    case 'design': return { label: 'Design', tone: 'purple' };
    case 'dataset': return { label: 'Dataset', tone: 'ok' };
    case 'demo': return { label: 'Demo', tone: 'accent' };
    default: return { label: 'Link', tone: 'muted' };
  }
}

export function renderAdvancedResourcesView(
  lib: ResourcesLibraryState,
  projects: IdeProject[],
  ui: ResourcesUiState,
  wikiPages: WikiPageMeta[] = []
): string {
  const projById = new Map(projects.map((p) => [p.id, p]));
  const pageById = new Map(wikiPages.map((pg) => [pg.id, pg]));
  const catById = new Map((lib.categories || []).map((c) => [c.id, c]));
  const grpById = new Map(lib.groups.map((g) => [g.id, g]));
  const itemById = new Map(lib.items.map((it) => [it.id, it]));

  // Also compute reverse/bidirectional resource links so connecting A -> B shows up on B too!
  const reverseRelated = new Map<string, Set<string>>();
  for (const it of lib.items) {
    for (const target of it.relatedResourceIds || []) {
      if (!reverseRelated.has(target)) reverseRelated.set(target, new Set());
      reverseRelated.get(target)!.add(it.id);
    }
  }
  const reversePages = new Map<string, Set<string>>();
  for (const pg of wikiPages) {
    for (const rid of pg.linkedResourceIds || []) {
      if (!reversePages.has(rid)) reversePages.set(rid, new Set());
      reversePages.get(rid)!.add(pg.id);
    }
  }

  // Filter groups visible in rail based on activeCategory
  const visibleGroups = ui.activeCategory.startsWith('__')
    ? lib.groups
    : lib.groups.filter((g) => g.categoryId === ui.activeCategory);

  // Count linked projects & popular usage tags across active category scope
  const scopedForCounts = ui.activeCategory === '__starred__'
    ? lib.items.filter((i) => i.starred)
    : !ui.activeCategory.startsWith('__')
      ? lib.items.filter((i) => i.categoryId === ui.activeCategory)
      : lib.items;

  const projCounts = new Map<string, number>();
  const tagCounts = new Map<string, number>();
  for (const it of scopedForCounts) {
    for (const pid of it.linkedProjectIds || []) {
      if (projById.has(pid)) projCounts.set(pid, (projCounts.get(pid) || 0) + 1);
    }
    for (const t of it.tags || []) {
      tagCounts.set(t, (tagCounts.get(t) || 0) + 1);
    }
  }
  const linkedProjectsRanked = Array.from(projCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([pid, count]) => ({ proj: projById.get(pid)!, count }));
  const topTags = Array.from(tagCounts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 16);

  const q = ui.search.trim().toLowerCase();
  const filtered = lib.items
    .filter((it) => {
      if (ui.focusItemId && it.id !== ui.focusItemId) return false;
      if (!ui.focusItemId) {
        if (ui.activeCategory === '__starred__' && !it.starred) return false;
        if (!ui.activeCategory.startsWith('__') && it.categoryId !== ui.activeCategory) return false;
        if (!ui.activeGroup.startsWith('__') && it.groupId !== ui.activeGroup) return false;
      }
      if (ui.kindFilter && it.kind !== ui.kindFilter) return false;
      if (ui.tagFilter && !(it.tags || []).includes(ui.tagFilter)) return false;
      if (ui.projectFilter && !(it.linkedProjectIds || []).includes(ui.projectFilter)) return false;
      if (q) {
        const projNames = (it.linkedProjectIds || []).map((pid) => projById.get(pid)?.name || pid).join(' ');
        const hay = `${it.title} ${it.authors || ''} ${it.venue || ''} ${it.year || ''} ${it.description} ${it.usageNote || ''} ${(it.tags || []).join(' ')} ${projNames} ${grpById.get(it.groupId)?.name || ''} ${catById.get(it.categoryId)?.name || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (ui.sortBy === 'alpha') return a.title.localeCompare(b.title);
      if (ui.sortBy === 'stars') return (b.starsCount || 0) - (a.starsCount || 0);
      if (ui.sortBy === 'recent') return String(b.addedAt).localeCompare(String(a.addedAt));
      if (Boolean(b.starred) !== Boolean(a.starred)) return b.starred ? 1 : -1;
      return (b.starsCount || 0) - (a.starsCount || 0) || a.title.localeCompare(b.title);
    });

  const activeCatObj = !ui.activeCategory.startsWith('__') ? catById.get(ui.activeCategory) : null;
  const activeGroupObj = !ui.activeGroup.startsWith('__') ? grpById.get(ui.activeGroup) : null;
  const starredCount = lib.items.filter((i) => i.starred).length;

  const renderConnections = (it: ResourceItem) => {
    const linkedProjs = (it.linkedProjectIds || []).map((pid) => projById.get(pid)).filter(Boolean) as IdeProject[];
    const pageIdSet = new Set([...(it.linkedPageIds || []), ...(reversePages.get(it.id) || [])]);
    const linkedPages = Array.from(pageIdSet).map((id) => pageById.get(id)).filter(Boolean) as WikiPageMeta[];
    const relIdSet = new Set([...(it.relatedResourceIds || []), ...(reverseRelated.get(it.id) || [])]);
    const linkedResources = Array.from(relIdSet).map((id) => itemById.get(id)).filter(Boolean) as ResourceItem[];

    if (!linkedProjs.length && !linkedPages.length && !linkedResources.length) return '';
    return `<div class="res-connectors">
      ${linkedProjs.map((p) => `<button type="button" class="res-proj-chip" data-open-project-tab="${esc(p.id)}" title="Open ${esc(p.name)} in OSKA Wiki">
        <span class="status-dot status-dot--${esc(p.health)}" aria-hidden="true"></span>
        <span>${esc(p.name)}</span>
        <span class="res-proj-chip__arrow" aria-hidden="true">↗</span>
      </button>`).join('')}
      ${linkedPages.map((pg) => `<button type="button" class="res-conn-chip res-conn-chip--note" data-open-page-id="${esc(pg.id)}" title="Open note: ${esc(pg.title)}">
        ${ICONS.fileText}<span>${esc(pg.title.slice(0, 32))}</span>
      </button>`).join('')}
      ${linkedResources.map((rr) => `<button type="button" class="res-conn-chip res-conn-chip--res" data-res-focus-item="${esc(rr.id)}" title="Jump to connected resource: ${esc(rr.title)}">
        ${ICONS.bookmark}<span>${esc(rr.title.slice(0, 30))}</span>
      </button>`).join('')}
    </div>`;
  };

  return `
  <div class="doc-container doc-container--wide">
    <div class="scope-crumb"><button type="button" data-open-kind="feed">Global</button><span>/</span><span>Resources</span>${activeCatObj ? `<span>/</span><span>${esc(activeCatObj.name)}</span>` : ''}</div>
    <header class="page-header">
      <div class="page-header__copy">
        <h1 class="page-title">Resources</h1>
        <p class="page-subtitle">Structured library across <strong>Skills</strong>, <strong>Research Papers &amp; Refs</strong>, <strong>Tools &amp; Repos</strong>, <strong>Specs</strong>, and custom categories — cross-connected directly to projects, notes, and other references.</p>
      </div>
      <div class="page-actions">
        <button type="button" class="ide-btn ide-btn--bordered" data-res-open-stars>${ICONS.star} GitHub Stars</button>
        <button type="button" class="ide-btn ide-btn--bordered" data-res-new-paper>${ICONS.paper} + Paper Ref</button>
        <button type="button" class="ide-btn ide-btn--primary" data-res-new-item>${ICONS.plus} Add Resource</button>
      </div>
    </header>

    <!-- Top Resource Categories Strip (Skills is one category alongside Research Papers, Tools, Specs, Custom) -->
    <div class="res-cat-bar" role="tablist" aria-label="Resource categories">
      <button type="button" class="res-cat-tab ${ui.activeCategory === '__all__' && !ui.focusItemId ? 'is-active' : ''}" data-res-cat="__all__">
        <span>All</span><span class="res-cat-tab__n mono">${lib.items.length}</span>
      </button>
      <button type="button" class="res-cat-tab ${ui.activeCategory === '__starred__' ? 'is-active' : ''}" data-res-cat="__starred__">
        ${ICONS.starFilled}<span>Starred</span><span class="res-cat-tab__n mono">${starredCount}</span>
      </button>
      ${(lib.categories || []).map((c: ResourceCategory) => {
        const cnt = lib.items.filter((i) => i.categoryId === c.id).length;
        return `<span class="res-cat-tab-wrap">
          <button type="button" class="res-cat-tab ${ui.activeCategory === c.id ? 'is-active' : ''}" data-res-cat="${esc(c.id)}">
            <span class="res-color-dot" style="background:var(--grp-${esc(c.color)});"></span>
            <span>${esc(c.name)}</span>
            <span class="res-cat-tab__n mono">${cnt}</span>
          </button>
          <button type="button" class="res-cat-tab__edit" data-res-edit-cat="${esc(c.id)}" title="Edit ${esc(c.name)} category">${ICONS.edit}</button>
        </span>`;
      }).join('')}
      <button type="button" class="res-cat-tab res-cat-tab--add" data-res-new-cat title="Create new resource category">${ICONS.plus} Category</button>
    </div>

    <div class="res-layout">
      <!-- Clean De-Boxified Left Rail -->
      <aside class="res-rail" aria-label="Groups and connected projects">
        <div class="res-rail__section">
          <div class="res-rail__title">
            <span>Groups (${visibleGroups.length})</span>
            <button type="button" class="res-rail__add" data-res-new-group title="New collection group">${ICONS.plus}</button>
          </div>
          <button type="button" class="res-rail__btn ${ui.activeGroup === '__all__' ? 'is-active' : ''}" data-res-group="__all__">
            <span class="res-rail__main"><span>All in ${esc(activeCatObj ? activeCatObj.name : 'Library')}</span></span>
            <span class="res-rail__count mono">${scopedForCounts.length}</span>
          </button>
          ${visibleGroups.map((g: ResourceGroup) => {
            const count = scopedForCounts.filter((i) => i.groupId === g.id).length;
            return `<div class="res-rail__row">
              <button type="button" class="res-rail__btn ${ui.activeGroup === g.id ? 'is-active' : ''}" data-res-group="${esc(g.id)}">
                <span class="res-rail__main">
                  <span class="res-color-dot" style="background:var(--grp-${esc(g.color)});" aria-hidden="true"></span>
                  <span class="res-rail__label">${esc(g.name)}</span>
                </span>
                <span class="res-rail__count mono">${count}</span>
              </button>
              <button type="button" class="res-rail__edit" data-res-edit-group="${esc(g.id)}" title="Edit ${esc(g.name)}">${ICONS.edit}</button>
            </div>`;
          }).join('')}
        </div>

        ${linkedProjectsRanked.length ? `<div class="res-rail__section">
          <div class="res-rail__title">
            <span>Connected Projects</span>
            ${ui.projectFilter ? `<button type="button" class="link-btn" style="font-size:11px;" data-res-project="">Clear</button>` : ''}
          </div>
          ${linkedProjectsRanked.map(({ proj, count }) => `<button type="button" class="res-rail__btn ${ui.projectFilter === proj.id ? 'is-active' : ''}" data-res-project="${esc(proj.id)}">
            <span class="res-rail__main">
              <span class="status-dot status-dot--${esc(proj.health)}" aria-hidden="true"></span>
              <span class="res-rail__label">${esc(proj.name)}</span>
            </span>
            <span class="res-rail__count mono">${count}</span>
          </button>`).join('')}
        </div>` : ''}
      </aside>

      <!-- Main Resources Stream / Grid -->
      <div class="res-main">
        ${ui.focusItemId && itemById.has(ui.focusItemId) ? `<div class="res-banner">
          <div class="res-banner__main">
            <strong>Focused resource: ${esc(itemById.get(ui.focusItemId)!.title)}</strong>
          </div>
          <button type="button" class="ide-btn ide-btn--bordered" data-res-focus-item="">Show all resources</button>
        </div>` : ''}

        ${activeCatObj && !activeGroupObj && !ui.focusItemId ? `<div class="res-context-line">
          <span><strong>${esc(activeCatObj.name)}</strong>${activeCatObj.description ? ` — ${esc(activeCatObj.description)}` : ''}</span>
          <button type="button" class="link-btn" style="font-size:12px;" data-res-edit-cat="${esc(activeCatObj.id)}">Edit category</button>
        </div>` : ''}

        ${activeGroupObj && !ui.focusItemId ? `<div class="res-context-line">
          <span><strong>${esc(activeGroupObj.name)}</strong>${activeGroupObj.description ? ` — ${esc(activeGroupObj.description)}` : ''}</span>
          <button type="button" class="link-btn" style="font-size:12px;" data-res-edit-group="${esc(activeGroupObj.id)}">Edit group</button>
        </div>` : ''}

        ${ui.projectFilter && projById.has(ui.projectFilter) ? `<div class="res-context-line">
          <span>Resources connected to <strong>${esc(projById.get(ui.projectFilter)!.name)}</strong> (${filtered.length})</span>
          <span style="display:inline-flex;gap:10px;">
            <button type="button" class="link-btn" style="font-size:12px;" data-open-project-tab="${esc(ui.projectFilter)}">Open project →</button>
            <button type="button" class="link-btn" style="font-size:12px;" data-res-project="">Clear</button>
          </span>
        </div>` : ''}

        <div class="res-toolbar">
          <input type="search" class="ide-input" style="flex:1;min-width:200px;height:32px;" data-res-search placeholder="Search title, authors, citation, tags, or linked projects…" value="${esc(ui.search)}" />
          <select class="ide-select" data-res-kind aria-label="Filter by type">
            <option value="">All types</option>
            ${(['skill', 'paper', 'repo', 'spec', 'design', 'dataset', 'demo', 'link'] as ResourceKind[]).map((k) => `<option value="${k}" ${ui.kindFilter === k ? 'selected' : ''}>${kindMeta(k).label}</option>`).join('')}
          </select>
          <select class="ide-select" data-res-sort aria-label="Sort resources">
            <option value="starred" ${ui.sortBy === 'starred' ? 'selected' : ''}>Starred first</option>
            <option value="stars" ${ui.sortBy === 'stars' ? 'selected' : ''}>Most GitHub stars</option>
            <option value="recent" ${ui.sortBy === 'recent' ? 'selected' : ''}>Recently added</option>
            <option value="alpha" ${ui.sortBy === 'alpha' ? 'selected' : ''}>A–Z</option>
          </select>
          <div class="segmented-tabs" role="group" aria-label="View layout">
            <button type="button" class="${ui.viewMode === 'list' ? 'is-active' : ''}" data-res-view="list" title="Clean list">${ICONS.list}</button>
            <button type="button" class="${ui.viewMode === 'cards' ? 'is-active' : ''}" data-res-view="cards" title="Card grid">${ICONS.grid}</button>
          </div>
        </div>

        ${topTags.length ? `<div class="res-tag-cloud" aria-label="Filter by topic or tag">
          ${ui.tagFilter ? `<button type="button" class="res-tag-pill is-clear" data-res-tag="">× #${esc(ui.tagFilter)}</button>` : ''}
          ${topTags.map(([tag, count]) => `<button type="button" class="res-tag-pill ${ui.tagFilter === tag ? 'is-active' : ''}" data-res-tag="${esc(tag)}">#${esc(tag)} <span>${count}</span></button>`).join('')}
        </div>` : ''}

        ${filtered.length === 0
          ? `<div class="notice-bar notice-bar--info">No resources match this view. Click <strong>+ Add Resource</strong>, <strong>+ Paper Ref</strong>, or <strong>GitHub Stars</strong> to add items.</div>`
          : ui.viewMode === 'list'
            ? `<div class="res-flat-list">
                ${filtered.map((it) => {
                  const km = kindMeta(it.kind);
                  const cat = catById.get(it.categoryId);
                  const isPaper = it.kind === 'paper' || it.categoryId === 'papers';
                  return `<article class="res-flat-row">
                    <div class="res-flat-row__head">
                      <button type="button" class="res-star-btn ${it.starred ? 'is-starred' : ''}" data-res-toggle-star="${esc(it.id)}" aria-label="Toggle favorite">${it.starred ? ICONS.starFilled : ICONS.star}</button>
                      <span class="feed-pill feed-pill--${km.tone}">${km.label}</span>
                      <a class="res-card__title" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer"><span>${esc(it.title)}</span>${ICONS.external}</a>
                      ${it.starsCount ? `<span class="res-gh-stars mono">★ ${formatStars(it.starsCount)}</span>` : ''}
                      <span class="res-flat-row__right">
                        ${cat ? `<button type="button" class="res-grp-chip" data-res-cat="${esc(cat.id)}"><span class="res-color-dot" style="background:var(--grp-${esc(cat.color)});"></span>${esc(cat.name)}</button>` : ''}
                        <button type="button" class="ide-btn ide-btn--icon" data-res-edit-item="${esc(it.id)}" title="Edit &amp; connections">${ICONS.edit}</button>
                        <button type="button" class="ide-btn ide-btn--icon ide-btn--danger" data-res-del-item="${esc(it.id)}" title="Remove">${ICONS.trash}</button>
                      </span>
                    </div>
                    ${(it.authors || it.year || it.venue) ? `<div class="res-citation-meta">${esc([it.authors, it.year, it.venue].filter(Boolean).join(' · '))}</div>` : ''}
                    <p class="res-card__desc">${esc(it.description || it.url)}</p>
                    ${it.usageNote ? `<div class="res-usage">
                      <code class="res-usage__code">${esc(it.usageNote)}</code>
                      <button type="button" class="res-usage__copy" data-res-copy-usage="${esc(it.usageNote)}" title="${isPaper ? 'Copy citation' : 'Copy usage command'}">${ICONS.copy}</button>
                    </div>` : ''}
                    <div class="res-flat-row__foot">
                      ${(it.tags || []).length ? `<div class="res-tags-inline">${it.tags.map((t) => `<button type="button" class="res-tag-mini ${ui.tagFilter === t ? 'is-active' : ''}" data-res-tag="${esc(t)}">#${esc(t)}</button>`).join('')}</div>` : ''}
                      ${renderConnections(it)}
                    </div>
                  </article>`;
                }).join('')}
              </div>`
            : `<div class="res-grid">
                ${filtered.map((it) => {
                  const km = kindMeta(it.kind);
                  const grp = grpById.get(it.groupId);
                  const isPaper = it.kind === 'paper' || it.categoryId === 'papers';
                  return `<article class="res-card">
                    <div class="res-card__head">
                      <div class="res-card__head-left">
                        <button type="button" class="res-star-btn ${it.starred ? 'is-starred' : ''}" data-res-toggle-star="${esc(it.id)}" aria-label="${it.starred ? 'Unstar' : 'Star'} ${esc(it.title)}">${it.starred ? ICONS.starFilled : ICONS.star}</button>
                        <span class="feed-pill feed-pill--${km.tone}">${km.label}</span>
                        ${it.starsCount ? `<span class="res-gh-stars mono">★ ${formatStars(it.starsCount)}</span>` : ''}
                      </div>
                      <div class="res-card__actions">
                        ${grp ? `<button type="button" class="res-grp-chip" data-res-group="${esc(grp.id)}"><span class="res-color-dot" style="background:var(--grp-${esc(grp.color)});"></span>${esc(grp.name)}</button>` : ''}
                        <button type="button" class="ide-btn ide-btn--icon" data-res-edit-item="${esc(it.id)}" title="Edit &amp; connections">${ICONS.edit}</button>
                        <button type="button" class="ide-btn ide-btn--icon ide-btn--danger" data-res-del-item="${esc(it.id)}" title="Remove">${ICONS.trash}</button>
                      </div>
                    </div>

                    <a class="res-card__title" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">
                      <span>${esc(it.title)}</span>
                      ${ICONS.external}
                    </a>
                    ${(it.authors || it.year || it.venue) ? `<div class="res-citation-meta">${esc([it.authors, it.year, it.venue].filter(Boolean).join(' · '))}</div>` : ''}
                    <p class="res-card__desc">${esc(it.description || it.url)}</p>

                    ${it.usageNote ? `<div class="res-usage">
                      <code class="res-usage__code">${esc(it.usageNote)}</code>
                      <button type="button" class="res-usage__copy" data-res-copy-usage="${esc(it.usageNote)}" title="${isPaper ? 'Copy citation' : 'Copy usage command'}">${ICONS.copy}</button>
                    </div>` : ''}

                    ${(it.tags || []).length ? `<div class="res-tags-inline">
                      ${it.tags.map((t) => `<button type="button" class="res-tag-mini ${ui.tagFilter === t ? 'is-active' : ''}" data-res-tag="${esc(t)}">#${esc(t)}</button>`).join('')}
                    </div>` : ''}

                    ${renderConnections(it)}
                  </article>`;
                }).join('')}
              </div>`}
      </div>
    </div>
  </div>`;
}

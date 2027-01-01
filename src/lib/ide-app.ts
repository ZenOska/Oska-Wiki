import cytoscape from 'cytoscape';
import mermaid from 'mermaid';
import { closeActiveSelect, enhanceSelects, syncCustomSelect } from './custom-select';
import { renderFeedView, type FeedUiState } from './feed-renderer';
import { ICONS } from './ide-icons';
import { mountNotionEditor, type MountedNotionEditor } from './notion-editor';
import { renderNotionPagesView, type PagesUiState } from './pages-renderer';
import { buildPaperMarkdownExport, printPublicationPaper } from './paper-print';
import { renderAdvancedResourcesView, type ResourcesUiState } from './resources-renderer';
import { renderQuickTasksDrawerHtml, renderTasksHubView, todayIso, type TasksUiState } from './tasks-renderer';
import { renderSafeMarkdown } from './workspace-markdown';
import {
  esc,
  groupDisplayText,
  renderCategoryView,
  renderConnectorsView,
  renderHomeView,
  renderInspector as buildInspectorHtml,
  renderProjectView,
  renderStaticView,
  resolveActivePaper,
} from './ide-renderers';
import {
  DEFAULT_CONNECTORS,
  DEFAULT_RESOURCES,
  type FeedPayload,
  type GitHubStarEntry,
  type GroupIconKey,
  type IdeBundle,
  type IdePersistedState,
  type IdeProject,
  type IdeProjectDetailPayload,
  type IdeProjectPapersState,
  type IdeResource,
  type IdeTab,
  type IdeTabGroup,
  type IdeTabKind,
  type ProjectCategory,
  type ProjectSection,
  type ResourceCategory,
  type ResourceGroup,
  type ResourceItem,
  type ResourceKind,
  type ResourcesLibraryState,
  type SidebarGroup,
  type TabGroupColor,
  type TaskItem,
  type TaskList,
  type TaskPriority,
  type TasksState,
  type TaxonomyState,
  type WikiPageMeta,
} from './ide-types';

const STORAGE_KEY = 'oska-wiki-workspace-v5';
const LEGACY_STORAGE_KEYS = ['oska-wiki-workspace-v4', 'oska-wiki-workspace-v3'];
const GH_TOKEN_SESSION_KEY = 'oska-wiki-gh-token';
const GH_USER_SESSION_KEY = 'oska-wiki-gh-user';
const GROUP_COLORS: TabGroupColor[] = ['blue', 'purple', 'green', 'amber', 'red', 'gray'];

function groupIcon(icon: GroupIconKey | string | undefined): string {
  switch (icon) {
    case 'star': return ICONS.star;
    case 'layers': return ICONS.layers;
    case 'play': return ICONS.play;
    case 'box': return ICONS.box;
    case 'flask': return ICONS.flask;
    case 'shield': return ICONS.shield;
    case 'bookmark': return ICONS.bookmark;
    default: return ICONS.folder;
  }
}

function slugifyGroupId(label: string, existingIds: Set<string>): string {
  const base = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'group';
  let id = base;
  let i = 2;
  while (existingIds.has(id)) {
    id = `${base.slice(0, 34)}-${i++}`;
  }
  return id;
}

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function safeUrl(raw: string): string | null {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch {
    return null;
  }
}

function tabIcon(kind: IdeTabKind): string {
  switch (kind) {
    case 'feed': return ICONS.feed;
    case 'home': return ICONS.home;
    case 'tasks': return ICONS.checkSquare;
    case 'pages': return ICONS.fileText;
    case 'category': return ICONS.folder;
    case 'project': return ICONS.box;
    case 'handoff-rollup': return ICONS.activity;
    case 'graph': return ICONS.graph;
    case 'research-report': return ICONS.flask;
    case 'candidates': return ICONS.list;
    case 'connectors': return ICONS.plug;
    case 'resources': return ICONS.bookmark;
    case 'demos': return ICONS.play;
    case 'decisions': return ICONS.decision;
    case 'operations': return ICONS.shield;
    case 'conventions': return ICONS.book;
    case 'reference': return ICONS.list;
    case 'glossary': return ICONS.book;
    case 'about': return ICONS.info;
  }
}

function defaultFeedTab(): IdeTab {
  return { id: 'feed', kind: 'feed', title: 'Feed', pinned: true, url: '/feed/', scopeLevel: 'Global', scrollTop: 0 };
}

function defaultHomeTab(): IdeTab {
  return { id: 'home', kind: 'home', title: 'Home', pinned: false, url: '/home/', scopeLevel: 'Global', scrollTop: 0 };
}

const FALLBACK_RES_CATEGORIES: ResourceCategory[] = [
  { id: 'skills', name: 'Skills', description: 'Agent skills, UI/UX craft, security workflows, and prompts.', icon: 'star', color: 'purple' },
  { id: 'papers', name: 'Research Papers & Refs', description: 'Academic papers, arXiv preprints, technical reports, and citations.', icon: 'flask', color: 'amber' },
  { id: 'repos', name: 'Tools & Repos', description: 'Open-source repositories, SDKs, libraries, and utilities.', icon: 'box', color: 'blue' },
  { id: 'specs', name: 'Specs & Guides', description: 'Official documentation, standards, RFCs, and governance guides.', icon: 'bookmark', color: 'green' },
  { id: 'datasets', name: 'Datasets & Media', description: 'Benchmarks, evaluation datasets, demos, and visual assets.', icon: 'layers', color: 'gray' },
];

function inferResCategoryId(kind: string, groupId = ''): string {
  if (kind === 'skill') return 'skills';
  if (kind === 'paper') return 'papers';
  if (kind === 'spec') return 'specs';
  if (kind === 'dataset' || kind === 'demo' || kind === 'design') return 'datasets';
  if (groupId.includes('paper')) return 'papers';
  if (groupId.includes('skill') || groupId.includes('anti-slop')) return 'skills';
  if (groupId.includes('spec')) return 'specs';
  return 'repos';
}

function buildDefaultResources(bundle: IdeBundle): ResourcesLibraryState {
  if (bundle.defaultResources && Array.isArray(bundle.defaultResources.groups) && bundle.defaultResources.groups.length > 0) {
    const categories = Array.isArray(bundle.defaultResources.categories) && bundle.defaultResources.categories.length > 0
      ? bundle.defaultResources.categories.map((c) => ({ ...c }))
      : FALLBACK_RES_CATEGORIES.map((c) => ({ ...c }));
    return {
      version: 2,
      categories,
      groups: bundle.defaultResources.groups.map((g) => ({
        id: g.id,
        name: g.name,
        categoryId: g.categoryId || inferResCategoryId('', g.id),
        description: g.description || '',
        icon: g.icon || 'bookmark',
        color: g.color || 'blue',
      })),
      items: (bundle.defaultResources.items || []).map((it) => ({
        ...it,
        categoryId: it.categoryId || inferResCategoryId(it.kind, it.groupId),
        tags: [...(it.tags || [])],
        linkedProjectIds: [...(it.linkedProjectIds || [])],
        linkedPageIds: [...(it.linkedPageIds || [])],
        relatedResourceIds: [...(it.relatedResourceIds || [])],
      })),
    };
  }
  return {
    version: 2,
    categories: FALLBACK_RES_CATEGORIES.map((c) => ({ ...c })),
    groups: [{ id: 'general', name: 'General', categoryId: 'specs', description: 'Saved tools, links, and specs', icon: 'bookmark', color: 'blue' }],
    items: DEFAULT_RESOURCES.map((r) => ({
      id: r.id,
      title: r.title,
      url: r.url,
      kind: r.kind,
      categoryId: inferResCategoryId(r.kind),
      groupId: 'general',
      description: r.note,
      usageNote: '',
      tags: [],
      linkedProjectIds: r.scope && r.scope !== 'global' ? [r.scope] : [],
      linkedPageIds: [],
      relatedResourceIds: [],
      starred: false,
      addedAt: r.addedAt,
    })),
  };
}

function normalizeResources(
  raw: Partial<ResourcesLibraryState> | null | undefined,
  bundle: IdeBundle,
  legacyResources?: IdeResource[]
): ResourcesLibraryState {
  const fallback = buildDefaultResources(bundle);
  const validProjectIds = new Set(bundle.projects.map((p) => p.id));
  if (!raw || !Array.isArray(raw.groups) || raw.groups.length === 0) {
    const out = fallback;
    if (Array.isArray(legacyResources) && legacyResources.length > 0) {
      const seenUrls = new Set(out.items.map((i) => i.url.toLowerCase()));
      const fallbackGrp = out.groups[out.groups.length - 1]?.id || 'general';
      for (const lr of legacyResources) {
        if (!lr?.url || seenUrls.has(lr.url.toLowerCase())) continue;
        seenUrls.add(lr.url.toLowerCase());
        out.items.push({
          id: lr.id || uid('res'),
          title: lr.title || lr.url,
          url: lr.url,
          kind: lr.kind || 'link',
          categoryId: inferResCategoryId(lr.kind || 'link'),
          groupId: fallbackGrp,
          description: lr.note || '',
          usageNote: '',
          tags: [],
          linkedProjectIds: lr.scope && validProjectIds.has(lr.scope) ? [lr.scope] : [],
          linkedPageIds: [],
          relatedResourceIds: [],
          starred: false,
          addedAt: lr.addedAt || new Date().toISOString().slice(0, 10),
        });
      }
    }
    return out;
  }

  const rawCats = Array.isArray(raw.categories) && raw.categories.length > 0 ? raw.categories : fallback.categories;
  const seenCats = new Set<string>();
  const categories: ResourceCategory[] = [];
  for (const c of rawCats) {
    if (!c || !String(c.name || '').trim()) continue;
    const id = seenCats.has(c.id) || !c.id ? slugifyGroupId(String(c.name), seenCats) : c.id;
    seenCats.add(id);
    categories.push({
      id,
      name: String(c.name).trim().slice(0, 60),
      description: String(c.description || '').trim().slice(0, 220),
      icon: (c.icon || 'bookmark') as GroupIconKey,
      color: (GROUP_COLORS.includes(c.color as TabGroupColor) ? c.color : 'blue') as TabGroupColor,
    });
  }
  if (categories.length === 0) categories.push(...fallback.categories);
  const catIds = new Set(categories.map((c) => c.id));

  const seenGroups = new Set<string>();
  const groups: ResourceGroup[] = [];
  for (const g of raw.groups) {
    if (!g || !String(g.name || '').trim()) continue;
    const id = seenGroups.has(g.id) || !g.id ? slugifyGroupId(String(g.name), seenGroups) : g.id;
    seenGroups.add(id);
    const inferred = inferResCategoryId('', id);
    groups.push({
      id,
      name: String(g.name).trim().slice(0, 60),
      categoryId: catIds.has(g.categoryId) ? g.categoryId : (catIds.has(inferred) ? inferred : categories[0].id),
      description: String(g.description || '').trim().slice(0, 220),
      icon: (g.icon || 'bookmark') as GroupIconKey,
      color: (GROUP_COLORS.includes(g.color as TabGroupColor) ? g.color : 'blue') as TabGroupColor,
    });
  }
  if (groups.length === 0) return fallback;

  const groupMap = new Map(groups.map((g) => [g.id, g]));
  const seenItems = new Set<string>();
  const items: ResourceItem[] = [];
  for (const it of Array.isArray(raw.items) ? raw.items : []) {
    if (!it || !it.title || !it.url) continue;
    const id = seenItems.has(it.id) || !it.id ? uid('res') : it.id;
    seenItems.add(id);
    const kind = (it.kind || 'link') as ResourceKind;
    const groupId = groupMap.has(it.groupId) ? it.groupId : groups[0].id;
    const inferred = inferResCategoryId(kind, groupId);
    const categoryId = catIds.has(it.categoryId)
      ? it.categoryId
      : (catIds.has(inferred) ? inferred : (groupMap.get(groupId)?.categoryId || categories[0].id));
    items.push({
      id,
      title: String(it.title).trim().slice(0, 160),
      url: String(it.url).trim(),
      kind,
      categoryId,
      groupId,
      description: String(it.description || '').trim().slice(0, 420),
      usageNote: String(it.usageNote || '').trim().slice(0, 260),
      authors: it.authors ? String(it.authors).trim().slice(0, 180) : undefined,
      year: it.year ? String(it.year).trim().slice(0, 16) : undefined,
      venue: it.venue ? String(it.venue).trim().slice(0, 140) : undefined,
      tags: Array.from(new Set((Array.isArray(it.tags) ? it.tags : []).map((t) => String(t).trim().toLowerCase()).filter(Boolean))).slice(0, 16),
      linkedProjectIds: Array.from(new Set((Array.isArray(it.linkedProjectIds) ? it.linkedProjectIds : []).filter((pid) => validProjectIds.has(pid)))).slice(0, 24),
      linkedPageIds: Array.from(new Set((Array.isArray(it.linkedPageIds) ? it.linkedPageIds : []).map((x) => String(x).trim()).filter(Boolean))).slice(0, 24),
      relatedResourceIds: Array.from(new Set((Array.isArray(it.relatedResourceIds) ? it.relatedResourceIds : []).map((x) => String(x).trim()).filter((x) => x && x !== id))).slice(0, 24),
      starred: Boolean(it.starred),
      starsCount: typeof it.starsCount === 'number' && Number.isFinite(it.starsCount) ? Math.max(0, Math.floor(it.starsCount)) : undefined,
      addedAt: String(it.addedAt || new Date().toISOString().slice(0, 10)).slice(0, 10),
    });
  }
  return { version: 2, categories, groups, items };
}

function buildFallbackFeedFromBundle(bundle: IdeBundle, projects: IdeProject[]): FeedPayload {
  const now = new Date();
  const events: FeedPayload['events'] = projects
    .filter((p) => p.pushedAt)
    .map((p) => ({
      id: `snap-${p.id}`,
      kind: 'push' as const,
      repo: p.repoFullName,
      projectId: p.id,
      projectName: p.name,
      category: p.category,
      visibility: (p.visibility === 'public' ? 'public' : 'private') as 'public' | 'private',
      actor: p.sourceOrg || 'team',
      title: p.lastCommitShort || `Updated ${p.name}`,
      detail: `${p.stage} · ${p.totalDocsDiscovered} docs`,
      ref: p.defaultBranch || 'main',
      url: p.repoUrl || '',
      timestamp: p.pushedAt,
      date: p.pushedDate || p.pushedAt.slice(0, 10),
      source: 'repo-snapshot' as const,
    }))
    .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));

  const dayMap = new Map<string, { date: string; count: number; pushes: number; prs: number; issues: number; releases: number }>();
  for (let i = 83; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86400000).toISOString().slice(0, 10);
    dayMap.set(d, { date: d, count: 0, pushes: 0, prs: 0, issues: 0, releases: 0 });
  }
  for (const ev of events) {
    const cell = dayMap.get(ev.date);
    if (cell) { cell.count++; cell.pushes++; }
  }
  const active30 = new Set(events.filter((e) => Date.now() - Date.parse(e.timestamp) <= 30 * 86400000).map((e) => e.repo)).size;
  return {
    generatedAt: now.toISOString(),
    lastSyncedAt: bundle.generatedAt || now.toISOString(),
    liveCount: 0,
    stats: {
      totalEvents: events.length,
      pushes: events.length,
      prsMerged: 0,
      prsOpened: projects.reduce((a, p) => a + (p.prCount || 0), 0),
      issues: projects.reduce((a, p) => a + (p.issueCount || 0), 0),
      releases: projects.filter((p) => p.hasRelease).length,
      activeRepos7d: events.filter((e) => Date.now() - Date.parse(e.timestamp) <= 7 * 86400000).length,
      activeRepos30d: active30,
      trackedRepos: projects.length,
    },
    latestHighlight: events[0] || null,
    dailyHeatmap: Array.from(dayMap.values()),
    repoVelocity: events.slice(0, 8).map((e) => ({
      repo: e.repo,
      projectId: e.projectId,
      projectName: e.projectName,
      category: e.category,
      count: 1,
      pushes: 1,
      prs: 0,
      issues: 0,
      releases: 0,
      latestAt: e.timestamp,
    })),
    events,
  };
}

function buildDefaultTaxonomy(bundle: IdeBundle): TaxonomyState {
  if (bundle.defaultTaxonomy && Array.isArray(bundle.defaultTaxonomy.groups) && bundle.defaultTaxonomy.groups.length > 0) {
    return {
      version: 1,
      groups: bundle.defaultTaxonomy.groups.map((g) => ({
        id: g.id,
        label: g.label,
        brand: g.brand || '',
        description: g.description || '',
        icon: g.icon || 'folder',
        pinned: Boolean(g.pinned),
        collapsedByDefault: Boolean(g.collapsedByDefault),
        projectIds: [...(g.projectIds || [])],
      })),
      pinnedProjectIds: [...(bundle.defaultTaxonomy.pinnedProjectIds || [])],
      hiddenProjectIds: [...(bundle.defaultTaxonomy.hiddenProjectIds || [])],
      projectRenames: { ...(bundle.defaultTaxonomy.projectRenames || {}) },
    };
  }
  const byCat = new Map<string, string[]>();
  for (const p of bundle.projects) {
    const arr = byCat.get(p.category) || [];
    arr.push(p.id);
    byCat.set(p.category, arr);
  }
  return {
    version: 1,
    groups: Array.from(byCat.entries()).map(([id, projectIds]) => ({
      id,
      label: bundle.projects.find((p) => p.category === id)?.categoryLabel || id,
      brand: '',
      description: '',
      icon: id === 'core' ? 'star' : id === 'anex' ? 'layers' : id === 'omu-sora' ? 'play' : 'folder',
      pinned: id === 'core' || id === 'anex',
      collapsedByDefault: id === 'independent',
      projectIds,
    })),
    pinnedProjectIds: bundle.projects.some((p) => p.id === 'profileo') ? ['profileo'] : [],
    hiddenProjectIds: [],
    projectRenames: {},
  };
}

function normalizeTaxonomy(raw: Partial<TaxonomyState> | null | undefined, bundle: IdeBundle): TaxonomyState {
  const fallback = buildDefaultTaxonomy(bundle);
  if (!raw || !Array.isArray(raw.groups) || raw.groups.length === 0) return fallback;
  const validIds = new Set(bundle.projects.map((p) => p.id));
  const seenProjects = new Set<string>();
  const seenGroups = new Set<string>();
  const groups: SidebarGroup[] = [];

  for (const g of raw.groups) {
    if (!g || typeof g !== 'object' || !String(g.label || '').trim()) continue;
    const id = seenGroups.has(g.id) || !g.id ? slugifyGroupId(String(g.label), seenGroups) : g.id;
    seenGroups.add(id);
    const projectIds: string[] = [];
    for (const pid of Array.isArray(g.projectIds) ? g.projectIds : []) {
      if (!validIds.has(pid) || seenProjects.has(pid)) continue;
      seenProjects.add(pid);
      projectIds.push(pid);
    }
    groups.push({
      id,
      label: String(g.label).trim().slice(0, 60),
      brand: String(g.brand || '').trim().slice(0, 24),
      description: String(g.description || '').trim().slice(0, 280),
      icon: (g.icon || 'folder') as GroupIconKey,
      pinned: Boolean(g.pinned),
      collapsedByDefault: Boolean(g.collapsedByDefault),
      projectIds,
    });
  }

  if (groups.length === 0) return fallback;

  const pinnedProjectIds: string[] = [];
  const rawPinned = Array.isArray(raw.pinnedProjectIds) ? raw.pinnedProjectIds : fallback.pinnedProjectIds;
  for (const pid of rawPinned) {
    if (validIds.has(pid) && !pinnedProjectIds.includes(pid)) pinnedProjectIds.push(pid);
  }

  const hiddenProjectIds: string[] = [];
  for (const pid of Array.isArray(raw.hiddenProjectIds) ? raw.hiddenProjectIds : []) {
    if (validIds.has(pid) && !seenProjects.has(pid) && !hiddenProjectIds.includes(pid)) {
      seenProjects.add(pid);
      hiddenProjectIds.push(pid);
    }
  }

  // Ensure newly discovered projects appear in their canonical group (or last group) automatically
  for (const proj of bundle.projects) {
    if (seenProjects.has(proj.id)) continue;
    const target = groups.find((g) => g.id === proj.category) || groups[groups.length - 1];
    target.projectIds.push(proj.id);
    seenProjects.add(proj.id);
  }

  const projectRenames: Record<string, string> = {};
  if (raw.projectRenames && typeof raw.projectRenames === 'object') {
    for (const [k, v] of Object.entries(raw.projectRenames)) {
      if (validIds.has(k) && typeof v === 'string' && v.trim()) {
        projectRenames[k] = v.trim().slice(0, 80);
      }
    }
  }

  return { version: 1, groups, pinnedProjectIds, hiddenProjectIds, projectRenames };
}

function buildDefaultTasks(bundle: IdeBundle): TasksState {
  if (bundle.defaultTasks && Array.isArray(bundle.defaultTasks.lists) && bundle.defaultTasks.lists.length > 0) {
    return {
      version: 1,
      lists: bundle.defaultTasks.lists.map((l) => ({ ...l })),
      items: (bundle.defaultTasks.items || []).map((t) => ({
        ...t,
        subtasks: (t.subtasks || []).map((s) => ({ ...s })),
      })),
    };
  }
  return {
    version: 1,
    lists: [
      { id: 'my-tasks', name: 'My Tasks', color: 'blue', visibility: 'team' },
      { id: 'oska-sprint', name: 'OSKA Sprint', color: 'purple', visibility: 'team' },
    ],
    items: [],
  };
}

function normalizeTasks(raw: Partial<TasksState> | null | undefined, bundle: IdeBundle): TasksState {
  const fallback = buildDefaultTasks(bundle);
  if (!raw || !Array.isArray(raw.lists) || raw.lists.length === 0) return fallback;
  const validProjectIds = new Set(bundle.projects.map((p) => p.id));
  const seenLists = new Set<string>();
  const lists: TaskList[] = [];
  for (const l of raw.lists) {
    if (!l || !String(l.name || '').trim()) continue;
    const id = seenLists.has(l.id) || !l.id ? slugifyGroupId(String(l.name), seenLists) : l.id;
    seenLists.add(id);
    lists.push({
      id,
      name: String(l.name).trim().slice(0, 60),
      color: (GROUP_COLORS.includes(l.color as TabGroupColor) ? l.color : 'blue') as TabGroupColor,
      visibility: l.visibility === 'personal' ? 'personal' : 'team',
    });
  }
  if (lists.length === 0) return fallback;
  const listIds = new Set(lists.map((l) => l.id));
  const seenItems = new Set<string>();
  const items: TaskItem[] = [];
  const now = new Date().toISOString();
  (Array.isArray(raw.items) ? raw.items : []).forEach((it, idx) => {
    if (!it || !String(it.title || '').trim()) return;
    const id = seenItems.has(it.id) || !it.id ? uid('task') : it.id;
    seenItems.add(id);
    items.push({
      id,
      listId: listIds.has(it.listId) ? it.listId : lists[0].id,
      title: String(it.title).trim().slice(0, 220),
      notes: String(it.notes || '').trim().slice(0, 2000),
      completed: Boolean(it.completed),
      completedAt: it.completed ? String(it.completedAt || now) : '',
      starred: Boolean(it.starred),
      dueDate: /^\d{4}-\d{2}-\d{2}$/.test(String(it.dueDate || '')) ? String(it.dueDate) : '',
      priority: (['high', 'medium', 'low', 'none'].includes(String(it.priority)) ? it.priority : 'none') as TaskPriority,
      assignee: String(it.assignee || '').trim().toLowerCase().slice(0, 40),
      projectId: it.projectId && validProjectIds.has(it.projectId) ? it.projectId : '',
      subtasks: (Array.isArray(it.subtasks) ? it.subtasks : [])
        .filter((s) => s && String(s.title || '').trim())
        .map((s) => ({ id: s.id || uid('sub'), title: String(s.title).trim().slice(0, 180), completed: Boolean(s.completed) })),
      order: typeof it.order === 'number' && Number.isFinite(it.order) ? it.order : idx,
      createdAt: String(it.createdAt || now),
      updatedAt: String(it.updatedAt || now),
    });
  });
  return { version: 1, lists, items };
}

function defaultState(bundle: IdeBundle): IdePersistedState {
  const prefersLight = typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: light)').matches;
  return {
    version: 5,
    theme: prefersLight ? 'light' : 'dark',
    inspectorOpen: typeof window !== 'undefined' ? window.innerWidth > 1180 : true,
    sidebarOpen: typeof window !== 'undefined' ? window.innerWidth > 900 : true,
    activeTabId: 'feed',
    tabs: [defaultFeedTab()],
    groups: [
      { id: 'grp-core', label: 'Core', color: 'blue', collapsed: false },
      { id: 'grp-eozkahq', label: 'eOzkahq', color: 'purple', collapsed: false },
    ],
    closedTabs: [],
    taxonomy: buildDefaultTaxonomy(bundle),
    resourcesLibrary: buildDefaultResources(bundle),
    tasksState: buildDefaultTasks(bundle),
    connectors: DEFAULT_CONNECTORS,
    resources: DEFAULT_RESOURCES,
    localEdits: {},
  };
}

function loadState(bundle: IdeBundle): IdePersistedState {
  const fallback = defaultState(bundle);
  try {
    let raw = localStorage.getItem(STORAGE_KEY);
    let fromLegacy = false;
    if (!raw) {
      for (const k of LEGACY_STORAGE_KEYS) {
        const hit = localStorage.getItem(k);
        if (hit) { raw = hit; fromLegacy = true; break; }
      }
    }
    if (!raw) return fallback;
    const p = JSON.parse(raw) as Partial<IdePersistedState>;
    const taxonomy = p.taxonomy ? normalizeTaxonomy(p.taxonomy, bundle) : fallback.taxonomy;
    const resourcesLibrary = normalizeResources(p.resourcesLibrary, bundle, p.resources);
    const tasksState = normalizeTasks(p.tasksState, bundle);
    const validGroupIds = new Set(taxonomy.groups.map((g) => g.id));
    let tabs: IdeTab[] = (Array.isArray(p.tabs) && p.tabs.length > 0 ? p.tabs : fallback.tabs).map((t) => {
      if (t.kind === 'category' && t.categoryId === 'oska' && validGroupIds.has('core')) {
        return { ...t, id: 'cat-core', categoryId: 'core', title: 'Core', url: '/projects/core/' };
      }
      if (t.kind === 'home') {
        return { ...t, url: '/home/', pinned: fromLegacy ? false : t.pinned };
      }
      return t;
    });
    if (!tabs.some((t) => t.kind === 'feed')) {
      tabs = [defaultFeedTab(), ...tabs];
    }
    const activeTabId = fromLegacy
      ? 'feed'
      : tabs.some((t) => t.id === p.activeTabId)
        ? (p.activeTabId as string)
        : tabs[0].id;
    return {
      ...fallback,
      ...p,
      version: 5,
      tabs,
      activeTabId,
      groups: Array.isArray(p.groups) ? p.groups : fallback.groups,
      closedTabs: Array.isArray(p.closedTabs) ? p.closedTabs.slice(0, 20) : [],
      taxonomy,
      resourcesLibrary,
      tasksState,
      connectors: Array.isArray(p.connectors) && p.connectors.length > 0 ? p.connectors : fallback.connectors,
      resources: Array.isArray(p.resources) ? p.resources : fallback.resources,
      localEdits: p.localEdits && typeof p.localEdits === 'object' ? p.localEdits : {},
    };
  } catch {
    return fallback;
  }
}

let syncServerWorkspace: ((s: IdePersistedState) => void) | null = null;
let serverSyncTimer: number | null = null;
let taxonomySyncTimer: number | null = null;
let resourcesSyncTimer: number | null = null;
let tasksSyncTimer: number | null = null;

function saveState(state: IdePersistedState) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {}
  if (syncServerWorkspace) {
    if (serverSyncTimer) window.clearTimeout(serverSyncTimer);
    serverSyncTimer = window.setTimeout(() => { syncServerWorkspace?.(state); }, 450);
  }
}

function projectTabUrl(projectId: string, section?: ProjectSection, paperViewMode?: 'formatted' | 'pdf'): string {
  if (section === 'tasks') return `/projects/${projectId}/tasks/`;
  if (section === 'paper') {
    return paperViewMode === 'pdf' ? `/projects/${projectId}/paper/pdf/` : `/projects/${projectId}/paper/`;
  }
  if (section === 'handoff') return `/projects/${projectId}/whats-left/`;
  return `/projects/${projectId}/`;
}

function routeToSpec(
  pathname: string,
  bundle: IdeBundle,
  taxonomy: TaxonomyState
): { kind: IdeTabKind; categoryId?: ProjectCategory; projectId?: string; projectSection?: ProjectSection; paperViewMode?: 'formatted' | 'pdf' } {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/' || clean === '/feed') return { kind: 'feed' };
  if (clean === '/home') return { kind: 'home' };
  if (clean === '/projects/oska') {
    const core = taxonomy.groups.find((g) => g.id === 'core') || taxonomy.groups[0];
    return { kind: 'category', categoryId: core?.id || 'core' };
  }
  const grpMatch = /^\/(?:groups|projects)\/([^/]+)$/.exec(clean);
  if (grpMatch && taxonomy.groups.some((g) => g.id === grpMatch[1])) {
    return { kind: 'category', categoryId: grpMatch[1] };
  }
  if (clean === '/whats-left') return { kind: 'handoff-rollup' };
  if (clean === '/graph') return { kind: 'graph' };
  if (clean === '/research' || clean === '/research/conversation-report') return { kind: 'research-report' };
  if (clean === '/research/candidates') return { kind: 'candidates' };
  if (clean === '/connectors') return { kind: 'connectors' };
  if (clean === '/resources') return { kind: 'resources' };
  if (clean === '/tasks') return { kind: 'tasks' };
  if (clean === '/pages') return { kind: 'pages' };
  if (clean === '/demos') return { kind: 'demos' };
  if (clean === '/decisions') return { kind: 'decisions' };
  if (clean === '/operations' || clean === '/operations/terminal-sandbox') return { kind: 'operations' };
  if (clean === '/conventions') return { kind: 'conventions' };
  if (clean === '/reference') return { kind: 'reference' };
  if (clean === '/reference/glossary') return { kind: 'glossary' };
  if (clean === '/about') return { kind: 'about' };

  const m = /^\/projects\/([^/]+)(?:\/(tasks|whats-left|paper)(?:\/(pdf))?)?$/.exec(clean);
  if (m && bundle.projects.some((p) => p.id === m[1])) {
    return {
      kind: 'project',
      projectId: m[1],
      projectSection: m[2] === 'tasks' ? 'tasks' : m[2] === 'whats-left' ? 'handoff' : m[2] === 'paper' ? 'paper' : 'overview',
      paperViewMode: m[2] === 'paper' && m[3] === 'pdf' ? 'pdf' : 'formatted',
    };
  }
  return { kind: 'feed' };
}

export function bootIdeApp(bundle: IdeBundle) {
  const shell = document.getElementById('ide-shell');
  if (!shell || shell.dataset.booted === '1') return;
  shell.dataset.booted = '1';

  let state = loadState(bundle);
  let ghToken = sessionStorage.getItem(GH_TOKEN_SESSION_KEY);
  let ghUser = sessionStorage.getItem(GH_USER_SESSION_KEY);

  const paneEls = new Map<string, HTMLElement>();
  const graphs = new Map<string, cytoscape.Core>();
  const mountedEditors = new Map<string, MountedNotionEditor>();
  const detailCache = new Map<string, IdeProjectDetailPayload>();
  const detailStatus = new Map<string, 'loading' | 'loaded' | 'error'>();
  const papersCache = new Map<string, IdeProjectPapersState>();
  const papersLoaded = new Set<string>();
  const collapsedSidebarGroups = new Set<string>([
    'library',
    ...state.taxonomy.groups.filter((g) => g.collapsedByDefault).map((g) => g.id),
  ]);
  let draggedTabId: string | null = null;
  let draggedProjId: string | null = null;
  let draggedGroupId: string | null = null;
  let paletteIdx = 0;

  const elBody = document.getElementById('ide-body')!;
  const elSidebarNav = document.getElementById('ide-sidebar-nav')!;
  const elSidebarFilter = document.getElementById('ide-sidebar-filter') as HTMLInputElement;
  const elTabsScroll = document.getElementById('ide-tabs-scroll')!;
  const elMain = document.getElementById('ide-main')!;
  const elInspector = document.getElementById('ide-inspector')!;
  const elThemeBtn = document.getElementById('ide-theme-btn')!;
  const elCtxMenu = document.getElementById('ctx-menu')!;
  const elPaletteBackdrop = document.getElementById('palette-backdrop')!;
  const elPaletteInput = document.getElementById('palette-input') as HTMLInputElement;
  const elPaletteResults = document.getElementById('palette-results')!;
  const elEditBackdrop = document.getElementById('edit-backdrop')!;
  const elEditForm = document.getElementById('edit-form') as HTMLFormElement;
  const elEditStatus = document.getElementById('edit-status')!;
  const elAuthBtn = document.getElementById('ide-auth-btn') as HTMLButtonElement | null;
  const elAuthBackdrop = document.getElementById('auth-backdrop')!;
  const elAuthContent = document.getElementById('auth-modal-content')!;
  const elIssueBackdrop = document.getElementById('issue-backdrop')!;
  const elIssueForm = document.getElementById('issue-form') as HTMLFormElement;
  const elIssueStatus = document.getElementById('issue-status')!;
  const elPaperUploadBackdrop = document.getElementById('paper-upload-backdrop')!;
  const elPaperUploadForm = document.getElementById('paper-upload-form') as HTMLFormElement;
  const elPaperUploadStatus = document.getElementById('paper-upload-status')!;
  const elGroupEditorBackdrop = document.getElementById('group-editor-backdrop')!;
  const elGroupEditorForm = document.getElementById('group-editor-form') as HTMLFormElement;
  const elGroupEditorTitle = document.getElementById('group-editor-title')!;
  const elGroupEditorStatus = document.getElementById('group-editor-status')!;
  const elGroupEditorDeleteBtn = document.getElementById('group-editor-delete-btn') as HTMLButtonElement;
  const elTaxMgrBackdrop = document.getElementById('taxonomy-manager-backdrop')!;
  const elTaxMgrContent = document.getElementById('taxonomy-manager-content')!;
  const elResEditorBackdrop = document.getElementById('resource-editor-backdrop')!;
  const elResEditorForm = document.getElementById('resource-editor-form') as HTMLFormElement;
  const elResEditorTitle = document.getElementById('res-editor-title')!;
  const elResProjFilter = document.getElementById('res-proj-picker-filter') as HTMLInputElement;
  const elResProjList = document.getElementById('res-proj-picker-list')!;
  const elResPagesList = document.getElementById('res-pages-picker-list')!;
  const elResRelatedList = document.getElementById('res-related-picker-list')!;
  const elResCatBackdrop = document.getElementById('res-cat-editor-backdrop')!;
  const elResCatForm = document.getElementById('res-cat-editor-form') as HTMLFormElement;
  const elResCatTitle = document.getElementById('res-cat-editor-title')!;
  const elResCatDeleteBtn = document.getElementById('res-cat-delete-btn') as HTMLButtonElement;
  const elResGroupBackdrop = document.getElementById('res-group-editor-backdrop')!;
  const elResGroupForm = document.getElementById('res-group-editor-form') as HTMLFormElement;
  const elResGroupTitle = document.getElementById('res-grp-editor-title')!;
  const elResGroupDeleteBtn = document.getElementById('res-grp-delete-btn') as HTMLButtonElement;
  const elGhStarsBackdrop = document.getElementById('gh-stars-backdrop')!;
  const elGhStarsGroup = document.getElementById('gh-stars-target-group') as HTMLSelectElement;
  const elGhStarsProject = document.getElementById('gh-stars-target-project') as HTMLSelectElement;
  const elGhStarsSearch = document.getElementById('gh-stars-search') as HTMLInputElement;
  const elGhStarsSkillsOnly = document.getElementById('gh-stars-skills-only') as HTMLInputElement;
  const elGhStarsList = document.getElementById('gh-stars-list')!;
  const elGhStarsCount = document.getElementById('gh-stars-count')!;
  const elQtBtn = document.getElementById('ide-quick-tasks-btn') as HTMLButtonElement | null;
  const elQtBadge = document.getElementById('ide-qt-badge');
  const elQtDrawer = document.getElementById('quick-tasks-drawer')!;
  const elTaskEditorBackdrop = document.getElementById('task-editor-backdrop')!;
  const elTaskEditorForm = document.getElementById('task-editor-form') as HTMLFormElement;
  const elTaskListBackdrop = document.getElementById('task-list-editor-backdrop')!;
  const elTaskListForm = document.getElementById('task-list-editor-form') as HTMLFormElement;
  const elTaskListTitle = document.getElementById('task-list-editor-title')!;
  const elTaskListDeleteBtn = document.getElementById('task-list-delete-btn') as HTMLButtonElement;
  const elToastStack = document.getElementById('toast-stack');

  const tasksUi: TasksUiState = {
    activeView: '__all__',
    projectFilter: '',
    assigneeFilter: '',
    search: '',
    sortBy: 'order',
    viewMode: 'list',
    expandedTaskIds: new Set(),
    showCompleted: false,
  };
  let qtScope: 'project' | 'all' = 'project';
  let draggedTaskId: string | null = null;

  let wikiPages: WikiPageMeta[] = (bundle.defaultPages || []).map(({ markdown: _m, ...meta }) => ({
    ...meta,
    group: meta.group || 'General',
    topics: meta.topics || meta.tags || [],
    linkedProjectIds: meta.linkedProjectIds?.length ? meta.linkedProjectIds : (meta.projectId ? [meta.projectId] : []),
    linkedResourceIds: meta.linkedResourceIds || [],
    linkedPageIds: meta.linkedPageIds || [],
    locked: Boolean(meta.locked),
  }));
  const pageMarkdownCache = new Map<string, string>(
    (bundle.defaultPages || []).map((pg) => [pg.id, pg.markdown || ''])
  );
  const pagesUi: PagesUiState = {
    search: '',
    groupFilter: '',
    topicFilter: '',
    projectFilter: '',
    activePageId: wikiPages[0]?.id || '',
    propsOpen: false,
    saveStatus: 'saved',
  };
  let pageAutosaveTimer: number | null = null;

  function updateQuickTasksBadge() {
    if (!elQtBadge) return;
    const openCount = state.tasksState.items.filter((t) => !t.completed).length;
    elQtBadge.textContent = String(openCount);
    elQtBadge.classList.toggle('has-items', openCount > 0);
  }

  function syncTasksToServer() {
    if (!serverAvailable) return;
    if (tasksSyncTimer) window.clearTimeout(tasksSyncTimer);
    tasksSyncTimer = window.setTimeout(() => {
      fetch('/api/tasks', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1' },
        body: JSON.stringify(state.tasksState),
      }).catch(() => {});
    }, 220);
  }

  function renderQuickTasksDrawer() {
    if (elQtDrawer.hidden) return;
    const active = getActiveTab();
    const activeProj = active?.kind === 'project' && active.projectId
      ? getOrderedProjects(true).find((x) => x.id === active.projectId) || null
      : null;
    elQtDrawer.innerHTML = renderQuickTasksDrawerHtml(state.tasksState, getOrderedProjects(), activeProj, qtScope);
    elQtDrawer.querySelector('[data-qt-close]')?.addEventListener('click', () => { elQtDrawer.hidden = true; });
    elQtDrawer.querySelector('[data-qt-open-full]')?.addEventListener('click', () => {
      elQtDrawer.hidden = true;
      openOrActivate('tasks');
    });
    elQtDrawer.querySelectorAll<HTMLButtonElement>('[data-qt-scope]').forEach((b) => {
      b.addEventListener('click', () => {
        qtScope = (b.dataset.qtScope as 'project' | 'all') || 'all';
        renderQuickTasksDrawer();
      });
    });
    wireLinks(elQtDrawer);
    wireTaskControls(elQtDrawer);
  }

  function commitTasksChange() {
    state.tasksState = normalizeTasks(state.tasksState, bundle);
    saveState(state);
    syncTasksToServer();
    updateQuickTasksBadge();
    renderSidebar();
    for (const t of state.tabs) {
      if (t.kind === 'tasks' || (t.kind === 'project' && (t.projectSection === 'overview' || t.projectSection === 'tasks' || !t.projectSection))) {
        rebuildPane(t);
      }
    }
    showActivePane();
    renderInspector();
    renderQuickTasksDrawer();
  }

  function createTask(opts: {
    title: string;
    listId?: string;
    projectId?: string;
    dueDate?: string;
    priority?: TaskPriority;
    assignee?: string;
    starred?: boolean;
    notes?: string;
  }) {
    const title = opts.title.trim().slice(0, 220);
    if (!title) return;
    const now = new Date().toISOString();
    const listId = opts.listId && state.tasksState.lists.some((l) => l.id === opts.listId)
      ? opts.listId
      : state.tasksState.lists[0]?.id || 'my-tasks';
    const minOrder = state.tasksState.items.reduce((m, t) => Math.min(m, t.order), 0);
    const task: TaskItem = {
      id: uid('task'),
      listId,
      title,
      notes: (opts.notes || '').trim().slice(0, 2000),
      completed: false,
      completedAt: '',
      starred: Boolean(opts.starred),
      dueDate: opts.dueDate || '',
      priority: opts.priority || 'none',
      assignee: opts.assignee || '',
      projectId: opts.projectId || '',
      subtasks: [],
      order: minOrder - 1,
      createdAt: now,
      updatedAt: now,
    };
    state.tasksState.items.unshift(task);
    commitTasksChange();
    showToast(`Added task: ${title.slice(0, 48)}`);
  }

  function openTaskEditorModal(taskId?: string) {
    const t = taskId ? state.tasksState.items.find((x) => x.id === taskId) : undefined;
    const isCreate = !t;
    elTaskEditorForm.reset();
    const modalTitle = elTaskEditorBackdrop.querySelector('.modal-title');
    if (modalTitle) modalTitle.textContent = isCreate ? 'New Task' : 'Edit Task';
    const subBtn = document.getElementById('task-editor-submit-btn');
    if (subBtn) subBtn.textContent = isCreate ? 'Create Task' : 'Save Task';

    (elTaskEditorForm.elements.namedItem('taskId') as HTMLInputElement).value = t?.id || '';
    (elTaskEditorForm.elements.namedItem('title') as HTMLInputElement).value = t?.title || '';
    (elTaskEditorForm.elements.namedItem('notes') as HTMLTextAreaElement).value = t?.notes || '';
    (elTaskEditorForm.elements.namedItem('dueDate') as HTMLInputElement).value = t?.dueDate || '';
    const priSel = elTaskEditorForm.elements.namedItem('priority') as HTMLSelectElement;
    priSel.value = t?.priority || 'none';
    (elTaskEditorForm.elements.namedItem('starred') as HTMLInputElement).checked = t ? Boolean(t.starred) : tasksUi.activeView === '__starred__';

    const defaultList = t?.listId || (!tasksUi.activeView.startsWith('__') ? tasksUi.activeView : state.tasksState.lists[0]?.id || 'my-tasks');
    const listSel = document.getElementById('task-edit-list-select') as HTMLSelectElement;
    listSel.innerHTML = state.tasksState.lists.map((l) => `<option value="${esc(l.id)}" ${defaultList === l.id ? 'selected' : ''}>${esc(l.name)}</option>`).join('');
    const defaultProj = t?.projectId ?? tasksUi.projectFilter ?? '';
    const projSel = document.getElementById('task-edit-project-select') as HTMLSelectElement;
    projSel.innerHTML = '<option value="">No project link</option>' +
      getOrderedProjects().map((p) => `<option value="${esc(p.id)}" ${defaultProj === p.id ? 'selected' : ''}>${esc(p.name)} (${esc(p.categoryLabel)})</option>`).join('');

    const currentAssignees = new Set(
      t ? (Array.isArray(t.assignees) && t.assignees.length ? t.assignees : (t.assignee ? [t.assignee] : [])) : []
    );
    const assBox = document.getElementById('task-edit-assignees-box');
    if (assBox) {
      assBox.innerHTML = bundle.principals.map((u) => {
        const checked = currentAssignees.has(u.id) ? 'checked' : '';
        return `<label class="ide-check" style="padding:4px 10px;border:1px solid var(--border);border-radius:999px;font-size:12px;cursor:pointer;"><input type="checkbox" name="assignees" value="${esc(u.id)}" ${checked} /><span>@${esc(u.id)}</span></label>`;
      }).join('');
    }

    elTaskEditorBackdrop.hidden = false;
    enhanceSelects(elTaskEditorForm);
    syncCustomSelect(listSel);
    syncCustomSelect(projSel);
    syncCustomSelect(priSel);
    (elTaskEditorForm.elements.namedItem('title') as HTMLInputElement).focus();
  }

  function openTaskListEditorModal(editingListId?: string) {
    const existing = editingListId ? state.tasksState.lists.find((l) => l.id === editingListId) : undefined;
    elTaskListForm.reset();
    (elTaskListForm.elements.namedItem('editingListId') as HTMLInputElement).value = existing?.id || '';
    (elTaskListForm.elements.namedItem('name') as HTMLInputElement).value = existing?.name || '';
    const colSel = elTaskListForm.elements.namedItem('color') as HTMLSelectElement;
    const visSel = elTaskListForm.elements.namedItem('visibility') as HTMLSelectElement;
    colSel.value = existing?.color || 'blue';
    visSel.value = existing?.visibility || 'team';
    elTaskListTitle.textContent = existing ? `Edit List: ${existing.name}` : 'New Task List';
    elTaskListDeleteBtn.hidden = !existing || state.tasksState.lists.length <= 1;
    elTaskListBackdrop.hidden = false;
    enhanceSelects(elTaskListForm);
    syncCustomSelect(colSel);
    syncCustomSelect(visSel);
    (elTaskListForm.elements.namedItem('name') as HTMLInputElement).focus();
  }

  function promoteTaskToIssue(taskId: string) {
    const t = state.tasksState.items.find((x) => x.id === taskId);
    if (!t) return;
    const p = t.projectId ? getOrderedProjects(true).find((x) => x.id === t.projectId) : null;
    const titleIn = elIssueForm.elements.namedItem('title') as HTMLInputElement;
    const bodyIn = elIssueForm.elements.namedItem('body') as HTMLTextAreaElement;
    titleIn.value = p ? `feat(${p.id}): ${t.title}` : t.title;
    const subChecklist = (t.subtasks || []).length
      ? (t.subtasks || []).map((s) => `- [${s.completed ? 'x' : ' '}] ${s.title}`).join('\n')
      : `- [ ] ${t.title}`;
    bodyIn.value = [
      '## Overview',
      t.notes || t.title,
      '',
      '## Context',
      p ? `- Linked project: **${p.name}** (\`${p.repoFullName}\`)\n- Priority: ${t.priority}\n- Assignee: ${t.assignee || 'Unassigned'}` : `- Priority: ${t.priority}\n- Due date: ${t.dueDate || 'Not set'}`,
      '',
      '## Acceptance Criteria',
      subChecklist,
      '',
      '## Before Submitting',
      '- [ ] Searched open issues and PRs for duplicates.',
      '- [ ] Removed all tokens and secrets.',
    ].join('\n');
    const subBtn = document.getElementById('issue-submit-btn') as HTMLButtonElement;
    subBtn.disabled = !ghToken && !serverGithubConfigured;
    subBtn.textContent = ghToken ? `Submit Issue (@${ghUser})` : serverGithubConfigured ? 'Submit Issue (Server Token)' : 'Submit Issue (Needs GitHub Auth)';
    elIssueStatus.textContent = '';
    elIssueBackdrop.hidden = false;
    enhanceSelects(elIssueForm);
  }

  function wireTaskControls(rootEl: HTMLElement, tab?: IdeTab) {
    // Quick add forms (Overview pinned card & Quick Tasks drawer)
    rootEl.querySelectorAll<HTMLFormElement>('[data-quick-add-task]').forEach((form) => {
      let quickDue = '';
      let quickStar = false;
      const dueBtn = form.querySelector<HTMLButtonElement>('[data-quick-due]');
      const starBtn = form.querySelector<HTMLButtonElement>('[data-quick-star]');
      dueBtn?.addEventListener('click', () => {
        quickDue = quickDue ? '' : todayIso();
        dueBtn.classList.toggle('is-active', Boolean(quickDue));
      });
      starBtn?.addEventListener('click', () => {
        quickStar = !quickStar;
        starBtn.classList.toggle('is-active', quickStar);
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const fd = new FormData(form);
        const title = String(fd.get('title') || '').trim();
        if (!title) return;
        createTask({
          title,
          projectId: form.dataset.defaultProject || '',
          dueDate: quickDue,
          starred: quickStar,
        });
      });
    });

    // Full inline composer (/tasks & Project Tasks section)
    rootEl.querySelectorAll<HTMLFormElement>('[data-full-add-task]').forEach((form) => {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const fd = new FormData(form);
        const title = String(fd.get('title') || '').trim();
        if (!title) return;
        createTask({
          title,
          listId: String(fd.get('listId') || ''),
          projectId: form.dataset.lockedProject || String(fd.get('projectId') || ''),
          dueDate: String(fd.get('dueDate') || ''),
          priority: (String(fd.get('priority') || 'none') as TaskPriority),
          assignee: String(fd.get('assignee') || ''),
          starred: fd.get('starred') === 'on',
        });
      });
    });

    // Toggle complete
    rootEl.querySelectorAll<HTMLButtonElement>('[data-task-toggle]').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const t = state.tasksState.items.find((x) => x.id === b.dataset.taskToggle);
        if (!t) return;
        t.completed = !t.completed;
        t.completedAt = t.completed ? new Date().toISOString() : '';
        t.updatedAt = new Date().toISOString();
        commitTasksChange();
        if (t.completed) {
          showToast(`Completed "${t.title.slice(0, 42)}"`, {
            actionLabel: 'Undo',
            onAction: () => { t.completed = false; t.completedAt = ''; commitTasksChange(); },
            durationMs: 4000,
          });
        }
      });
    });

    // Toggle star
    rootEl.querySelectorAll<HTMLButtonElement>('[data-task-star]').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const t = state.tasksState.items.find((x) => x.id === b.dataset.taskStar);
        if (!t) return;
        t.starred = !t.starred;
        t.updatedAt = new Date().toISOString();
        commitTasksChange();
      });
    });

    // Expand/collapse task drawer (notes + subtasks)
    rootEl.querySelectorAll<HTMLElement>('[data-task-expand]').forEach((el) => {
      const toggle = () => {
        const id = el.dataset.taskExpand!;
        if (tasksUi.expandedTaskIds.has(id)) tasksUi.expandedTaskIds.delete(id);
        else tasksUi.expandedTaskIds.add(id);
        if (tab) { rebuildPane(tab); showActivePane(); }
      };
      el.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).closest('[data-stop-prop="1"]') || (e.target as HTMLElement).closest('button,a')) return;
        toggle();
      });
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
      });
    });

    // Subtasks toggle / delete / add
    rootEl.querySelectorAll<HTMLButtonElement>('[data-subtask-toggle]').forEach((b) => {
      b.addEventListener('click', () => {
        const [tid, sid] = (b.dataset.subtaskToggle || '').split(':');
        const t = state.tasksState.items.find((x) => x.id === tid);
        const s = t?.subtasks.find((x) => x.id === sid);
        if (!t || !s) return;
        s.completed = !s.completed;
        t.updatedAt = new Date().toISOString();
        commitTasksChange();
      });
    });
    rootEl.querySelectorAll<HTMLButtonElement>('[data-subtask-del]').forEach((b) => {
      b.addEventListener('click', () => {
        const [tid, sid] = (b.dataset.subtaskDel || '').split(':');
        const t = state.tasksState.items.find((x) => x.id === tid);
        if (!t) return;
        t.subtasks = t.subtasks.filter((x) => x.id !== sid);
        t.updatedAt = new Date().toISOString();
        commitTasksChange();
      });
    });
    rootEl.querySelectorAll<HTMLFormElement>('[data-subtask-add-form]').forEach((form) => {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const tid = form.dataset.subtaskAddForm!;
        const t = state.tasksState.items.find((x) => x.id === tid);
        const fd = new FormData(form);
        const subTitle = String(fd.get('subTitle') || '').trim().slice(0, 180);
        if (!t || !subTitle) return;
        t.subtasks.push({ id: uid('sub'), title: subTitle, completed: false });
        t.updatedAt = new Date().toISOString();
        tasksUi.expandedTaskIds.add(tid);
        commitTasksChange();
      });
    });

    // Edit, delete, promote to GitHub issue
    rootEl.querySelectorAll<HTMLButtonElement>('[data-task-edit]').forEach((b) => {
      b.addEventListener('click', (e) => { e.stopPropagation(); openTaskEditorModal(b.dataset.taskEdit!); });
    });
    rootEl.querySelectorAll<HTMLButtonElement>('[data-task-to-issue]').forEach((b) => {
      b.addEventListener('click', (e) => { e.stopPropagation(); promoteTaskToIssue(b.dataset.taskToIssue!); });
    });
    rootEl.querySelectorAll<HTMLButtonElement>('[data-task-del]').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = b.dataset.taskDel!;
        const idx = state.tasksState.items.findIndex((x) => x.id === id);
        if (idx < 0) return;
        const [removed] = state.tasksState.items.splice(idx, 1);
        commitTasksChange();
        showToast(`Deleted "${removed.title.slice(0, 42)}"`, {
          actionLabel: 'Undo',
          onAction: () => { state.tasksState.items.splice(idx, 0, removed); commitTasksChange(); },
          durationMs: 4200,
        });
      });
    });

    // Completed section toggle & clear
    rootEl.querySelector('[data-task-toggle-completed]')?.addEventListener('click', () => {
      tasksUi.showCompleted = !tasksUi.showCompleted;
      if (tab) { rebuildPane(tab); showActivePane(); }
    });
    rootEl.querySelector('[data-task-clear-completed]')?.addEventListener('click', () => {
      const done = state.tasksState.items.filter((t) => t.completed);
      if (!done.length) return;
      state.tasksState.items = state.tasksState.items.filter((t) => !t.completed);
      commitTasksChange();
      showToast(`Cleared ${done.length} completed task${done.length === 1 ? '' : 's'}`);
    });

    // Search / sort / filters
    rootEl.querySelector<HTMLInputElement>('[data-task-search]')?.addEventListener('input', (e) => {
      const inp = e.currentTarget as HTMLInputElement;
      const pos = inp.selectionStart ?? inp.value.length;
      tasksUi.search = inp.value;
      if (tab) {
        rebuildPane(tab); showActivePane();
        const re = paneEls.get(tab.id)?.querySelector<HTMLInputElement>('[data-task-search]');
        if (re) { re.focus(); re.setSelectionRange(pos, pos); }
      }
    });
    rootEl.querySelector<HTMLSelectElement>('[data-task-sort]')?.addEventListener('change', (e) => {
      tasksUi.sortBy = (e.currentTarget as HTMLSelectElement).value as TasksUiState['sortBy'];
      if (tab) { rebuildPane(tab); showActivePane(); }
    });
    rootEl.querySelector<HTMLSelectElement>('[data-task-assignee]')?.addEventListener('change', (e) => {
      tasksUi.assigneeFilter = (e.currentTarget as HTMLSelectElement).value;
      if (tab) { rebuildPane(tab); showActivePane(); }
    });
    rootEl.querySelectorAll<HTMLButtonElement>('[data-task-view]').forEach((b) => {
      b.addEventListener('click', () => {
        tasksUi.activeView = b.dataset.taskView || '__all__';
        tasksUi.projectFilter = '';
        if (tab) { rebuildPane(tab); showActivePane(); }
      });
    });
    rootEl.querySelectorAll<HTMLButtonElement>('[data-task-project]').forEach((b) => {
      b.addEventListener('click', () => {
        tasksUi.projectFilter = b.dataset.taskProject || '';
        if (tasksUi.projectFilter) tasksUi.activeView = '__all__';
        if (tab) { rebuildPane(tab); showActivePane(); }
      });
    });
    rootEl.querySelectorAll<HTMLButtonElement>('[data-task-view-mode]').forEach((b) => {
      b.addEventListener('click', () => {
        tasksUi.viewMode = (b.dataset.taskViewMode as 'list' | 'board') || 'list';
        if (tab) { rebuildPane(tab); showActivePane(); }
      });
    });
    rootEl.querySelectorAll<HTMLButtonElement>('[data-task-new-list]').forEach((b) => {
      b.addEventListener('click', () => openTaskListEditorModal());
    });
    rootEl.querySelectorAll<HTMLButtonElement>('[data-task-new-open]').forEach((b) => {
      b.addEventListener('click', () => openTaskEditorModal());
    });
    rootEl.querySelectorAll<HTMLButtonElement>('[data-task-edit-list]').forEach((b) => {
      b.addEventListener('click', () => openTaskListEditorModal(b.dataset.taskEditList!));
    });

    // Drag-and-drop task reorder (list rows) & move across columns (board mode)
    rootEl.querySelectorAll<HTMLElement>('[data-task-drag]').forEach((el) => {
      el.addEventListener('dragstart', () => { draggedTaskId = el.dataset.taskDrag!; el.classList.add('is-dragging'); });
      el.addEventListener('dragend', () => {
        draggedTaskId = null;
        rootEl.querySelectorAll('.is-dragging,.drop-above,.drop-below,.is-drop-target').forEach((n) => n.classList.remove('is-dragging', 'drop-above', 'drop-below', 'is-drop-target'));
      });
    });
    rootEl.querySelectorAll<HTMLElement>('[data-task-row]').forEach((row) => {
      const targetId = row.dataset.taskRow!;
      row.addEventListener('dragover', (e) => {
        if (!draggedTaskId || draggedTaskId === targetId) return;
        e.preventDefault();
        const rect = row.getBoundingClientRect();
        const after = e.clientY > rect.top + rect.height / 2;
        row.classList.toggle('drop-above', !after);
        row.classList.toggle('drop-below', after);
      });
      row.addEventListener('dragleave', () => row.classList.remove('drop-above', 'drop-below'));
      row.addEventListener('drop', (e) => {
        e.preventDefault();
        row.classList.remove('drop-above', 'drop-below');
        if (!draggedTaskId || draggedTaskId === targetId) return;
        const fi = state.tasksState.items.findIndex((x) => x.id === draggedTaskId);
        const ti = state.tasksState.items.findIndex((x) => x.id === targetId);
        if (fi < 0 || ti < 0) return;
        const rect = row.getBoundingClientRect();
        const after = e.clientY > rect.top + rect.height / 2;
        const [moved] = state.tasksState.items.splice(fi, 1);
        const newIdx = state.tasksState.items.findIndex((x) => x.id === targetId);
        state.tasksState.items.splice(after ? newIdx + 1 : newIdx, 0, moved);
        state.tasksState.items.forEach((it, i) => { it.order = i; });
        tasksUi.sortBy = 'order';
        commitTasksChange();
      });
    });
    rootEl.querySelectorAll<HTMLElement>('[data-board-drop-list]').forEach((col) => {
      const listId = col.dataset.boardDropList!;
      col.addEventListener('dragover', (e) => { if (!draggedTaskId) return; e.preventDefault(); col.classList.add('is-drop-target'); });
      col.addEventListener('dragleave', () => col.classList.remove('is-drop-target'));
      col.addEventListener('drop', (e) => {
        e.preventDefault();
        col.classList.remove('is-drop-target');
        if (!draggedTaskId) return;
        const t = state.tasksState.items.find((x) => x.id === draggedTaskId);
        if (!t || t.listId === listId) return;
        t.listId = listId;
        t.updatedAt = new Date().toISOString();
        commitTasksChange();
      });
    });
  }

  // Notion-Style Wiki Pages API & Lazy Milkdown Crepe Mounting
  function setPageSaveBadge(status: PagesUiState['saveStatus']) {
    pagesUi.saveStatus = status;
    const label =
      status === 'saving' ? 'Saving…'
      : status === 'dirty' ? 'Unsaved changes'
      : status === 'local-only' ? 'Saved in browser'
      : status === 'error' ? 'Save failed'
      : 'Saved to Markdown';
    document.querySelectorAll<HTMLElement>('[data-page-save-status]').forEach((el) => {
      el.textContent = label;
      el.className = `pages-status pages-status--${status}`;
    });
  }

  async function savePagePatch(
    pageId: string,
    patch: {
      title?: string;
      group?: string;
      projectId?: string;
      linkedProjectIds?: string[];
      topics?: string[];
      tags?: string[];
      linkedResourceIds?: string[];
      linkedPageIds?: string[];
      pinned?: boolean;
      locked?: boolean;
      visibility?: 'team' | 'public';
      markdown?: string;
    }
  ) {
    const idx = wikiPages.findIndex((p) => p.id === pageId);
    if (idx < 0) return;
    if (typeof patch.markdown === 'string') pageMarkdownCache.set(pageId, patch.markdown);
    const nextProjs = patch.linkedProjectIds ?? (patch.projectId !== undefined ? (patch.projectId ? [patch.projectId] : []) : wikiPages[idx].linkedProjectIds);
    const nextTopics = patch.topics ?? patch.tags ?? wikiPages[idx].topics;
    wikiPages[idx] = {
      ...wikiPages[idx],
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.group !== undefined ? { group: patch.group } : {}),
      projectId: nextProjs[0] || '',
      linkedProjectIds: nextProjs,
      topics: nextTopics,
      tags: nextTopics,
      ...(patch.linkedResourceIds !== undefined ? { linkedResourceIds: patch.linkedResourceIds } : {}),
      ...(patch.linkedPageIds !== undefined ? { linkedPageIds: patch.linkedPageIds } : {}),
      ...(patch.pinned !== undefined ? { pinned: patch.pinned } : {}),
      ...(patch.locked !== undefined ? { locked: patch.locked } : {}),
      ...(patch.visibility !== undefined ? { visibility: patch.visibility } : {}),
      updatedAt: new Date().toISOString(),
    };
    if (!serverAvailable) {
      setPageSaveBadge('local-only');
      renderSidebar();
      renderInspector();
      return;
    }
    setPageSaveBadge('saving');
    try {
      const r = await fetch(`/api/pages/${encodeURIComponent(pageId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1' },
        body: JSON.stringify(patch),
      });
      if (!r.ok) { setPageSaveBadge('error'); return; }
      const d = await r.json();
      if (d.page) wikiPages[idx] = d.page;
      if (typeof d.markdown === 'string') pageMarkdownCache.set(pageId, d.markdown);
      setPageSaveBadge('saved');
      renderSidebar();
      renderInspector();
    } catch {
      setPageSaveBadge('error');
    }
  }

  async function createNewWikiPage(projectId = '') {
    const proj = projectId ? getOrderedProjects(true).find((x) => x.id === projectId) : null;
    const defaultTitle = proj ? `${proj.name} — Working Notes` : 'Untitled Note';
    const defaultGroup = pagesUi.groupFilter || (proj ? 'Architecture' : 'Scratchpad');
    const defaultTopics = pagesUi.topicFilter ? [pagesUi.topicFilter] : (proj ? [proj.id] : []);
    const md = `# ${defaultTitle}\n\nType \`/\` to add headings, checklists, tables, or code blocks.\n\n- [ ] Capture key decisions\n- [ ] Link relevant repositories, topics, or papers\n`;
    if (serverAvailable) {
      const r = await fetch('/api/pages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1' },
        body: JSON.stringify({
          title: defaultTitle,
          group: defaultGroup,
          projectId,
          linkedProjectIds: projectId ? [projectId] : [],
          topics: defaultTopics,
          markdown: md,
        }),
      });
      if (r.ok) {
        const d = await r.json();
        wikiPages.unshift(d.page);
        pageMarkdownCache.set(d.page.id, d.markdown || md);
        pagesUi.activePageId = d.page.id;
        pagesUi.projectFilter = '';
        pagesUi.propsOpen = true;
        openOrActivate('pages');
        const pt = findTab('pages');
        if (pt) { rebuildPane(pt); showActivePane(); }
        renderSidebar();
        renderInspector();
        showToast(`Created note "${d.page.title}"`);
        return;
      }
    }
    const id = uid('note');
    const now = new Date().toISOString();
    wikiPages.unshift({
      id, title: defaultTitle, icon: 'doc', group: defaultGroup, summary: '',
      projectId, linkedProjectIds: projectId ? [projectId] : [],
      topics: defaultTopics, tags: defaultTopics,
      linkedResourceIds: [], linkedPageIds: [],
      pinned: false, locked: false, visibility: 'team',
      createdAt: now, updatedAt: now, updatedBy: authUser?.id || 'local',
    });
    pageMarkdownCache.set(id, md);
    pagesUi.activePageId = id;
    pagesUi.propsOpen = true;
    openOrActivate('pages');
    const pt = findTab('pages');
    if (pt) { rebuildPane(pt); showActivePane(); }
    renderSidebar();
    renderInspector();
  }

  async function mountPagesPaneEditor(tab: IdeTab, pane: HTMLElement) {
    const host = pane.querySelector<HTMLElement>('[data-notion-editor-mount]');
    if (!host) return;
    const pageId = host.dataset.notionEditorMount!;
    const existingEd = mountedEditors.get(tab.id);
    if (existingEd) {
      mountedEditors.delete(tab.id);
      await existingEd.destroy();
    }

    let md = pageMarkdownCache.get(pageId);
    if (md === undefined && serverAvailable) {
      try {
        const r = await fetch(`/api/pages/${encodeURIComponent(pageId)}`);
        if (r.ok) {
          const d = await r.json();
          const fetchedMd = String(d.markdown || '');
          md = fetchedMd;
          pageMarkdownCache.set(pageId, fetchedMd);
        }
      } catch {}
    }
    const initialMd = md ?? `# ${wikiPages.find((p) => p.id === pageId)?.title || 'Page'}\n`;
    if (!host.isConnected) return;
    host.innerHTML = '';

    try {
      const pageMeta = wikiPages.find((p) => p.id === pageId);
      const editor = await mountNotionEditor({
        root: host,
        initialMarkdown: initialMd,
        theme: state.theme,
        readonly: Boolean(pageMeta?.locked),
        onChange: (nextMd) => {
          pageMarkdownCache.set(pageId, nextMd);
          setPageSaveBadge('dirty');
          if (pageAutosaveTimer) window.clearTimeout(pageAutosaveTimer);
          pageAutosaveTimer = window.setTimeout(() => {
            void savePagePatch(pageId, { markdown: nextMd });
          }, 700);
        },
      });
      if (!host.isConnected) {
        await editor.destroy();
        return;
      }
      mountedEditors.set(tab.id, editor);
      setPageSaveBadge(serverAvailable ? 'saved' : 'local-only');
    } catch {
      // Graceful Markdown textarea fallback if browser lacks an editor feature
      host.innerHTML = `<textarea class="ide-textarea mono" style="width:100%;min-height:420px;border:none;border-radius:0;" data-fallback-md>${esc(initialMd)}</textarea>`;
      host.querySelector<HTMLTextAreaElement>('[data-fallback-md]')?.addEventListener('input', (e) => {
        const val = (e.currentTarget as HTMLTextAreaElement).value;
        pageMarkdownCache.set(pageId, val);
        setPageSaveBadge('dirty');
        if (pageAutosaveTimer) window.clearTimeout(pageAutosaveTimer);
        pageAutosaveTimer = window.setTimeout(() => void savePagePatch(pageId, { markdown: val }), 700);
      });
    }
  }

  let feedCache: FeedPayload | null = null;
  let feedLoading = false;
  let feedRefreshing = false;
  const feedUi: FeedUiState = {
    viewMode: 'stream',
    search: '',
    kindFilter: '',
    groupFilter: '',
    stackMode: 'burst',
    expandedStacks: new Set(),
    expandedProjects: new Set(),
    selectedMemberKey: '',
    showExternalMembers: false,
    trackerFilter: '',
  };

  const resourcesUi: ResourcesUiState = {
    search: '',
    activeCategory: '__all__',
    activeGroup: '__all__',
    kindFilter: '',
    tagFilter: '',
    projectFilter: '',
    focusItemId: '',
    sortBy: 'starred',
    viewMode: 'list',
  };
  let selectedResProjects = new Set<string>();
  let selectedResPages = new Set<string>();
  let selectedResRelated = new Set<string>();
  let editingResItemIdForPicker = '';
  let ghStarsCache: GitHubStarEntry[] | null = null;
  let ghStarsLoading = false;

  async function loadFeed(force = false) {
    if ((feedCache && !force) || feedLoading) return;
    feedLoading = true;
    try {
      const r = await fetch('/api/feed');
      if (r.ok && r.headers.get('content-type')?.includes('json')) {
        feedCache = (await r.json()) as FeedPayload;
      } else {
        const snap = await fetch('/data/feed.json');
        if (snap.ok && snap.headers.get('content-type')?.includes('json')) {
          feedCache = (await snap.json()) as FeedPayload;
        } else if (!feedCache) {
          feedCache = buildFallbackFeedFromBundle(bundle, getOrderedProjects());
        }
      }
    } catch {
      try {
        const snap = await fetch('/data/feed.json');
        if (snap.ok && snap.headers.get('content-type')?.includes('json')) {
          feedCache = (await snap.json()) as FeedPayload;
        } else if (!feedCache) {
          feedCache = buildFallbackFeedFromBundle(bundle, getOrderedProjects());
        }
      } catch {
        if (!feedCache) feedCache = buildFallbackFeedFromBundle(bundle, getOrderedProjects());
      }
    } finally {
      feedLoading = false;
      const ft = findTab('feed');
      if (ft) {
        rebuildPane(ft);
        if (ft.id === state.activeTabId) showActivePane();
      }
    }
  }

  async function refreshFeedLive() {
    if (feedRefreshing) return;
    feedRefreshing = true;
    const ft = findTab('feed');
    if (ft) { rebuildPane(ft); showActivePane(); }
    try {
      const headers: Record<string, string> = { 'X-OSKA-CSRF': '1' };
      if (ghToken) headers['X-GitHub-Token'] = ghToken;
      const r = await fetch('/api/feed/refresh', { method: 'POST', headers });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        showToast(d.error || (r.status === 404 ? 'Connect a GitHub PAT in /connectors or set GITHUB_TOKEN in Vercel env.' : `Feed sync failed (${r.status})`));
      } else if (d.feed) {
        feedCache = d.feed as FeedPayload;
        showToast(`Synced ${d.fetched ?? 0} live GitHub events${d.persisted === false ? ' (in-memory)' : ''}`);
      }
    } catch {
      showToast('Live sync requires the Node server (pnpm serve)');
    } finally {
      feedRefreshing = false;
      const cur = findTab('feed');
      if (cur) { rebuildPane(cur); if (cur.id === state.activeTabId) showActivePane(); }
    }
  }

  function syncResourcesToServer() {
    if (!serverAvailable) return;
    if (resourcesSyncTimer) window.clearTimeout(resourcesSyncTimer);
    resourcesSyncTimer = window.setTimeout(() => {
      fetch('/api/resources', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1' },
        body: JSON.stringify(state.resourcesLibrary),
      }).catch(() => {});
    }, 250);
  }

  function commitResourcesChange() {
    state.resourcesLibrary = normalizeResources(state.resourcesLibrary, bundle);
    saveState(state);
    syncResourcesToServer();
    renderSidebar();
    const rt = findTab('resources');
    if (rt) {
      rebuildPane(rt);
      if (rt.id === state.activeTabId) showActivePane();
    }
    renderInspector();
  }

  function renderResProjectPicker() {
    const q = (elResProjFilter.value || '').trim().toLowerCase();
    const projs = getOrderedProjects();
    const list = q ? projs.filter((p) => `${p.name} ${p.categoryLabel} ${p.primaryLanguage}`.toLowerCase().includes(q)) : projs;
    elResProjList.innerHTML = list.length
      ? list.map((p) => `<label class="res-proj-opt ${selectedResProjects.has(p.id) ? 'is-checked' : ''}">
          <input type="checkbox" value="${esc(p.id)}" ${selectedResProjects.has(p.id) ? 'checked' : ''} />
          <span class="status-dot status-dot--${esc(p.health)}" aria-hidden="true"></span>
          <span class="res-proj-opt__name">${esc(p.name)}</span>
          <span class="res-proj-opt__cat">${esc(p.categoryLabel)}</span>
        </label>`).join('')
      : '<div style="padding:10px;font-size:12px;color:var(--text-muted);">No matching projects.</div>';
    elResProjList.querySelectorAll<HTMLInputElement>('input[type="checkbox"]').forEach((cb) => {
      cb.addEventListener('change', () => {
        if (cb.checked) selectedResProjects.add(cb.value);
        else selectedResProjects.delete(cb.value);
        cb.closest('.res-proj-opt')?.classList.toggle('is-checked', cb.checked);
      });
    });
  }

  function renderResCrossPickers() {
    elResPagesList.innerHTML = wikiPages.length
      ? wikiPages.map((pg) => `<label class="res-proj-opt ${selectedResPages.has(pg.id) ? 'is-checked' : ''}">
          <input type="checkbox" value="${esc(pg.id)}" ${selectedResPages.has(pg.id) ? 'checked' : ''} />
          <span class="res-proj-opt__name">${esc(pg.title)}</span>
          <span class="res-proj-opt__cat">${esc(pg.group || 'General')}</span>
        </label>`).join('')
      : '<div style="padding:8px;font-size:12px;color:var(--text-muted);">No Pages / Notes yet.</div>';
    elResPagesList.querySelectorAll<HTMLInputElement>('input[type="checkbox"]').forEach((cb) => {
      cb.addEventListener('change', () => {
        if (cb.checked) selectedResPages.add(cb.value);
        else selectedResPages.delete(cb.value);
        cb.closest('.res-proj-opt')?.classList.toggle('is-checked', cb.checked);
      });
    });

    const otherResources = state.resourcesLibrary.items.filter((x) => x.id !== editingResItemIdForPicker);
    elResRelatedList.innerHTML = otherResources.length
      ? otherResources.map((r) => `<label class="res-proj-opt ${selectedResRelated.has(r.id) ? 'is-checked' : ''}">
          <input type="checkbox" value="${esc(r.id)}" ${selectedResRelated.has(r.id) ? 'checked' : ''} />
          <span class="res-proj-opt__name">${esc(r.title)}</span>
          <span class="res-proj-opt__cat">${esc(r.kind)}</span>
        </label>`).join('')
      : '<div style="padding:8px;font-size:12px;color:var(--text-muted);">No other resources yet.</div>';
    elResRelatedList.querySelectorAll<HTMLInputElement>('input[type="checkbox"]').forEach((cb) => {
      cb.addEventListener('change', () => {
        if (cb.checked) selectedResRelated.add(cb.value);
        else selectedResRelated.delete(cb.value);
        cb.closest('.res-proj-opt')?.classList.toggle('is-checked', cb.checked);
      });
    });
  }

  function openResourceEditorModal(editingItemId?: string, preset?: { categoryId?: string; kind?: ResourceKind }) {
    const existing = editingItemId ? state.resourcesLibrary.items.find((i) => i.id === editingItemId) : undefined;
    editingResItemIdForPicker = existing?.id || '';
    elResEditorForm.reset();
    (elResEditorForm.elements.namedItem('editingItemId') as HTMLInputElement).value = existing?.id || '';
    (elResEditorForm.elements.namedItem('title') as HTMLInputElement).value = existing?.title || '';
    (elResEditorForm.elements.namedItem('url') as HTMLInputElement).value = existing?.url || '';

    const catSel = document.getElementById('res-editor-category-select') as HTMLSelectElement;
    const defaultCat = preset?.categoryId
      || existing?.categoryId
      || (!resourcesUi.activeCategory.startsWith('__') ? resourcesUi.activeCategory : state.resourcesLibrary.categories[0]?.id || 'skills');
    catSel.innerHTML = state.resourcesLibrary.categories
      .map((c) => `<option value="${esc(c.id)}" ${c.id === defaultCat ? 'selected' : ''}>${esc(c.name)}</option>`)
      .join('');

    const kindSel = elResEditorForm.elements.namedItem('kind') as HTMLSelectElement;
    kindSel.value = preset?.kind || existing?.kind || (defaultCat === 'papers' ? 'paper' : defaultCat === 'skills' ? 'skill' : defaultCat === 'specs' ? 'spec' : 'repo');

    const grpSel = document.getElementById('res-editor-group-select') as HTMLSelectElement;
    const matchingGrp = state.resourcesLibrary.groups.find((g) => g.categoryId === defaultCat)?.id;
    const defaultGrp = existing?.groupId
      || (!resourcesUi.activeGroup.startsWith('__') ? resourcesUi.activeGroup : matchingGrp)
      || state.resourcesLibrary.groups[0]?.id
      || 'general';
    grpSel.innerHTML = state.resourcesLibrary.groups
      .map((g) => `<option value="${esc(g.id)}" ${g.id === defaultGrp ? 'selected' : ''}>${esc(g.name)}</option>`)
      .join('');

    (elResEditorForm.elements.namedItem('authors') as HTMLInputElement).value = existing?.authors || '';
    (elResEditorForm.elements.namedItem('year') as HTMLInputElement).value = existing?.year || '';
    (elResEditorForm.elements.namedItem('venue') as HTMLInputElement).value = existing?.venue || '';
    (elResEditorForm.elements.namedItem('description') as HTMLTextAreaElement).value = existing?.description || '';
    (elResEditorForm.elements.namedItem('usageNote') as HTMLInputElement).value = existing?.usageNote || '';
    (elResEditorForm.elements.namedItem('tags') as HTMLInputElement).value = (existing?.tags || []).join(', ');
    (elResEditorForm.elements.namedItem('starred') as HTMLInputElement).checked = Boolean(existing?.starred);

    selectedResProjects = new Set(existing?.linkedProjectIds || (resourcesUi.projectFilter ? [resourcesUi.projectFilter] : []));
    selectedResPages = new Set(existing?.linkedPageIds || []);
    selectedResRelated = new Set(existing?.relatedResourceIds || []);
    elResProjFilter.value = '';
    renderResProjectPicker();
    renderResCrossPickers();
    elResEditorTitle.textContent = existing
      ? `Edit: ${existing.title}`
      : preset?.kind === 'paper' ? 'Add Research Paper Reference' : 'Add Resource';
    elResEditorBackdrop.hidden = false;
    enhanceSelects(elResEditorForm);
    syncCustomSelect(catSel);
    syncCustomSelect(kindSel);
    syncCustomSelect(grpSel);
    (elResEditorForm.elements.namedItem('title') as HTMLInputElement).focus();
  }

  function openResCatEditorModal(editingCategoryId?: string) {
    const existing = editingCategoryId ? state.resourcesLibrary.categories.find((c) => c.id === editingCategoryId) : undefined;
    elResCatForm.reset();
    (elResCatForm.elements.namedItem('editingCategoryId') as HTMLInputElement).value = existing?.id || '';
    (elResCatForm.elements.namedItem('name') as HTMLInputElement).value = existing?.name || '';
    const colSel = elResCatForm.elements.namedItem('color') as HTMLSelectElement;
    const icoSel = elResCatForm.elements.namedItem('icon') as HTMLSelectElement;
    colSel.value = existing?.color || 'purple';
    icoSel.value = existing?.icon || 'bookmark';
    (elResCatForm.elements.namedItem('description') as HTMLTextAreaElement).value = existing?.description || '';
    elResCatTitle.textContent = existing ? `Edit Category: ${existing.name}` : 'New Resource Category';
    elResCatDeleteBtn.hidden = !existing || state.resourcesLibrary.categories.length <= 1;
    elResCatBackdrop.hidden = false;
    enhanceSelects(elResCatForm);
    syncCustomSelect(colSel);
    syncCustomSelect(icoSel);
    (elResCatForm.elements.namedItem('name') as HTMLInputElement).focus();
  }

  function openResGroupEditorModal(editingGroupId?: string) {
    const existing = editingGroupId ? state.resourcesLibrary.groups.find((g) => g.id === editingGroupId) : undefined;
    elResGroupForm.reset();
    (elResGroupForm.elements.namedItem('editingGroupId') as HTMLInputElement).value = existing?.id || '';
    (elResGroupForm.elements.namedItem('name') as HTMLInputElement).value = existing?.name || '';
    const catSel = document.getElementById('res-grp-cat-select') as HTMLSelectElement;
    const defaultCat = existing?.categoryId || (!resourcesUi.activeCategory.startsWith('__') ? resourcesUi.activeCategory : state.resourcesLibrary.categories[0]?.id || 'skills');
    catSel.innerHTML = state.resourcesLibrary.categories
      .map((c) => `<option value="${esc(c.id)}" ${c.id === defaultCat ? 'selected' : ''}>${esc(c.name)}</option>`)
      .join('');
    const colSel = elResGroupForm.elements.namedItem('color') as HTMLSelectElement;
    const icoSel = elResGroupForm.elements.namedItem('icon') as HTMLSelectElement;
    colSel.value = existing?.color || 'blue';
    icoSel.value = existing?.icon || 'bookmark';
    (elResGroupForm.elements.namedItem('description') as HTMLTextAreaElement).value = existing?.description || '';
    elResGroupTitle.textContent = existing ? `Edit Group: ${existing.name}` : 'New Resource Group';
    elResGroupDeleteBtn.hidden = !existing || state.resourcesLibrary.groups.length <= 1;
    elResGroupBackdrop.hidden = false;
    enhanceSelects(elResGroupForm);
    syncCustomSelect(catSel);
    syncCustomSelect(colSel);
    syncCustomSelect(icoSel);
    (elResGroupForm.elements.namedItem('name') as HTMLInputElement).focus();
  }

  function renderGitHubStarsList() {
    if (ghStarsLoading) {
      elGhStarsList.innerHTML = '<div style="padding:18px;text-align:center;color:var(--text-muted);font-size:13px;">Fetching your starred repositories from GitHub…</div>';
      elGhStarsCount.textContent = '';
      return;
    }
    const stars = ghStarsCache || [];
    if (stars.length === 0) {
      elGhStarsList.innerHTML = '<div style="padding:18px;text-align:center;color:var(--text-muted);font-size:13px;">No starred repos returned. Ensure the local Node server is running with GitHub CLI or a PAT connected.</div>';
      elGhStarsCount.textContent = '0 starred repos';
      return;
    }
    const q = (elGhStarsSearch.value || '').trim().toLowerCase();
    const skillsOnly = elGhStarsSkillsOnly.checked;
    const existingUrls = new Set(state.resourcesLibrary.items.map((i) => i.url.toLowerCase()));
    const filtered = stars.filter((s) => {
      if (skillsOnly && s.suggestedKind !== 'skill') return false;
      if (q && !`${s.fullName} ${s.description} ${s.language} ${s.topics.join(' ')}`.toLowerCase().includes(q)) return false;
      return true;
    });
    elGhStarsCount.textContent = `Showing ${Math.min(filtered.length, 60)} of ${filtered.length} (${stars.length} total starred)`;
    elGhStarsList.innerHTML = filtered.slice(0, 60).map((s) => {
      const added = existingUrls.has(s.url.toLowerCase());
      return `<div class="tax-row">
        <div class="tax-row__main">
          <div class="tax-row__text">
            <div class="tax-row__name">
              <span class="feed-pill feed-pill--${s.suggestedKind === 'skill' ? 'purple' : 'accent'}">${s.suggestedKind === 'skill' ? 'Skill' : 'Repo'}</span>
              <a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer" style="color:var(--text-primary);font-weight:600;text-decoration:none;">${esc(s.fullName)}</a>
              <span class="mono" style="font-size:11px;color:var(--text-muted);">★ ${s.starsCount.toLocaleString()}</span>
              ${s.language ? `<span class="stage-pill">${esc(s.language)}</span>` : ''}
            </div>
            ${s.description ? `<div class="tax-row__desc">${esc(s.description)}</div>` : ''}
          </div>
        </div>
        <div class="tax-row__actions">
          <button type="button" class="ide-btn ${added ? 'ide-btn--bordered' : 'ide-btn--primary'}" data-import-star="${esc(s.fullName)}" ${added ? 'disabled' : ''}>${added ? '✓ Added' : '+ Add'}</button>
        </div>
      </div>`;
    }).join('');
    elGhStarsList.querySelectorAll<HTMLButtonElement>('[data-import-star]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const star = stars.find((x) => x.fullName === btn.dataset.importStar);
        if (!star) return;
        const targetGroup = elGhStarsGroup.value || state.resourcesLibrary.groups[0]?.id || 'general';
        const targetProj = elGhStarsProject.value;
        const tags = Array.from(new Set([
          ...star.topics.slice(0, 5),
          ...(star.language ? [star.language.toLowerCase()] : []),
          ...(star.suggestedKind === 'skill' ? ['skill'] : []),
        ])).slice(0, 8);
        const targetGrpObj = state.resourcesLibrary.groups.find((g) => g.id === targetGroup);
        state.resourcesLibrary.items.unshift({
          id: uid('res'),
          title: star.fullName,
          url: star.url,
          kind: star.suggestedKind,
          categoryId: star.suggestedKind === 'skill' ? 'skills' : (targetGrpObj?.categoryId || 'repos'),
          groupId: targetGroup,
          description: star.description || `Starred GitHub repository (${star.fullName})`,
          usageNote: star.suggestedKind === 'skill' ? `npx skills@latest add ${star.fullName}` : '',
          tags,
          linkedProjectIds: targetProj ? [targetProj] : [],
          linkedPageIds: [],
          relatedResourceIds: [],
          starred: true,
          starsCount: star.starsCount,
          addedAt: new Date().toISOString().slice(0, 10),
        });
        commitResourcesChange();
        showToast(`Imported ${star.fullName}`);
        renderGitHubStarsList();
      });
    });
  }

  async function openGitHubStarsModal() {
    const defaultGrp = !resourcesUi.activeGroup.startsWith('__') ? resourcesUi.activeGroup : state.resourcesLibrary.groups[0]?.id || 'general';
    elGhStarsGroup.innerHTML = state.resourcesLibrary.groups
      .map((g) => `<option value="${esc(g.id)}" ${g.id === defaultGrp ? 'selected' : ''}>${esc(g.name)}</option>`)
      .join('');
    elGhStarsProject.innerHTML = `<option value="">None (link later)</option>` +
      getOrderedProjects().map((p) => `<option value="${esc(p.id)}" ${resourcesUi.projectFilter === p.id ? 'selected' : ''}>${esc(p.name)} (${esc(p.categoryLabel)})</option>`).join('');
    elGhStarsSearch.value = '';
    elGhStarsSkillsOnly.checked = false;
    elGhStarsBackdrop.hidden = false;
    enhanceSelects(elGhStarsBackdrop);
    syncCustomSelect(elGhStarsGroup);
    syncCustomSelect(elGhStarsProject);

    if (!ghStarsCache) {
      ghStarsLoading = true;
      renderGitHubStarsList();
      try {
        const headers: Record<string, string> = {};
        if (ghToken) headers['X-GitHub-Token'] = ghToken;
        const r = await fetch('/api/github/stars', { headers });
        if (r.ok) {
          const d = await r.json();
          ghStarsCache = Array.isArray(d.stars) ? d.stars : [];
        } else {
          ghStarsCache = [];
        }
      } catch {
        ghStarsCache = [];
      } finally {
        ghStarsLoading = false;
      }
    }
    renderGitHubStarsList();
    elGhStarsSearch.focus();
  }

  function showToast(message: string, opts?: { actionLabel?: string; onAction?: () => void; durationMs?: number }) {
    if (!elToastStack) return;
    const toast = document.createElement('div');
    toast.className = 'ide-toast';
    toast.setAttribute('role', 'status');
    const msgEl = document.createElement('span');
    msgEl.className = 'ide-toast__msg';
    msgEl.textContent = message;
    toast.appendChild(msgEl);
    if (opts?.actionLabel && opts.onAction) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ide-toast__action';
      btn.textContent = opts.actionLabel;
      btn.addEventListener('click', () => {
        opts.onAction?.();
        toast.remove();
      });
      toast.appendChild(btn);
    }
    elToastStack.appendChild(toast);
    window.setTimeout(() => {
      toast.classList.add('is-leaving');
      window.setTimeout(() => toast.remove(), 180);
    }, opts?.durationMs ?? 2800);
  }

  function positionCtxMenu(x: number, y: number) {
    elCtxMenu.hidden = false;
    elCtxMenu.style.left = '0px';
    elCtxMenu.style.top = '0px';
    const rect = elCtxMenu.getBoundingClientRect();
    const left = Math.max(8, Math.min(x, window.innerWidth - rect.width - 8));
    const top = Math.max(8, Math.min(y, window.innerHeight - rect.height - 8));
    elCtxMenu.style.left = `${left}px`;
    elCtxMenu.style.top = `${top}px`;
  }

  function hydrateCodeCopy(container: HTMLElement) {
    container.querySelectorAll<HTMLPreElement>('pre').forEach((pre) => {
      if (pre.classList.contains('mermaid') || pre.closest('.mermaid-box') || pre.dataset.copyWired === '1') return;
      pre.dataset.copyWired = '1';
      pre.classList.add('code-block-pre');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'code-copy-btn';
      btn.setAttribute('aria-label', 'Copy code');
      btn.innerHTML = `${ICONS.copy}<span>Copy</span>`;
      btn.addEventListener('click', async () => {
        const codeText = pre.querySelector('code')?.textContent ?? pre.textContent ?? '';
        try {
          await navigator.clipboard.writeText(codeText.replace(/Copy$|Copied$/, '').trim());
          btn.classList.add('is-copied');
          btn.innerHTML = `${ICONS.check}<span>Copied</span>`;
          window.setTimeout(() => {
            btn.classList.remove('is-copied');
            btn.innerHTML = `${ICONS.copy}<span>Copy</span>`;
          }, 1600);
        } catch {}
      });
      pre.appendChild(btn);
    });
  }

  async function ensureProjectPapers(projectId: string, force = false) {
    if (!force && papersLoaded.has(projectId)) return;
    papersLoaded.add(projectId);
    try {
      const r = await fetch(`/api/projects/${encodeURIComponent(projectId)}/papers`);
      if (!r.ok) {
        if (r.status === 401 || r.status === 403) papersLoaded.delete(projectId);
        return;
      }
      const data = (await r.json()) as IdeProjectPapersState;
      papersCache.set(projectId, data);
      const tab = state.tabs.find((t) => t.kind === 'project' && t.projectId === projectId);
      if (tab && tab.projectSection === 'paper') {
        rebuildPane(tab);
        if (tab.id === state.activeTabId) showActivePane();
      }
    } catch {
      // Running in static astro preview without Node server API
    }
  }

  function openUploadPaperModal(projectId: string) {
    elPaperUploadForm.reset();
    (elPaperUploadForm.elements.namedItem('projectId') as HTMLInputElement).value = projectId;
    elPaperUploadStatus.textContent = serverAvailable
      ? ''
      : 'Uploading requires the local Node 22 server (pnpm serve).';
    elPaperUploadBackdrop.hidden = false;
  }

  interface AuthUser { id: string; role: 'superadmin' | 'team'; displayLabel: string; mustResetPasswordOnFirstLogin: boolean; disabled: boolean; permissions: string[]; }
  let serverAvailable = false;
  let serverGithubConfigured = false;
  let authUser: AuthUser | null = null;

  function updateAuthButton() {
    if (!elAuthBtn) return;
    if (authUser) {
      elAuthBtn.textContent = `@${authUser.id}${authUser.role === 'superadmin' ? ' ★' : ''}`;
      elAuthBtn.title = `Signed in as ${authUser.id} (${authUser.role})`;
    } else {
      elAuthBtn.textContent = serverAvailable ? 'Sign in' : 'Local';
      elAuthBtn.title = serverAvailable ? 'Sign in to OSKA Wiki' : 'Running in static preview mode (run pnpm serve for auth/RBAC)';
    }
  }

  function openAuthModal(forceReset = false) {
    if (!serverAvailable) {
      elAuthContent.innerHTML = `<h2 style="margin:0;font-size:16px;">Static Preview Mode</h2><p style="font-size:13px;color:var(--text-secondary);">Start the production server to enable RBAC login, server-persisted edits, per-user workspace sync, and the audit log:</p><pre style="background:var(--bg-code);border:1px solid var(--border);border-radius:6px;padding:10px;font-size:12px;">pnpm rbac:bootstrap\npnpm serve</pre><div style="display:flex;justify-content:flex-end;"><button type="button" class="ide-btn ide-btn--bordered" data-auth-close>Close</button></div>`;
      elAuthContent.querySelector('[data-auth-close]')?.addEventListener('click', () => { elAuthBackdrop.hidden = true; });
      elAuthBackdrop.hidden = false;
      return;
    }

    if (authUser && (forceReset || authUser.mustResetPasswordOnFirstLogin)) {
      const mandatory = authUser.mustResetPasswordOnFirstLogin;
      elAuthContent.innerHTML = `<h2 style="margin:0;font-size:16px;">${mandatory ? 'Reset Temporary Password (Required)' : 'Change Password'}</h2><p style="font-size:12.5px;color:var(--text-secondary);margin:0;">Account: <strong>@${esc(authUser.id)}</strong> · Minimum 12 characters.</p><form id="auth-reset-form" style="display:flex;flex-direction:column;gap:10px;margin-top:8px;">${mandatory ? '' : '<div class="form-field"><label>Current Password</label><input type="password" name="currentPassword" class="ide-input" required autocomplete="current-password" /></div>'}<div class="form-field"><label>New Password (12+ chars)</label><input type="password" name="newPassword" class="ide-input" required minlength="12" autocomplete="new-password" /></div><div id="auth-err" style="font-size:12px;color:var(--status-danger);"></div><div style="display:flex;justify-content:flex-end;gap:8px;">${mandatory ? '' : '<button type="button" class="ide-btn ide-btn--bordered" data-auth-close>Cancel</button>'}<button type="submit" class="ide-btn ide-btn--primary">Update Password</button></div></form>`;
      elAuthContent.querySelector('[data-auth-close]')?.addEventListener('click', () => { elAuthBackdrop.hidden = true; });
      elAuthContent.querySelector('#auth-reset-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget as HTMLFormElement);
        const r = await fetch('/api/auth/reset-password', {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1' },
          body: JSON.stringify({ currentPassword: fd.get('currentPassword'), newPassword: fd.get('newPassword') }),
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) { const err = elAuthContent.querySelector('#auth-err'); if (err) err.textContent = d.error || 'Reset failed'; return; }
        authUser = d.user;
        updateAuthButton();
        elAuthBackdrop.hidden = true;
        await hydrateFromServer();
      });
      elAuthBackdrop.hidden = false;
      return;
    }

    if (authUser) {
      elAuthContent.innerHTML = `<h2 style="margin:0;font-size:16px;">Account: @${esc(authUser.id)}</h2><p style="font-size:13px;color:var(--text-secondary);">Role: <code>${esc(authUser.role)}</code> · Server workspace sync active.</p><div style="display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;"><button type="button" class="ide-btn ide-btn--bordered" data-auth-change-pw>Change Password</button><button type="button" class="ide-btn ide-btn--bordered ide-btn--danger" data-auth-logout>Sign out</button><button type="button" class="ide-btn ide-btn--primary" data-auth-close>Done</button></div>`;
      elAuthContent.querySelector('[data-auth-close]')?.addEventListener('click', () => { elAuthBackdrop.hidden = true; });
      elAuthContent.querySelector('[data-auth-change-pw]')?.addEventListener('click', () => openAuthModal(true));
      elAuthContent.querySelector('[data-auth-logout]')?.addEventListener('click', async () => {
        await fetch('/api/auth/logout', { method: 'POST', headers: { 'X-OSKA-CSRF': '1' } });
        authUser = null;
        syncServerWorkspace = null;
        updateAuthButton();
        elAuthBackdrop.hidden = true;
        const opsTab = findTab('operations');
        if (opsTab) { rebuildPane(opsTab); showActivePane(); }
      });
      elAuthBackdrop.hidden = false;
      return;
    }

    elAuthContent.innerHTML = `<h2 style="margin:0;font-size:16px;">Sign in to OSKA Wiki</h2><p style="font-size:12.5px;color:var(--text-secondary);margin:0;">Accounts: <code>inkesk</code> (superadmin), <code>harsh</code>, <code>kushagra</code>, <code>anveshna</code>, <code>vanshika</code>.</p><form id="auth-login-form" style="display:flex;flex-direction:column;gap:10px;margin-top:8px;"><div class="form-field"><label>User ID</label><input type="text" name="username" class="ide-input" required autocomplete="username" placeholder="inkesk" /></div><div class="form-field"><label>Password</label><input type="password" name="password" class="ide-input" required autocomplete="current-password" /></div><div id="auth-err" style="font-size:12px;color:var(--status-danger);"></div><div style="display:flex;justify-content:flex-end;gap:8px;"><button type="button" class="ide-btn ide-btn--bordered" data-auth-close>Cancel</button><button type="submit" class="ide-btn ide-btn--primary">Sign in</button></div></form>`;
    elAuthContent.querySelector('[data-auth-close]')?.addEventListener('click', () => { elAuthBackdrop.hidden = true; });
    elAuthContent.querySelector('#auth-login-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget as HTMLFormElement);
      const r = await fetch('/api/auth/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1' },
        body: JSON.stringify({ username: fd.get('username'), password: fd.get('password') }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { const err = elAuthContent.querySelector('#auth-err'); if (err) err.textContent = d.error || 'Sign in failed'; return; }
      authUser = d.user;
      updateAuthButton();
      if (authUser?.mustResetPasswordOnFirstLogin) { openAuthModal(true); return; }
      elAuthBackdrop.hidden = true;
      await hydrateFromServer();
    });
    elAuthBackdrop.hidden = false;
  }

  async function hydrateFromServer() {
    try {
      const [editsRes, taxRes, resLibRes, tasksRes, pagesRes, customRes] = await Promise.all([
        fetch('/api/projects/edits').catch(() => null),
        fetch('/api/taxonomy').catch(() => null),
        fetch('/api/resources').catch(() => null),
        fetch('/api/tasks').catch(() => null),
        fetch('/api/pages').catch(() => null),
        fetch('/api/projects/custom').catch(() => null),
      ]);
      if (customRes && customRes.ok) {
        const { projects: customList } = await customRes.json();
        if (Array.isArray(customList)) {
          const existingIds = new Set(bundle.projects.map((p) => p.id));
          for (const cp of customList) {
            if (cp && cp.id && !existingIds.has(cp.id)) {
              bundle.projects.push(cp);
              existingIds.add(cp.id);
              detailCache.set(cp.id, cp);
              detailStatus.set(cp.id, 'loaded');
            }
          }
        }
      }
      if (editsRes && editsRes.ok) {
        const { edits } = await editsRes.json();
        if (edits && typeof edits === 'object') {
          state.localEdits = { ...state.localEdits, ...edits };
        }
      }
      if (taxRes && taxRes.ok) {
        const { taxonomy } = await taxRes.json();
        if (taxonomy && Array.isArray(taxonomy.groups) && taxonomy.groups.length > 0) {
          state.taxonomy = normalizeTaxonomy(taxonomy, bundle);
          collapsedSidebarGroups.clear();
          collapsedSidebarGroups.add('library');
          state.taxonomy.groups.filter((g) => g.collapsedByDefault).forEach((g) => collapsedSidebarGroups.add(g.id));
          const refreshedSpec = routeToSpec(window.location.pathname, bundle, state.taxonomy);
          if (refreshedSpec.kind === 'category' && refreshedSpec.categoryId && state.activeTabId === 'feed') {
            openOrActivate('category', { categoryId: refreshedSpec.categoryId, replaceUrl: true });
          }
        }
      }
      if (resLibRes && resLibRes.ok) {
        const { resources } = await resLibRes.json();
        if (resources && Array.isArray(resources.groups) && resources.groups.length > 0) {
          state.resourcesLibrary = normalizeResources(resources, bundle);
        }
      }
      if (tasksRes && tasksRes.ok) {
        const { tasks } = await tasksRes.json();
        if (tasks && Array.isArray(tasks.lists) && tasks.lists.length > 0) {
          state.tasksState = normalizeTasks(tasks, bundle);
        }
      }
      if (pagesRes && pagesRes.ok) {
        const { pages } = await pagesRes.json();
        if (Array.isArray(pages)) {
          wikiPages = pages;
          if (!wikiPages.some((p) => p.id === pagesUi.activePageId)) {
            pagesUi.activePageId = wikiPages[0]?.id || '';
          }
        }
      }
      if (authUser) {
        const wsRes = await fetch('/api/workspace');
        if (wsRes.ok) {
          const { workspace } = await wsRes.json();
          if (workspace && Array.isArray(workspace.tabs) && workspace.tabs.length > 0) {
            state = {
              ...state,
              ...workspace,
              taxonomy: state.taxonomy, // server /api/taxonomy is canonical across team
              resourcesLibrary: state.resourcesLibrary, // server /api/resources is canonical across team
              tasksState: state.tasksState, // server /api/tasks is canonical across team
              localEdits: { ...workspace.localEdits, ...state.localEdits },
            };
          }
        }
        syncServerWorkspace = (s: IdePersistedState) => {
          fetch('/api/workspace', {
            method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1' },
            body: JSON.stringify({ theme: s.theme, tabs: s.tabs, groups: s.groups, connectors: s.connectors, resources: s.resources }),
          }).catch(() => {});
        };
      }
      // Retry any lazy project dossiers & research papers that may have returned 401 before login
      detailStatus.forEach((v, k) => { if (v === 'error') detailStatus.delete(k); });
      papersLoaded.clear();
      void loadFeed(true);
      updateQuickTasksBadge();
      mountedEditors.forEach((ed) => { void ed.destroy(); }); mountedEditors.clear();
      paneEls.forEach((el) => el.remove()); paneEls.clear();
      applyTheme(); applyChrome(); renderTabs(); renderSidebar(); showActivePane(); renderInspector();
      const active = getActiveTab();
      if (active && active.kind === 'project' && active.projectId && active.projectSection === 'paper') {
        ensureProjectPapers(active.projectId, true);
      }
      const opsTab = findTab('operations');
      if (opsTab) loadAdminConsole();
    } catch {}
  }

  function renderTeamPatTableHtml(members: any[]): string {
    return `<div class="data-table-wrap"><table class="data-table"><thead><tr><th>Account</th><th>GitHub</th><th>PAT Status (masked)</th><th>PRs / Rev / Issues</th><th>Sessions</th><th>Recent Activity</th></tr></thead><tbody>
      ${members.map((m: any) => {
        const pat = m.pat || {};
        const patHtml = pat.configured
          ? `<span style="color:var(--status-ok);font-weight:600;">Connected</span> <span class="mono" style="font-size:11px;">${esc(pat.maskedHint || '')}</span><div style="font-size:11px;color:var(--text-muted);">${esc(pat.source)}${pat.tokenType ? ` · ${esc(pat.tokenType)}` : ''}${pat.githubLogin ? ` · @${esc(pat.githubLogin)}` : ''}${pat.expiresAt ? ` · exp ${esc(String(pat.expiresAt).slice(0, 10))}` : ''}</div>`
          : `<span style="color:var(--text-muted);">Not connected</span><div style="font-size:11px;color:var(--text-muted);">Verify PAT in Connectors</div>`;
        const metricsHtml = m.aliasOf
          ? `<span class="mono" style="color:var(--text-muted);font-size:11.5px;">Alias of @${esc(m.aliasOf)}</span>`
          : `<span class="mono" style="font-size:11.5px;"><strong>${m.metrics?.prsOpen ?? 0}</strong> open / ${m.metrics?.prsMerged ?? 0} merged · <strong>${m.metrics?.prsReviewedByThem ?? 0}</strong> rev · <strong>${m.metrics?.issuesOpen ?? 0}</strong> iss</span>`;
        const recent = Array.isArray(m.recentActions) && m.recentActions.length > 0
          ? `<span class="mono" style="font-size:11px;color:var(--text-muted);">${esc(m.recentActions[0].action)}${m.recentActions[0].number ? ` #${esc(String(m.recentActions[0].number))}` : ''}</span>`
          : `<span style="font-size:11px;color:var(--text-muted);">—</span>`;
        return `<tr>
          <td><strong class="mono">${esc(m.id)}</strong><div style="font-size:11px;color:var(--text-muted);">${esc(m.role)}${m.disabled ? ' · <span style="color:var(--status-danger);">Disabled</span>' : ''}</div></td>
          <td class="mono" style="font-size:12px;">@${esc(m.githubHandle || m.id)}${m.aliasOf ? `<div style="font-size:10.5px;color:var(--text-muted);">→ @${esc(m.aliasOf)}</div>` : ''}</td>
          <td>${patHtml}</td>
          <td>${metricsHtml}</td>
          <td class="mono">${m.activeSessions ?? 0}</td>
          <td>${recent}</td>
        </tr>`;
      }).join('')}
    </tbody></table></div>`;
  }

  async function loadInkeskTeamOverview(slot: HTMLElement | null) {
    if (!slot) return;
    if (!serverAvailable || !authUser || authUser.role !== 'superadmin') {
      slot.innerHTML = `<div class="trk-expand__lbl">${ICONS.shield} Team RBAC &amp; PAT Directory (Superadmin)</div>
        <div class="trk-empty" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
          <span>${authUser ? `Signed in as <code>@${esc(authUser.id)}</code> (<code>${esc(authUser.role)}</code>). Team PAT status, sessions, and audit details are visible only to <code>inkesk</code> (superadmin).` : 'Sign in as <code>inkesk</code> (superadmin) to view every RBAC member’s masked PAT status, active sessions, and GitHub audit activity.'}</span>
          ${!authUser && serverAvailable ? `<button type="button" class="ide-btn ide-btn--bordered" data-open-auth-inline>Sign in as inkesk</button>` : ''}
        </div>`;
      slot.querySelector('[data-open-auth-inline]')?.addEventListener('click', () => openAuthModal(false));
      return;
    }
    slot.innerHTML = `<div class="trk-expand__lbl">${ICONS.shield} Team RBAC &amp; PAT Directory (Superadmin)</div><div class="trk-empty">Loading team &amp; PAT status…</div>`;
    const res = await fetch('/api/admin/team-overview');
    if (!res.ok) {
      slot.innerHTML = `<div class="trk-expand__lbl">${ICONS.shield} Team RBAC &amp; PAT Directory (Superadmin)</div><div class="trk-empty" style="color:var(--status-danger);">Failed to load team overview (${res.status}).</div>`;
      return;
    }
    const data = await res.json();
    const members = Array.isArray(data.members) ? data.members : [];
    slot.innerHTML = `<div class="trk-expand__lbl">${ICONS.shield} Team RBAC &amp; PAT Directory (${members.length}) · masked metadata only, raw tokens never stored</div>
      ${renderTeamPatTableHtml(members)}`;
  }

  async function loadAdminConsole() {
    const slot = document.getElementById('admin-console-slot');
    if (!slot) return;
    if (!serverAvailable) {
      slot.innerHTML = `<p style="margin:0;color:var(--text-muted);font-size:13px;">Admin console requires the Node 22 server (<code>pnpm rbac:bootstrap</code> then <code>pnpm serve</code>).</p>`;
      return;
    }
    if (!authUser || authUser.role !== 'superadmin') {
      slot.innerHTML = `<p style="margin:0;color:var(--text-muted);font-size:13px;">${authUser ? `Signed in as <code>@${esc(authUser.id)}</code> (<code>${esc(authUser.role)}</code>). User &amp; audit management is restricted to <code>inkesk</code> (superadmin).` : 'Sign in as superadmin (<code>inkesk</code>) to manage accounts and view the audit log.'}</p>`;
      return;
    }
    slot.innerHTML = '<p style="margin:0;font-size:13px;color:var(--text-muted);">Loading admin data…</p>';
    const [uRes, aRes, tRes] = await Promise.all([
      fetch('/api/admin/users'),
      fetch('/api/admin/audit?limit=40'),
      fetch('/api/admin/team-overview'),
    ]);
    if (!uRes.ok || !aRes.ok) { slot.innerHTML = '<p style="margin:0;color:var(--status-danger);font-size:13px;">Failed loading admin data.</p>'; return; }
    const { users } = await uRes.json();
    const { entries } = await aRes.json();
    const teamData = tRes.ok ? await tRes.json() : { members: [] };
    slot.innerHTML = `
      <div id="admin-temp-pw-box"></div>
      <div class="section-heading"><h2>Team Directory &amp; Masked PAT Status (${(teamData.members || []).length})</h2></div>
      ${renderTeamPatTableHtml(teamData.members || [])}
      <div class="section-heading"><h2>Account Controls</h2></div>
      <div class="data-table-wrap"><table class="data-table"><thead><tr><th>User</th><th>Role</th><th>Status</th><th>Sessions</th><th>Reset Req?</th><th>Actions</th></tr></thead><tbody>
        ${users.map((u: any) => `<tr><td class="mono"><strong>${esc(u.id)}</strong></td><td>${esc(u.role)}</td><td>${u.disabled ? '<span style="color:var(--status-danger);">Disabled</span>' : '<span style="color:var(--status-ok);">Active</span>'}</td><td class="mono">${u.activeSessions}</td><td class="mono">${u.mustResetPasswordOnFirstLogin ? 'Yes' : 'No'}</td><td style="display:flex;gap:6px;flex-wrap:wrap;"><button type="button" class="ide-btn ide-btn--bordered" data-admin-reset="${esc(u.id)}">Reset PW</button>${u.id !== authUser!.id ? `<button type="button" class="ide-btn ide-btn--bordered ${u.disabled ? '' : 'ide-btn--danger'}" data-admin-toggle="${esc(u.id)}" data-admin-next="${u.disabled ? '0' : '1'}">${u.disabled ? 'Enable' : 'Disable'}</button>` : ''}</td></tr>`).join('')}
      </tbody></table></div>
      <div class="section-heading"><h2>Recent Audit Log (${entries.length})</h2></div>
      <div class="data-table-wrap"><table class="data-table"><thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Details</th></tr></thead><tbody>
        ${entries.map((e: any) => `<tr><td class="mono">${esc(String(e.timestamp || '').slice(0, 19).replace('T', ' '))}</td><td class="mono">${esc(e.actor)}</td><td class="mono">${esc(e.action)}</td><td class="mono" style="font-size:11px;color:var(--text-muted);">${esc(Object.entries(e).filter(([k]) => !['timestamp', 'actor', 'action'].includes(k)).map(([k, v]) => `${k}=${v}`).join(' · '))}</td></tr>`).join('')}
      </tbody></table></div>`;
    slot.querySelectorAll<HTMLButtonElement>('[data-admin-toggle]').forEach((b) => {
      b.addEventListener('click', async () => {
        const uid = b.dataset.adminToggle!;
        const disabled = b.dataset.adminNext === '1';
        await fetch('/api/admin/users/status', {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1' },
          body: JSON.stringify({ userId: uid, disabled }),
        });
        loadAdminConsole();
      });
    });
    slot.querySelectorAll<HTMLButtonElement>('[data-admin-reset]').forEach((b) => {
      b.addEventListener('click', async () => {
        const uid = b.dataset.adminReset!;
        const r = await fetch('/api/admin/users/reset', {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1' },
          body: JSON.stringify({ userId: uid }),
        });
        const d = await r.json().catch(() => ({}));
        if (r.ok && d.temporaryPassword) {
          const box = document.getElementById('admin-temp-pw-box');
          if (box) box.innerHTML = `<div class="notice-bar notice-bar--ok"><strong>One-time temporary password for <code>${esc(uid)}</code>:</strong> <code>${esc(d.temporaryPassword)}</code> (shown once — copy now, forced reset on next login).</div>`;
        }
      });
    });
  }

  function openNewIssueModal(projectId: string) {
    const p = getOrderedProjects().find((x) => x.id === projectId);
    const titleIn = elIssueForm.elements.namedItem('title') as HTMLInputElement;
    const bodyIn = elIssueForm.elements.namedItem('body') as HTMLTextAreaElement;
    titleIn.value = p ? `docs(${p.id}): update documentation & verification for ${p.name}` : '';
    bodyIn.value = [
      '## Overview',
      p ? `Update and verify documentation for **${p.name}** (\`${p.repoFullName}\`).` : '',
      '',
      '## Context',
      p ? `- Current stage: ${p.stage}\n- Completeness: ${p.completenessScore}%\n- Where work stopped: ${p.whereWorkStopped}` : '',
      '',
      '## Scope',
      '- Update project metadata / docs inside OSKA Wiki.',
      '',
      '## Acceptance Criteria',
      '- [ ] Verified against source repository.',
      '- [ ] Zero secrets or private content exposed.',
      '',
      '## Before Submitting',
      '- [ ] Searched open issues and PRs for duplicates.',
      '- [ ] Removed all tokens and secrets.',
    ].join('\n');
    const subBtn = document.getElementById('issue-submit-btn') as HTMLButtonElement;
    subBtn.disabled = !ghToken && !serverGithubConfigured;
    subBtn.textContent = ghToken ? `Submit Issue (@${ghUser})` : serverGithubConfigured ? 'Submit Issue (Server Token)' : 'Submit Issue (Needs GitHub Auth)';
    elIssueStatus.textContent = '';
    elIssueBackdrop.hidden = false;
    enhanceSelects(elIssueForm);
  }

  function findGroup(groupId?: string): SidebarGroup | undefined {
    if (!groupId) return undefined;
    return state.taxonomy.groups.find((g) => g.id === groupId);
  }

  async function saveTaxonomyToServerNow(): Promise<{ ok: boolean; error?: string }> {
    if (!serverAvailable) return { ok: false, error: 'Server is not available.' };
    if (taxonomySyncTimer) {
      window.clearTimeout(taxonomySyncTimer);
      taxonomySyncTimer = null;
    }
    try {
      const r = await fetch('/api/taxonomy', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1' },
        body: JSON.stringify(state.taxonomy),
      });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        return { ok: false, error: d.error || `HTTP ${r.status}` };
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
    }
  }

  function syncTaxonomyToServer() {
    if (!serverAvailable) return;
    if (taxonomySyncTimer) window.clearTimeout(taxonomySyncTimer);
    taxonomySyncTimer = window.setTimeout(() => {
      taxonomySyncTimer = null;
      fetch('/api/taxonomy', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1' },
        body: JSON.stringify(state.taxonomy),
      }).catch(() => {});
    }, 250);
  }

  /** Normalizes taxonomy, updates open tab titles/URLs, invalidates dynamic panes, saves & syncs to server */
  function commitTaxonomyChange(opts?: { skipSync?: boolean }) {
    state.taxonomy = normalizeTaxonomy(state.taxonomy, bundle);
    const groupMap = new Map(state.taxonomy.groups.map((g) => [g.id, g]));
    const allProjs = getOrderedProjects(true);
    const projById = new Map(allProjs.map((p) => [p.id, p]));

    for (const t of state.tabs) {
      if (t.kind === 'category' && t.categoryId) {
        const g = groupMap.get(t.categoryId);
        if (g) {
          t.title = groupDisplayText(g);
          t.url = `/projects/${g.id}/`;
        }
      } else if (t.kind === 'project' && t.projectId) {
        const p = projById.get(t.projectId);
        if (p) t.title = p.name;
      }
    }

    // Invalidate dynamic panes so Feed, Home, Category, Handoff, Index, Resources, and open Project headers update live
    for (const t of state.tabs) {
      if (['feed', 'home', 'category', 'handoff-rollup', 'project', 'reference', 'resources'].includes(t.kind)) {
        const old = paneEls.get(t.id);
        if (old) { old.remove(); paneEls.delete(t.id); }
      }
    }

    saveState(state);
    if (!opts?.skipSync) syncTaxonomyToServer();
    renderTabs();
    renderSidebar();
    showActivePane();
    renderInspector();
    const active = getActiveTab();
    if (active) updateTitle(active);
  }

  /** Returns live projects merged with lazy-loaded details, local edits, renames & dynamic sidebar taxonomy */
  function getOrderedProjects(includeHidden = false): IdeProject[] {
    const byId = new Map<string, IdeProject>();
    for (const raw of bundle.projects) {
      const detail = detailCache.get(raw.id);
      const edit = state.localEdits[raw.id];
      const renamed = state.taxonomy.projectRenames[raw.id];
      const merged: IdeProject = detail ? { ...raw, ...detail, detailLoaded: true } : { ...raw };
      const withEdit = edit ? { ...merged, ...edit } : merged;
      byId.set(raw.id, renamed ? { ...withEdit, name: renamed } : withEdit);
    }
    const hiddenSet = new Set(state.taxonomy.hiddenProjectIds);
    const out: IdeProject[] = [];
    const pushed = new Set<string>();
    for (const g of state.taxonomy.groups) {
      const label = groupDisplayText(g);
      for (const id of g.projectIds) {
        const p = byId.get(id);
        if (p && !pushed.has(id) && (includeHidden || !hiddenSet.has(id))) {
          out.push({ ...p, category: g.id, categoryLabel: label });
          pushed.add(id);
        }
      }
    }
    if (includeHidden) {
      for (const id of state.taxonomy.hiddenProjectIds) {
        const p = byId.get(id);
        if (p && !pushed.has(id)) {
          out.push({ ...p, category: 'hidden', categoryLabel: 'Hidden' });
          pushed.add(id);
        }
      }
    }
    for (const p of byId.values()) {
      if (!pushed.has(p.id) && (includeHidden || !hiddenSet.has(p.id))) out.push(p);
    }
    return out;
  }

  function ensureProjectDetail(projectId: string) {
    if (detailStatus.get(projectId) === 'loaded' || detailStatus.get(projectId) === 'loading') return;
    detailStatus.set(projectId, 'loading');
    fetch(`/data/projects/${encodeURIComponent(projectId)}.json`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<IdeProjectDetailPayload>;
      })
      .then((payload) => {
        detailCache.set(projectId, payload);
        detailStatus.set(projectId, 'loaded');
        const tab = state.tabs.find((t) => t.kind === 'project' && t.projectId === projectId);
        if (tab) {
          rebuildPane(tab);
          if (tab.id === state.activeTabId) {
            showActivePane();
            renderInspector();
          }
        }
      })
      .catch(() => {
        detailStatus.set(projectId, 'error');
        const tab = state.tabs.find((t) => t.kind === 'project' && t.projectId === projectId);
        if (tab) rebuildPane(tab);
      });
  }

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme);
    elThemeBtn.innerHTML = state.theme === 'dark' ? ICONS.sun : ICONS.moon;
    elThemeBtn.setAttribute('aria-label', state.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
    try {
      mermaid.initialize({ startOnLoad: false, theme: state.theme === 'dark' ? 'dark' : 'default', securityLevel: 'strict' });
    } catch {}
    mountedEditors.forEach((ed) => ed.setTheme(state.theme));
  }

  function hydrateMermaid(container: HTMLElement) {
    const blocks = Array.from(container.querySelectorAll<HTMLElement>('.mermaid'));
    blocks.forEach((el, idx) => {
      if (el.dataset.rendered === '1') return;
      el.dataset.rendered = '1';
      const src = el.textContent || '';
      const id = `mmd-${Date.now().toString(36)}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
      mermaid.render(id, src).then(({ svg }) => {
        el.innerHTML = svg;
      }).catch(() => {
        // leave readable source if mermaid fails
      });
    });
  }

  function applyChrome() {
    elBody.classList.toggle('no-sidebar', !state.sidebarOpen);
    elBody.classList.toggle('no-inspector', !state.inspectorOpen);
  }

  function getActiveTab(): IdeTab | null {
    return state.tabs.find((t) => t.id === state.activeTabId) || state.tabs[0] || null;
  }

  function sortPinnedFirst() {
    state.tabs.sort((a, b) => (a.pinned === b.pinned ? 0 : a.pinned ? -1 : 1));
  }

  function syncUrl(tab: IdeTab, replace = false) {
    if (!tab.url || window.location.pathname === tab.url) return;
    try {
      if (replace) window.history.replaceState({ tabId: tab.id }, '', tab.url);
      else window.history.pushState({ tabId: tab.id }, '', tab.url);
    } catch {}
  }

  function updateTitle(tab: IdeTab) {
    document.title = `${tab.title} — OSKA Wiki`;
  }

  function findTab(kind: IdeTabKind, categoryId?: ProjectCategory, projectId?: string) {
    if (kind === 'project' && projectId) return state.tabs.find((t) => t.kind === 'project' && t.projectId === projectId);
    if (kind === 'category' && categoryId) return state.tabs.find((t) => t.kind === 'category' && t.categoryId === categoryId);
    return state.tabs.find((t) => t.kind === kind);
  }

  function makeTab(kind: IdeTabKind, opts?: { categoryId?: ProjectCategory; projectId?: string; projectSection?: ProjectSection; paperViewMode?: 'formatted' | 'pdf' }): IdeTab {
    if (kind === 'feed') return defaultFeedTab();
    if (kind === 'home') return defaultHomeTab();
    if (kind === 'category' && opts?.categoryId) {
      const grp = findGroup(opts.categoryId) || state.taxonomy.groups[0];
      const cid = grp?.id || opts.categoryId;
      return { id: `cat-${cid}`, kind: 'category', title: grp ? groupDisplayText(grp) : cid, pinned: false, url: `/projects/${cid}/`, scopeLevel: 'Category', categoryId: cid, scrollTop: 0, filterText: '', filterSelect: '' };
    }
    if (kind === 'project' && opts?.projectId) {
      const p = getOrderedProjects(true).find((x) => x.id === opts.projectId);
      const sec = opts.projectSection || 'overview';
      const pMode = opts.paperViewMode || 'formatted';
      return { id: `proj-${opts.projectId}`, kind: 'project', title: p?.name || opts.projectId, pinned: false, url: projectTabUrl(opts.projectId, sec, pMode), scopeLevel: 'Project', projectId: opts.projectId, projectSection: sec, paperViewMode: pMode, scrollTop: 0 };
    }
    const map: Record<string, { title: string; url: string }> = {
      tasks: { title: 'Tasks', url: '/tasks/' },
      pages: { title: 'Pages / Notes', url: '/pages/' },
      'handoff-rollup': { title: 'Handoff Rollup', url: '/whats-left/' },
      graph: { title: 'Knowledge Graph', url: '/graph/' },
      'research-report': { title: 'Research Report', url: '/research/conversation-report/' },
      candidates: { title: 'Candidates', url: '/research/candidates/' },
      connectors: { title: 'Connectors', url: '/connectors/' },
      resources: { title: 'Resources', url: '/resources/' },
      demos: { title: 'Demonstrations', url: '/demos/' },
      decisions: { title: 'Decisions & ADRs', url: '/decisions/' },
      operations: { title: 'Operations & RBAC', url: '/operations/' },
      conventions: { title: 'Conventions', url: '/conventions/' },
      reference: { title: 'Index (A–Z)', url: '/reference/' },
      glossary: { title: 'Glossary', url: '/reference/glossary/' },
      about: { title: 'About', url: '/about/' },
    };
    const m = map[kind] || { title: 'OSKA Wiki', url: '/' };
    return { id: kind, kind, title: m.title, pinned: false, url: m.url, scopeLevel: 'Global', scrollTop: 0 };
  }

  function openOrActivate(
    kind: IdeTabKind,
    opts?: { categoryId?: ProjectCategory; projectId?: string; projectSection?: ProjectSection; paperViewMode?: 'formatted' | 'pdf'; replaceUrl?: boolean }
  ) {
    let tab = findTab(kind, opts?.categoryId, opts?.projectId);
    if (tab) {
      let dirty = false;
      if (kind === 'project' && opts?.projectSection && tab.projectSection !== opts.projectSection) {
        tab.projectSection = opts.projectSection;
        dirty = true;
      }
      if (kind === 'project' && opts?.paperViewMode && tab.paperViewMode !== opts.paperViewMode) {
        tab.paperViewMode = opts.paperViewMode;
        dirty = true;
      }
      if (kind === 'project' && tab.projectId) {
        tab.url = projectTabUrl(tab.projectId, tab.projectSection, tab.paperViewMode);
      }
      if (dirty) rebuildPane(tab);
    } else {
      tab = makeTab(kind, opts);
      state.tabs.push(tab);
      sortPinnedFirst();
    }
    state.activeTabId = tab.id;
    if (window.innerWidth <= 900) state.sidebarOpen = false;
    saveState(state);
    renderTabs();
    renderSidebar();
    showActivePane();
    renderInspector();
    syncUrl(tab, opts?.replaceUrl);
    updateTitle(tab);
    applyChrome();
  }

  function closeTab(tabId: string) {
    const tab = state.tabs.find((t) => t.id === tabId);
    if (!tab || tab.pinned) return;
    const idx = state.tabs.findIndex((t) => t.id === tabId);
    state.closedTabs.unshift({ ...tab });
    state.closedTabs = state.closedTabs.slice(0, 20);
    removePaneResources(tabId);
    state.tabs = state.tabs.filter((t) => t.id !== tabId);
    if (state.tabs.length === 0) state.tabs = [defaultFeedTab()];
    if (state.activeTabId === tabId) state.activeTabId = state.tabs[Math.min(idx, state.tabs.length - 1)].id;
    saveState(state);
    renderTabs();
    renderSidebar();
    showActivePane();
    renderInspector();
    const active = getActiveTab();
    if (active) { syncUrl(active, true); updateTitle(active); }
  }

  function reopenClosedTab() {
    const last = state.closedTabs.shift();
    if (!last) return;
    if (findTab(last.kind, last.categoryId, last.projectId)) {
      state.activeTabId = findTab(last.kind, last.categoryId, last.projectId)!.id;
    } else {
      state.tabs.push(last);
      sortPinnedFirst();
      state.activeTabId = last.id;
    }
    saveState(state);
    renderTabs();
    renderSidebar();
    showActivePane();
    renderInspector();
    const active = getActiveTab();
    if (active) { syncUrl(active); updateTitle(active); }
  }

  function closeOthers(keepId: string) {
    const toRemove = state.tabs.filter((t) => t.id !== keepId && !t.pinned);
    toRemove.forEach((t) => { state.closedTabs.unshift({ ...t }); removePaneResources(t.id); });
    state.closedTabs = state.closedTabs.slice(0, 20);
    state.tabs = state.tabs.filter((t) => t.id === keepId || t.pinned);
    state.activeTabId = keepId;
    saveState(state);
    renderTabs(); renderSidebar(); showActivePane(); renderInspector();
  }

  function closeToRight(tabId: string) {
    const idx = state.tabs.findIndex((t) => t.id === tabId);
    if (idx < 0) return;
    const toRemove = state.tabs.slice(idx + 1).filter((t) => !t.pinned);
    toRemove.forEach((t) => { state.closedTabs.unshift({ ...t }); removePaneResources(t.id); });
    state.closedTabs = state.closedTabs.slice(0, 20);
    state.tabs = state.tabs.filter((t, i) => i <= idx || t.pinned);
    if (!state.tabs.some((t) => t.id === state.activeTabId)) state.activeTabId = state.tabs[state.tabs.length - 1].id;
    saveState(state);
    renderTabs(); renderSidebar(); showActivePane(); renderInspector();
  }

  function removePaneResources(tabId: string) {
    paneEls.get(tabId)?.remove();
    paneEls.delete(tabId);
    const cy = graphs.get(tabId);
    if (cy) { cy.destroy(); graphs.delete(tabId); }
    const ed = mountedEditors.get(tabId);
    if (ed) { mountedEditors.delete(tabId); void ed.destroy(); }
  }

  function reorderTab(srcId: string, targetId: string) {
    if (srcId === targetId) return;
    const fi = state.tabs.findIndex((t) => t.id === srcId);
    const ti = state.tabs.findIndex((t) => t.id === targetId);
    if (fi < 0 || ti < 0) return;
    if (state.tabs[fi].pinned !== state.tabs[ti].pinned) return;
    const [moved] = state.tabs.splice(fi, 1);
    moved.groupId = state.tabs[ti].groupId;
    state.tabs.splice(ti, 0, moved);
    saveState(state);
    renderTabs();
  }

  function hideCtxMenu() {
    elCtxMenu.hidden = true;
  }

  function showTabCtxMenu(e: MouseEvent, tab: IdeTab) {
    e.preventDefault();
    const groupsHtml = state.groups.map((g) => `<button type="button" data-ctx="group:${esc(g.id)}"><span>Move to "${esc(g.label)}"</span><span style="width:8px;height:8px;border-radius:50%;background:var(--grp-${g.color});display:inline-block;"></span></button>`).join('');
    elCtxMenu.innerHTML = `
      <button type="button" data-ctx="pin"><span class="ctx-item-main">${ICONS.pin}<span>${tab.pinned ? 'Unpin tab' : 'Pin tab'}</span></span></button>
      <button type="button" data-ctx="reload"><span class="ctx-item-main">${ICONS.refresh}<span>Reload tab</span></span></button>
      <div class="ctx-sep"></div>
      <div class="ctx-label">Tab Group</div>
      ${groupsHtml}
      <button type="button" data-ctx="new-group"><span class="ctx-item-main">${ICONS.plus}<span>New group…</span></span></button>
      ${tab.groupId ? `<button type="button" data-ctx="ungroup"><span class="ctx-item-main">${ICONS.close}<span>Remove from group</span></span></button>` : ''}
      <div class="ctx-sep"></div>
      <button type="button" data-ctx="close" ${tab.pinned ? 'disabled' : ''}><span class="ctx-item-main">${ICONS.close}<span>Close tab</span></span></button>
      <button type="button" data-ctx="close-others">Close other tabs</button>
      <button type="button" data-ctx="close-right">Close tabs to the right</button>
      <button type="button" data-ctx="reopen" ${state.closedTabs.length === 0 ? 'disabled' : ''}><span class="ctx-item-main">${ICONS.rotateCcw}<span>Reopen closed tab</span></span></button>
    `;
    positionCtxMenu(e.clientX, e.clientY);

    elCtxMenu.querySelectorAll<HTMLButtonElement>('[data-ctx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.ctx!;
        hideCtxMenu();
        if (act === 'pin') { tab.pinned = !tab.pinned; if (tab.pinned) tab.groupId = undefined; sortPinnedFirst(); saveState(state); renderTabs(); }
        else if (act === 'reload') { rebuildPane(tab); showActivePane(); }
        else if (act === 'ungroup') { tab.groupId = undefined; saveState(state); renderTabs(); }
        else if (act === 'new-group') {
          const label = window.prompt('Group name:');
          if (label && label.trim()) {
            const color = GROUP_COLORS[state.groups.length % GROUP_COLORS.length];
            const g: IdeTabGroup = { id: uid('grp'), label: label.trim().slice(0, 20), color, collapsed: false };
            state.groups.push(g);
            tab.pinned = false;
            tab.groupId = g.id;
            saveState(state);
            renderTabs();
          }
        } else if (act.startsWith('group:')) {
          tab.pinned = false;
          tab.groupId = act.slice(6);
          saveState(state);
          renderTabs();
        } else if (act === 'close') closeTab(tab.id);
        else if (act === 'close-others') closeOthers(tab.id);
        else if (act === 'close-right') closeToRight(tab.id);
        else if (act === 'reopen') reopenClosedTab();
      });
    });
  }

  function renderTabs() {
    elTabsScroll.innerHTML = '';
    const groupMap = new Map(state.groups.map((g) => [g.id, g]));
    const renderedGroupChips = new Set<string>();

    for (const tab of state.tabs) {
      const grp = tab.groupId && !tab.pinned ? groupMap.get(tab.groupId) : undefined;
      if (grp && !renderedGroupChips.has(grp.id)) {
        renderedGroupChips.add(grp.id);
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = `tab-group-chip tab-group-chip--${grp.color}`;
        chip.textContent = `${grp.collapsed ? '▸ ' : ''}${grp.label}`;
        chip.title = `${grp.collapsed ? 'Expand' : 'Collapse'} "${grp.label}" tab group (right-click to rename or ungroup)`;
        chip.addEventListener('click', () => {
          grp.collapsed = !grp.collapsed;
          saveState(state);
          renderTabs();
        });
        chip.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          const next = window.prompt(`Rename group "${grp.label}" (leave blank to ungroup all):`, grp.label);
          if (next === null) return;
          if (!next.trim()) {
            state.tabs.forEach((t) => { if (t.groupId === grp.id) t.groupId = undefined; });
            state.groups = state.groups.filter((g) => g.id !== grp.id);
          } else {
            grp.label = next.trim().slice(0, 20);
          }
          saveState(state);
          renderTabs();
        });
        elTabsScroll.appendChild(chip);
      }

      if (grp?.collapsed && tab.id !== state.activeTabId) continue;

      const active = tab.id === state.activeTabId;
      const item = document.createElement('div');
      item.className = `ide-tab ${active ? 'is-active' : ''} ${tab.pinned ? 'is-pinned' : ''}`;
      if (grp) item.dataset.groupColor = grp.color;
      item.setAttribute('role', 'tab');
      item.setAttribute('aria-selected', active ? 'true' : 'false');
      item.setAttribute('draggable', 'true');
      item.dataset.tabId = tab.id;
      item.title = `${tab.scopeLevel}: ${tab.title} (middle-click to close · right-click for menu)`;

      // Prevent browser autoscroll on middle-click and close tab cleanly
      item.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });
      item.addEventListener('auxclick', (e) => { if (e.button === 1 && !tab.pinned) { e.preventDefault(); closeTab(tab.id); } });
      item.addEventListener('contextmenu', (e) => showTabCtxMenu(e, tab));

      item.addEventListener('dragstart', () => { draggedTabId = tab.id; item.classList.add('is-dragging'); });
      item.addEventListener('dragend', () => { draggedTabId = null; item.classList.remove('is-dragging'); elTabsScroll.querySelectorAll('.is-drag-over').forEach((n) => n.classList.remove('is-drag-over')); });
      item.addEventListener('dragover', (e) => { e.preventDefault(); item.classList.add('is-drag-over'); });
      item.addEventListener('dragleave', () => item.classList.remove('is-drag-over'));
      item.addEventListener('drop', (e) => { e.preventDefault(); item.classList.remove('is-drag-over'); if (draggedTabId) reorderTab(draggedTabId, tab.id); });

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ide-tab__btn';
      btn.innerHTML = `<span class="ide-tab__icon">${tab.pinned ? ICONS.pin : tabIcon(tab.kind)}</span><span class="ide-tab__label">${esc(tab.title)}</span>`;
      btn.addEventListener('click', () => {
        state.activeTabId = tab.id;
        saveState(state);
        renderTabs(); renderSidebar(); showActivePane(); renderInspector();
        syncUrl(tab); updateTitle(tab);
      });
      item.appendChild(btn);

      if (!tab.pinned) {
        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'ide-tab__close';
        closeBtn.setAttribute('aria-label', `Close ${tab.title}`);
        closeBtn.innerHTML = ICONS.close;
        closeBtn.addEventListener('click', (e) => { e.stopPropagation(); closeTab(tab.id); });
        item.appendChild(closeBtn);
      }

      elTabsScroll.appendChild(item);
    }
  }

  /** Sidebar drag-and-drop move within or across dynamic groups */
  function moveProjectInSidebar(projId: string, targetGroupId: string, beforeId?: string, after = false) {
    const targetGrp = findGroup(targetGroupId);
    if (!targetGrp) return;
    for (const g of state.taxonomy.groups) {
      g.projectIds = g.projectIds.filter((id) => id !== projId);
    }
    state.taxonomy.hiddenProjectIds = state.taxonomy.hiddenProjectIds.filter((id) => id !== projId);
    if (!beforeId) {
      targetGrp.projectIds.push(projId);
    } else {
      const idx = targetGrp.projectIds.indexOf(beforeId);
      if (idx < 0) targetGrp.projectIds.push(projId);
      else targetGrp.projectIds.splice(after ? idx + 1 : idx, 0, projId);
    }
    commitTaxonomyChange();
  }

  function moveProjectStep(projId: string, groupId: string, delta: -1 | 1) {
    const g = findGroup(groupId);
    if (!g) return;
    const idx = g.projectIds.indexOf(projId);
    const next = idx + delta;
    if (idx < 0 || next < 0 || next >= g.projectIds.length) return;
    const [item] = g.projectIds.splice(idx, 1);
    g.projectIds.splice(next, 0, item);
    commitTaxonomyChange();
  }

  function togglePinProject(projId: string) {
    const p = getOrderedProjects(true).find((x) => x.id === projId);
    const idx = state.taxonomy.pinnedProjectIds.indexOf(projId);
    if (idx >= 0) {
      state.taxonomy.pinnedProjectIds.splice(idx, 1);
      commitTaxonomyChange();
      showToast(`Unpinned ${p?.name || projId}`);
    } else {
      state.taxonomy.pinnedProjectIds.unshift(projId);
      commitTaxonomyChange();
      showToast(`Pinned ${p?.name || projId}`);
    }
  }

  function hideProjectFromSidebar(projId: string) {
    const prevGroup = state.taxonomy.groups.find((g) => g.projectIds.includes(projId))?.id || state.taxonomy.groups[0]?.id;
    const p = getOrderedProjects(true).find((x) => x.id === projId);
    for (const g of state.taxonomy.groups) {
      g.projectIds = g.projectIds.filter((id) => id !== projId);
    }
    state.taxonomy.pinnedProjectIds = state.taxonomy.pinnedProjectIds.filter((id) => id !== projId);
    if (!state.taxonomy.hiddenProjectIds.includes(projId)) {
      state.taxonomy.hiddenProjectIds.push(projId);
    }
    commitTaxonomyChange();
    showToast(`Hidden ${p?.name || projId} from sidebar`, {
      actionLabel: 'Undo',
      onAction: () => { if (prevGroup) restoreHiddenProject(projId, prevGroup); },
      durationMs: 4200,
    });
  }

  function restoreHiddenProject(projId: string, targetGroupId: string) {
    const g = findGroup(targetGroupId) || state.taxonomy.groups[0];
    if (!g) return;
    const p = getOrderedProjects(true).find((x) => x.id === projId);
    state.taxonomy.hiddenProjectIds = state.taxonomy.hiddenProjectIds.filter((id) => id !== projId);
    for (const grp of state.taxonomy.groups) grp.projectIds = grp.projectIds.filter((id) => id !== projId);
    g.projectIds.push(projId);
    commitTaxonomyChange();
    showToast(`Restored ${p?.name || projId} to ${g.label}`);
  }

  function renameProjectDisplay(projId: string, nextName: string) {
    const trimmed = nextName.trim().slice(0, 80);
    const canonical = bundle.projects.find((p) => p.id === projId)?.name;
    if (!trimmed || trimmed === canonical) {
      delete state.taxonomy.projectRenames[projId];
    } else {
      state.taxonomy.projectRenames[projId] = trimmed;
    }
    commitTaxonomyChange();
    showToast(trimmed ? `Renamed to "${trimmed}"` : `Restored name "${canonical || projId}"`);
  }

  function reorderSidebarGroup(srcId: string, targetId: string, after: boolean) {
    if (srcId === targetId) return;
    const fi = state.taxonomy.groups.findIndex((g) => g.id === srcId);
    const ti = state.taxonomy.groups.findIndex((g) => g.id === targetId);
    if (fi < 0 || ti < 0) return;
    const [moved] = state.taxonomy.groups.splice(fi, 1);
    const insertIdx = state.taxonomy.groups.findIndex((g) => g.id === targetId);
    state.taxonomy.groups.splice(after ? insertIdx + 1 : insertIdx, 0, moved);
    commitTaxonomyChange();
  }

  function moveSidebarGroupStep(groupId: string, delta: -1 | 1) {
    const idx = state.taxonomy.groups.findIndex((g) => g.id === groupId);
    const next = idx + delta;
    if (idx < 0 || next < 0 || next >= state.taxonomy.groups.length) return;
    const [moved] = state.taxonomy.groups.splice(idx, 1);
    state.taxonomy.groups.splice(next, 0, moved);
    commitTaxonomyChange();
  }

  function deleteGroupWithReassign(groupId: string, destination: string) {
    if (state.taxonomy.groups.length <= 1) {
      window.alert('At least one sidebar group must remain.');
      return false;
    }
    const g = findGroup(groupId);
    if (!g) return false;
    const orphans = [...g.projectIds];
    state.taxonomy.groups = state.taxonomy.groups.filter((x) => x.id !== groupId);
    if (destination === '__hide__') {
      for (const pid of orphans) {
        if (!state.taxonomy.hiddenProjectIds.includes(pid)) state.taxonomy.hiddenProjectIds.push(pid);
      }
    } else {
      const target = findGroup(destination) || state.taxonomy.groups[0];
      if (target) {
        for (const pid of orphans) {
          if (!target.projectIds.includes(pid)) target.projectIds.push(pid);
        }
      }
    }
    // Close any open category tab for the deleted group
    const openCat = findTab('category', groupId);
    if (openCat) {
      removePaneResources(openCat.id);
      state.tabs = state.tabs.filter((t) => t.id !== openCat.id);
      if (state.tabs.length === 0) state.tabs = [defaultFeedTab()];
      if (state.activeTabId === openCat.id) state.activeTabId = state.tabs[0].id;
    }
    collapsedSidebarGroups.delete(groupId);
    commitTaxonomyChange();
    return true;
  }

  function openGroupEditorModal(editingGroupId?: string) {
    const existing = editingGroupId ? findGroup(editingGroupId) : undefined;
    elGroupEditorForm.reset();
    elGroupEditorStatus.textContent = '';
    (elGroupEditorForm.elements.namedItem('editingGroupId') as HTMLInputElement).value = existing?.id || '';
    (elGroupEditorForm.elements.namedItem('label') as HTMLInputElement).value = existing?.label || '';
    (elGroupEditorForm.elements.namedItem('icon') as HTMLSelectElement).value = existing?.icon || 'folder';
    (elGroupEditorForm.elements.namedItem('description') as HTMLTextAreaElement).value = existing?.description || '';
    (elGroupEditorForm.elements.namedItem('pinned') as HTMLInputElement).checked = Boolean(existing?.pinned);
    (elGroupEditorForm.elements.namedItem('collapsedByDefault') as HTMLInputElement).checked = Boolean(existing?.collapsedByDefault);
    elGroupEditorTitle.textContent = existing ? `Edit Group: ${groupDisplayText(existing)}` : 'Create New Sidebar Group';
    elGroupEditorDeleteBtn.hidden = !existing || state.taxonomy.groups.length <= 1;
    elGroupEditorBackdrop.hidden = false;
    enhanceSelects(elGroupEditorForm);
    (elGroupEditorForm.elements.namedItem('label') as HTMLInputElement).focus();
  }

  function renderTaxonomyManagerContent() {
    const allById = new Map(getOrderedProjects(true).map((p) => [p.id, p]));
    const groups = state.taxonomy.groups;
    const pinnedList = state.taxonomy.pinnedProjectIds.map((id) => allById.get(id)).filter(Boolean) as IdeProject[];
    const unpinnedVisible = getOrderedProjects().filter((p) => !state.taxonomy.pinnedProjectIds.includes(p.id));
    const hidden = state.taxonomy.hiddenProjectIds.map((id) => allById.get(id)).filter(Boolean) as IdeProject[];
    const renames = Object.entries(state.taxonomy.projectRenames);

    elTaxMgrContent.innerHTML = `
      <div class="tax-section">
        <div class="tax-section__title">Pinned Projects (${pinnedList.length})</div>
        <div class="tax-list">
          ${pinnedList.map((p) => `<div class="tax-row">
            <div class="tax-row__main">
              <span class="tax-row__icon">${ICONS.pin}</span>
              <div class="tax-row__text"><strong>${esc(p.name)}</strong> <span class="mono" style="font-size:11px;color:var(--text-muted);">${esc(p.categoryLabel)}</span></div>
            </div>
            <div class="tax-row__actions">
              <button type="button" class="ide-btn ide-btn--bordered" data-tax-unpin="${esc(p.id)}">Unpin</button>
            </div>
          </div>`).join('')}
          ${unpinnedVisible.length ? `<div class="tax-row">
            <div class="tax-row__sub" style="padding-top:0;border-top:none;">
              <select class="ide-select" data-tax-pin-select style="flex:1;min-width:180px;">
                <option value="">Pin a project to the top of sidebar &amp; Home…</option>
                ${unpinnedVisible.map((p) => `<option value="${esc(p.id)}">${esc(p.name)} (${esc(p.categoryLabel)})</option>`).join('')}
              </select>
              <button type="button" class="ide-btn ide-btn--bordered" data-tax-pin-btn>${ICONS.pin} Pin Project</button>
            </div>
          </div>` : ''}
        </div>
      </div>

      <div class="tax-section">
        <div class="tax-section__title">Sidebar Groups &amp; Headers (${groups.length})</div>
        <div class="tax-list">
          ${groups.map((g, idx) => {
            const others = groups.filter((x) => x.id !== g.id);
            const assignable = getOrderedProjects(true).filter((p) => !g.projectIds.includes(p.id));
            return `<div class="tax-row" data-tax-group-row="${esc(g.id)}">
              <div class="tax-row__main">
                <span class="tax-row__icon">${groupIcon(g.icon)}</span>
                <div class="tax-row__text">
                  <div class="tax-row__name">
                    ${g.brand ? `<span class="brand-kicker">${esc(g.brand)}</span>` : ''}
                    <strong>${esc(g.label)}</strong>
                    ${g.pinned ? '<span class="tax-pill">Pinned</span>' : ''}
                    <span class="mono" style="font-size:11px;color:var(--text-muted);">${g.projectIds.length} projects</span>
                  </div>
                  ${g.description ? `<div class="tax-row__desc">${esc(g.description)}</div>` : ''}
                </div>
              </div>
              <div class="tax-row__actions">
                <button type="button" class="ide-btn ide-btn--icon ide-btn--bordered" data-tax-up="${esc(g.id)}" ${idx === 0 ? 'disabled' : ''} title="Move up">${ICONS.arrowUp}</button>
                <button type="button" class="ide-btn ide-btn--icon ide-btn--bordered" data-tax-down="${esc(g.id)}" ${idx === groups.length - 1 ? 'disabled' : ''} title="Move down">${ICONS.arrowDown}</button>
                <button type="button" class="ide-btn ide-btn--bordered" data-tax-edit="${esc(g.id)}">${ICONS.edit} Edit</button>
                ${groups.length > 1 ? `<button type="button" class="ide-btn ide-btn--bordered ide-btn--danger" data-tax-del-toggle="${esc(g.id)}">${ICONS.trash}</button>` : ''}
              </div>
              ${assignable.length ? `<div class="tax-row__sub">
                <select class="ide-select" data-tax-add-select="${esc(g.id)}" style="flex:1;min-width:180px;">
                  <option value="">Add / move a project into "${esc(g.label)}"…</option>
                  ${assignable.map((p) => `<option value="${esc(p.id)}">${esc(p.name)} (${esc(p.categoryLabel)})</option>`).join('')}
                </select>
                <button type="button" class="ide-btn ide-btn--bordered" data-tax-add-btn="${esc(g.id)}">Move Here</button>
              </div>` : ''}
              ${groups.length > 1 ? `<div class="tax-row__confirm" data-tax-del-box="${esc(g.id)}" hidden>
                <span>Delete <strong>${esc(g.label)}</strong>${g.projectIds.length ? ` (${g.projectIds.length} projects)` : ''}:</span>
                ${g.projectIds.length ? `<select class="ide-select" data-tax-del-dest="${esc(g.id)}">
                  ${others.map((o) => `<option value="${esc(o.id)}">Move projects to ${esc(groupDisplayText(o))}</option>`).join('')}
                  <option value="__hide__">Hide projects from sidebar</option>
                </select>` : ''}
                <button type="button" class="ide-btn ide-btn--bordered ide-btn--danger" data-tax-del-confirm="${esc(g.id)}">Confirm Delete</button>
                <button type="button" class="ide-btn ide-btn--bordered" data-tax-del-cancel="${esc(g.id)}">Cancel</button>
              </div>` : ''}
            </div>`;
          }).join('')}
        </div>
      </div>

      <div class="tax-section">
        <div class="tax-section__title" style="display:flex;align-items:center;justify-content:space-between;">
          <span>Hidden / Removed Projects (${hidden.length})</span>
          ${hidden.length ? `<button type="button" class="link-btn" data-tax-restore-all>Restore all to ${esc(groups[groups.length - 1]?.label || 'last group')}</button>` : ''}
        </div>
        ${hidden.length ? `<div class="tax-list">
          ${hidden.map((p) => `<div class="tax-row">
            <div class="tax-row__main"><div class="tax-row__text"><strong>${esc(p.name)}</strong> <span class="mono" style="font-size:11px;color:var(--text-muted);">${esc(p.repoFullName)}</span></div></div>
            <div class="tax-row__actions">
              <select class="ide-select" data-tax-restore-dest="${esc(p.id)}">${groups.map((g) => `<option value="${esc(g.id)}">${esc(groupDisplayText(g))}</option>`).join('')}</select>
              <button type="button" class="ide-btn ide-btn--primary" data-tax-restore-btn="${esc(p.id)}">Restore</button>
            </div>
          </div>`).join('')}
        </div>` : '<p style="margin:0;font-size:12.5px;color:var(--text-muted);">No hidden projects. Right-click any project in the sidebar to remove/hide it safely without losing its data.</p>'}
      </div>

      ${renames.length ? `<div class="tax-section">
        <div class="tax-section__title">Custom Project Display Names (${renames.length})</div>
        <div class="tax-list">
          ${renames.map(([pid, customName]) => {
            const orig = bundle.projects.find((x) => x.id === pid)?.name || pid;
            return `<div class="tax-row">
              <div class="tax-row__main"><div class="tax-row__text"><strong>${esc(customName)}</strong> <span class="mono" style="font-size:11px;color:var(--text-muted);">(original: ${esc(orig)})</span></div></div>
              <div class="tax-row__actions"><button type="button" class="ide-btn ide-btn--bordered" data-tax-unrename="${esc(pid)}">${ICONS.rotateCcw} Reset Name</button></div>
            </div>`;
          }).join('')}
        </div>
      </div>` : ''}
    `;

    elTaxMgrContent.querySelectorAll<HTMLButtonElement>('[data-tax-up]').forEach((b) => {
      b.addEventListener('click', () => { moveSidebarGroupStep(b.dataset.taxUp!, -1); renderTaxonomyManagerContent(); });
    });
    elTaxMgrContent.querySelectorAll<HTMLButtonElement>('[data-tax-down]').forEach((b) => {
      b.addEventListener('click', () => { moveSidebarGroupStep(b.dataset.taxDown!, 1); renderTaxonomyManagerContent(); });
    });
    elTaxMgrContent.querySelectorAll<HTMLButtonElement>('[data-tax-edit]').forEach((b) => {
      b.addEventListener('click', () => { elTaxMgrBackdrop.hidden = true; openGroupEditorModal(b.dataset.taxEdit!); });
    });
    elTaxMgrContent.querySelectorAll<HTMLButtonElement>('[data-tax-add-btn]').forEach((b) => {
      b.addEventListener('click', () => {
        const gid = b.dataset.taxAddBtn!;
        const sel = elTaxMgrContent.querySelector<HTMLSelectElement>(`[data-tax-add-select="${CSS.escape(gid)}"]`);
        if (sel?.value) { moveProjectInSidebar(sel.value, gid); renderTaxonomyManagerContent(); }
      });
    });
    elTaxMgrContent.querySelectorAll<HTMLButtonElement>('[data-tax-del-toggle]').forEach((b) => {
      b.addEventListener('click', () => {
        const box = elTaxMgrContent.querySelector<HTMLElement>(`[data-tax-del-box="${CSS.escape(b.dataset.taxDelToggle!)}"]`);
        if (box) box.hidden = !box.hidden;
      });
    });
    elTaxMgrContent.querySelectorAll<HTMLButtonElement>('[data-tax-del-cancel]').forEach((b) => {
      b.addEventListener('click', () => {
        const box = elTaxMgrContent.querySelector<HTMLElement>(`[data-tax-del-box="${CSS.escape(b.dataset.taxDelCancel!)}"]`);
        if (box) box.hidden = true;
      });
    });
    elTaxMgrContent.querySelectorAll<HTMLButtonElement>('[data-tax-del-confirm]').forEach((b) => {
      b.addEventListener('click', () => {
        const gid = b.dataset.taxDelConfirm!;
        const destSel = elTaxMgrContent.querySelector<HTMLSelectElement>(`[data-tax-del-dest="${CSS.escape(gid)}"]`);
        const dest = destSel?.value || state.taxonomy.groups.find((x) => x.id !== gid)?.id || '__hide__';
        if (deleteGroupWithReassign(gid, dest)) renderTaxonomyManagerContent();
      });
    });
    elTaxMgrContent.querySelectorAll<HTMLButtonElement>('[data-tax-restore-btn]').forEach((b) => {
      b.addEventListener('click', () => {
        const pid = b.dataset.taxRestoreBtn!;
        const destSel = elTaxMgrContent.querySelector<HTMLSelectElement>(`[data-tax-restore-dest="${CSS.escape(pid)}"]`);
        restoreHiddenProject(pid, destSel?.value || state.taxonomy.groups[0].id);
        renderTaxonomyManagerContent();
      });
    });
    elTaxMgrContent.querySelector('[data-tax-restore-all]')?.addEventListener('click', () => {
      const target = state.taxonomy.groups[state.taxonomy.groups.length - 1];
      if (!target) return;
      for (const pid of [...state.taxonomy.hiddenProjectIds]) {
        if (!target.projectIds.includes(pid)) target.projectIds.push(pid);
      }
      state.taxonomy.hiddenProjectIds = [];
      commitTaxonomyChange();
      renderTaxonomyManagerContent();
    });
    elTaxMgrContent.querySelectorAll<HTMLButtonElement>('[data-tax-unpin]').forEach((b) => {
      b.addEventListener('click', () => { togglePinProject(b.dataset.taxUnpin!); renderTaxonomyManagerContent(); });
    });
    elTaxMgrContent.querySelector('[data-tax-pin-btn]')?.addEventListener('click', () => {
      const sel = elTaxMgrContent.querySelector<HTMLSelectElement>('[data-tax-pin-select]');
      if (sel?.value) { togglePinProject(sel.value); renderTaxonomyManagerContent(); }
    });
    elTaxMgrContent.querySelectorAll<HTMLButtonElement>('[data-tax-unrename]').forEach((b) => {
      b.addEventListener('click', () => { renameProjectDisplay(b.dataset.taxUnrename!, ''); renderTaxonomyManagerContent(); });
    });
    enhanceSelects(elTaxMgrContent);
  }

  function openTaxonomyManagerModal() {
    renderTaxonomyManagerContent();
    elTaxMgrBackdrop.hidden = false;
  }

  function showGroupCtxMenu(e: MouseEvent, group: SidebarGroup) {
    e.preventDefault();
    e.stopPropagation();
    const idx = state.taxonomy.groups.findIndex((g) => g.id === group.id);
    const total = state.taxonomy.groups.length;
    elCtxMenu.innerHTML = `
      <div class="ctx-label">${esc(groupDisplayText(group))}</div>
      <button type="button" data-gctx="open"><span class="ctx-item-main">${ICONS.folder}<span>Open group tab</span></span></button>
      <button type="button" data-gctx="edit"><span class="ctx-item-main">${ICONS.edit}<span>Rename / Edit header…</span></span></button>
      <button type="button" data-gctx="manage"><span class="ctx-item-main">${ICONS.sliders}<span>Add or manage projects…</span></span></button>
      <div class="ctx-sep"></div>
      <button type="button" data-gctx="up" ${idx <= 0 ? 'disabled' : ''}><span class="ctx-item-main">${ICONS.arrowUp}<span>Move group up</span></span></button>
      <button type="button" data-gctx="down" ${idx >= total - 1 ? 'disabled' : ''}><span class="ctx-item-main">${ICONS.arrowDown}<span>Move group down</span></span></button>
      <button type="button" data-gctx="new"><span class="ctx-item-main">${ICONS.folderPlus}<span>New group…</span></span></button>
      <div class="ctx-sep"></div>
      <button type="button" class="ctx-item--danger" data-gctx="delete" ${total <= 1 ? 'disabled' : ''}><span class="ctx-item-main">${ICONS.trash}<span>Delete group…</span></span></button>
    `;
    positionCtxMenu(e.clientX, e.clientY);

    elCtxMenu.querySelectorAll<HTMLButtonElement>('[data-gctx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.gctx!;
        hideCtxMenu();
        if (act === 'open') openOrActivate('category', { categoryId: group.id });
        else if (act === 'edit') openGroupEditorModal(group.id);
        else if (act === 'manage') openTaxonomyManagerModal();
        else if (act === 'up') moveSidebarGroupStep(group.id, -1);
        else if (act === 'down') moveSidebarGroupStep(group.id, 1);
        else if (act === 'new') openGroupEditorModal();
        else if (act === 'delete') {
          openTaxonomyManagerModal();
          const box = elTaxMgrContent.querySelector<HTMLElement>(`[data-tax-del-box="${CSS.escape(group.id)}"]`);
          if (box) box.hidden = false;
        }
      });
    });
  }

  function showProjectCtxMenu(e: MouseEvent, proj: IdeProject) {
    e.preventDefault();
    e.stopPropagation();
    const grp = findGroup(proj.category);
    const idx = grp ? grp.projectIds.indexOf(proj.id) : -1;
    const isPinned = state.taxonomy.pinnedProjectIds.includes(proj.id);
    const otherGroups = state.taxonomy.groups.filter((g) => g.id !== proj.category);
    elCtxMenu.innerHTML = `
      <div class="ctx-label">${esc(proj.name)}</div>
      <button type="button" data-pctx="open"><span class="ctx-item-main">${ICONS.box}<span>Open project tab</span></span></button>
      <button type="button" data-pctx="paper"><span class="ctx-item-main">${ICONS.paper}<span>Open Research Paper</span></span></button>
      <button type="button" data-pctx="pin"><span class="ctx-item-main">${ICONS.pin}<span>${isPinned ? 'Unpin project' : 'Pin project to top'}</span></span></button>
      <button type="button" data-pctx="rename"><span class="ctx-item-main">${ICONS.edit}<span>Rename display name…</span></span></button>
      <button type="button" data-pctx="edit"><span class="ctx-item-main">${ICONS.sliders}<span>Edit metadata &amp; group…</span></span></button>
      <div class="ctx-sep"></div>
      <div class="ctx-label">Move to Group</div>
      ${otherGroups.map((g) => `<button type="button" data-pctx="move:${esc(g.id)}"><span class="ctx-item-main">${groupIcon(g.icon)}<span>${esc(groupDisplayText(g))}</span></span></button>`).join('')}
      <div class="ctx-sep"></div>
      <button type="button" data-pctx="up" ${idx <= 0 ? 'disabled' : ''}><span class="ctx-item-main">${ICONS.arrowUp}<span>Move up in group</span></span></button>
      <button type="button" data-pctx="down" ${!grp || idx >= grp.projectIds.length - 1 ? 'disabled' : ''}><span class="ctx-item-main">${ICONS.arrowDown}<span>Move down in group</span></span></button>
      <button type="button" class="ctx-item--danger" data-pctx="hide"><span class="ctx-item-main">${ICONS.eyeOff}<span>Remove from sidebar</span></span></button>
    `;
    positionCtxMenu(e.clientX, e.clientY);

    elCtxMenu.querySelectorAll<HTMLButtonElement>('[data-pctx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.pctx!;
        hideCtxMenu();
        if (act === 'open') openOrActivate('project', { projectId: proj.id });
        else if (act === 'paper') openOrActivate('project', { projectId: proj.id, projectSection: 'paper' });
        else if (act === 'pin') togglePinProject(proj.id);
        else if (act === 'edit') openEditModal(proj.id);
        else if (act === 'rename') {
          const next = window.prompt(`Rename "${proj.name}" (leave blank to restore original name):`, proj.name);
          if (next !== null) renameProjectDisplay(proj.id, next);
        } else if (act.startsWith('move:')) {
          const targetId = act.slice(5);
          moveProjectInSidebar(proj.id, targetId);
          showToast(`Moved ${proj.name} to ${findGroup(targetId)?.label || targetId}`);
        } else if (act === 'up' && grp) {
          moveProjectStep(proj.id, grp.id, -1);
        } else if (act === 'down' && grp) {
          moveProjectStep(proj.id, grp.id, 1);
        } else if (act === 'hide') {
          hideProjectFromSidebar(proj.id);
        }
      });
    });
  }

  function renderSidebar() {
    const q = (elSidebarFilter.value || '').trim().toLowerCase();
    const active = getActiveTab();
    const projects = getOrderedProjects();
    const isActProj = (id: string) => active?.kind === 'project' && active.projectId === id;
    const byId = new Map(projects.map((p) => [p.id, p]));

    const groupHtml = (g: SidebarGroup) => {
      const groupProjects = g.projectIds.map((id) => byId.get(id)).filter(Boolean) as IdeProject[];
      const list = q
        ? groupProjects.filter((p) => `${p.name} ${p.sourceOrg} ${p.primaryLanguage} ${g.label} ${g.brand || ''}`.toLowerCase().includes(q))
        : groupProjects;
      if (q && list.length === 0) return '';
      const total = groupProjects.length;
      const collapsed = !q && collapsedSidebarGroups.has(g.id);
      return `<div class="nav-group" data-cat-drop="${esc(g.id)}">
        <div class="nav-group__header" draggable="true" data-group-drag="${esc(g.id)}" data-cat-header="${esc(g.id)}" title="Drag to reorder groups, drop a project here to move it, or right-click to edit">
          <button type="button" class="nav-group__header-main" data-toggle-group="${esc(g.id)}">
            ${collapsed ? ICONS.chevronRight : ICONS.chevronDown}
            ${groupIcon(g.icon)}
            ${g.brand ? `<span class="nav-group__brand">${esc(g.brand)}</span>` : ''}
            <span class="nav-group__label">${esc(g.label)}</span>
          </button>
          <span class="nav-group__right">
            <button type="button" class="nav-group__menu-btn" data-group-menu="${esc(g.id)}" aria-label="Options for ${esc(g.label)}" title="Rename, edit, or delete ${esc(g.label)}">${ICONS.moreHorizontal}</button>
            <button type="button" class="nav-group__count" data-open-category="${esc(g.id)}" title="Open ${esc(groupDisplayText(g))} tab">${total}</button>
          </span>
        </div>
        <ul class="nav-group__items" ${collapsed ? 'hidden' : ''}>
          ${list.length ? list.map((p) => `<li class="nav-item-wrap">
            <button type="button" class="nav-item ${isActProj(p.id) ? 'is-active' : ''}" draggable="true" data-proj-drag="${esc(p.id)}" data-proj-cat="${esc(g.id)}" data-open-project-tab="${esc(p.id)}">
              <span class="nav-item__main">
                <span class="nav-item__grip" aria-hidden="true">${ICONS.grip}</span>
                <span class="status-dot status-dot--${esc(p.health)}" aria-hidden="true"></span>
                <span class="nav-item__name">${esc(p.name)}</span>
              </span>
              <span class="nav-item__meta">${p.totalDocsDiscovered || ''}</span>
            </button>
            <button type="button" class="nav-item__menu-btn" data-proj-menu="${esc(p.id)}" aria-label="Actions for ${esc(p.name)}" title="Move, rename, or remove ${esc(p.name)}">${ICONS.moreHorizontal}</button>
          </li>`).join('') : `<li class="nav-group__empty">Drop a project here</li>`}
        </ul>
      </div>`;
    };

    const libCollapsed = !q && collapsedSidebarGroups.has('library');
    const hiddenCount = state.taxonomy.hiddenProjectIds.length;
    const pinnedProjects = state.taxonomy.pinnedProjectIds
      .map((id) => byId.get(id))
      .filter((p): p is IdeProject => Boolean(p) && (!q || `${p!.name} ${p!.sourceOrg} ${p!.primaryLanguage}`.toLowerCase().includes(q)));
    const pinnedCollapsed = !q && collapsedSidebarGroups.has('pinned-projects');
    const pinnedHtml = pinnedProjects.length > 0 ? `
      <div class="nav-group nav-group--pinned">
        <div class="nav-group__header">
          <button type="button" class="nav-group__header-main" data-toggle-group="pinned-projects">
            ${pinnedCollapsed ? ICONS.chevronRight : ICONS.chevronDown}
            ${ICONS.pin}
            <span class="nav-group__label">Pinned</span>
          </button>
          <span class="nav-group__count" style="cursor:default;">${pinnedProjects.length}</span>
        </div>
        <ul class="nav-group__items" ${pinnedCollapsed ? 'hidden' : ''}>
          ${pinnedProjects.map((p) => `<li class="nav-item-wrap">
            <button type="button" class="nav-item ${isActProj(p.id) ? 'is-active' : ''}" data-pinned-proj="${esc(p.id)}" data-open-project-tab="${esc(p.id)}">
              <span class="nav-item__main">
                <span class="status-dot status-dot--${esc(p.health)}" aria-hidden="true"></span>
                <span class="nav-item__name">${esc(p.name)}</span>
              </span>
              <span class="nav-item__meta">${p.totalDocsDiscovered || ''}</span>
            </button>
            <button type="button" class="nav-item__menu-btn" data-proj-menu="${esc(p.id)}" aria-label="Actions for ${esc(p.name)}" title="Unpin, move, rename, or remove ${esc(p.name)}">${ICONS.moreHorizontal}</button>
          </li>`).join('')}
        </ul>
      </div>` : '';

    elSidebarNav.innerHTML = `
      <div class="nav-group">
        <div class="nav-group__header"><span>Workspace</span></div>
        <ul class="nav-group__items">
          <li><button type="button" class="nav-item ${active?.kind === 'feed' ? 'is-active' : ''}" data-open-kind="feed"><span class="nav-item__main">${ICONS.feed}<span>Feed</span></span></button></li>
          <li><button type="button" class="nav-item ${active?.kind === 'tasks' ? 'is-active' : ''}" data-open-kind="tasks"><span class="nav-item__main">${ICONS.checkSquare}<span>Tasks</span></span><span class="nav-item__meta">${state.tasksState.items.filter((t) => !t.completed).length}</span></button></li>
          <li><button type="button" class="nav-item ${active?.kind === 'pages' ? 'is-active' : ''}" data-open-kind="pages"><span class="nav-item__main">${ICONS.fileText}<span>Pages / Notes</span></span><span class="nav-item__meta">${wikiPages.length}</span></button></li>
          <li><button type="button" class="nav-item ${active?.kind === 'resources' ? 'is-active' : ''}" data-open-kind="resources"><span class="nav-item__main">${ICONS.bookmark}<span>Resources</span></span><span class="nav-item__meta">${state.resourcesLibrary.items.length}</span></button></li>
          <li><button type="button" class="nav-item ${active?.kind === 'home' ? 'is-active' : ''}" data-open-kind="home"><span class="nav-item__main">${ICONS.home}<span>Home</span></span></button></li>
          <li><button type="button" class="nav-item ${active?.kind === 'handoff-rollup' ? 'is-active' : ''}" data-open-kind="handoff-rollup"><span class="nav-item__main">${ICONS.activity}<span>Handoff Rollup</span></span></button></li>
          <li><button type="button" class="nav-item ${active?.kind === 'graph' ? 'is-active' : ''}" data-open-kind="graph"><span class="nav-item__main">${ICONS.graph}<span>Knowledge Graph</span></span></button></li>
          <li><button type="button" class="nav-item ${active?.kind === 'research-report' ? 'is-active' : ''}" data-open-kind="research-report"><span class="nav-item__main">${ICONS.flask}<span>Research Report</span></span></button></li>
          <li><button type="button" class="nav-item ${active?.kind === 'candidates' ? 'is-active' : ''}" data-open-kind="candidates"><span class="nav-item__main">${ICONS.list}<span>Candidates</span></span><span class="nav-item__meta">${bundle.candidates.length}</span></button></li>
          <li><button type="button" class="nav-item ${active?.kind === 'connectors' ? 'is-active' : ''}" data-open-kind="connectors"><span class="nav-item__main">${ICONS.plug}<span>Connectors</span></span></button></li>
        </ul>
      </div>
      ${pinnedHtml}
      ${state.taxonomy.groups.map(groupHtml).join('')}
      <div class="sidebar-tax-footer">
        <button type="button" class="sidebar-tax-btn" data-new-group-trigger>${ICONS.plus}<span>New group</span></button>
        ${hiddenCount > 0 ? `<button type="button" class="sidebar-tax-btn" data-open-manage-groups>${ICONS.eyeOff}<span>${hiddenCount} hidden</span></button>` : ''}
      </div>
      <div class="nav-group">
        <button type="button" class="nav-group__header" data-toggle-group="library">
          <span class="nav-group__header-main">${libCollapsed ? ICONS.chevronRight : ICONS.chevronDown} Library</span>
        </button>
        <ul class="nav-group__items" ${libCollapsed ? 'hidden' : ''}>
          <li><button type="button" class="nav-item ${active?.kind === 'demos' ? 'is-active' : ''}" data-open-kind="demos"><span class="nav-item__main">${ICONS.play}<span>Demonstrations</span></span></button></li>
          <li><button type="button" class="nav-item ${active?.kind === 'decisions' ? 'is-active' : ''}" data-open-kind="decisions"><span class="nav-item__main">${ICONS.decision}<span>Decisions &amp; ADRs</span></span></button></li>
          <li><button type="button" class="nav-item ${active?.kind === 'operations' ? 'is-active' : ''}" data-open-kind="operations"><span class="nav-item__main">${ICONS.shield}<span>Operations &amp; RBAC</span></span></button></li>
          <li><button type="button" class="nav-item ${active?.kind === 'conventions' ? 'is-active' : ''}" data-open-kind="conventions"><span class="nav-item__main">${ICONS.book}<span>Conventions</span></span></button></li>
          <li><button type="button" class="nav-item ${active?.kind === 'reference' ? 'is-active' : ''}" data-open-kind="reference"><span class="nav-item__main">${ICONS.list}<span>Index (A–Z)</span></span></button></li>
          <li><button type="button" class="nav-item ${active?.kind === 'glossary' ? 'is-active' : ''}" data-open-kind="glossary"><span class="nav-item__main">${ICONS.book}<span>Glossary</span></span></button></li>
          <li><button type="button" class="nav-item ${active?.kind === 'about' ? 'is-active' : ''}" data-open-kind="about"><span class="nav-item__main">${ICONS.info}<span>About</span></span></button></li>
        </ul>
      </div>`;

    wireLinks(elSidebarNav);
    elSidebarNav.querySelectorAll<HTMLButtonElement>('[data-toggle-group]').forEach((b) => {
      b.addEventListener('click', () => {
        const g = b.dataset.toggleGroup!;
        if (collapsedSidebarGroups.has(g)) collapsedSidebarGroups.delete(g);
        else collapsedSidebarGroups.add(g);
        renderSidebar();
      });
    });

    elSidebarNav.querySelectorAll<HTMLButtonElement>('[data-new-group-trigger]').forEach((b) => {
      b.addEventListener('click', () => openGroupEditorModal());
    });

    elSidebarNav.querySelectorAll<HTMLButtonElement>('[data-group-menu]').forEach((b) => {
      b.addEventListener('click', (e) => {
        const grp = findGroup(b.dataset.groupMenu!);
        if (grp) showGroupCtxMenu(e, grp);
      });
    });

    elSidebarNav.querySelectorAll<HTMLButtonElement>('[data-proj-menu]').forEach((b) => {
      b.addEventListener('click', (e) => {
        const proj = byId.get(b.dataset.projMenu!);
        if (proj) showProjectCtxMenu(e, proj);
      });
    });

    elSidebarNav.querySelectorAll<HTMLButtonElement>('[data-pinned-proj]').forEach((b) => {
      b.addEventListener('contextmenu', (e) => {
        const proj = byId.get(b.dataset.pinnedProj!);
        if (proj) showProjectCtxMenu(e, proj);
      });
    });

    // Wire drag-and-drop & right-click menu for project rows
    elSidebarNav.querySelectorAll<HTMLButtonElement>('[data-proj-drag]').forEach((item) => {
      item.addEventListener('contextmenu', (e) => {
        const proj = byId.get(item.dataset.projDrag!);
        if (proj) showProjectCtxMenu(e, proj);
      });
      item.addEventListener('dragstart', (e) => {
        draggedProjId = item.dataset.projDrag!;
        draggedGroupId = null;
        item.classList.add('is-dragging');
        e.dataTransfer?.setData('text/plain', `proj:${draggedProjId}`);
      });
      item.addEventListener('dragend', () => {
        draggedProjId = null;
        elSidebarNav.querySelectorAll('.is-dragging,.drop-above,.drop-below,.is-drop-target').forEach((n) => n.classList.remove('is-dragging', 'drop-above', 'drop-below', 'is-drop-target'));
      });
      item.addEventListener('dragover', (e) => {
        if (!draggedProjId || draggedProjId === item.dataset.projDrag) return;
        e.preventDefault();
        const rect = item.getBoundingClientRect();
        const after = e.clientY > rect.top + rect.height / 2;
        item.classList.toggle('drop-above', !after);
        item.classList.toggle('drop-below', after);
      });
      item.addEventListener('dragleave', () => item.classList.remove('drop-above', 'drop-below'));
      item.addEventListener('drop', (e) => {
        e.preventDefault();
        if (!draggedProjId || draggedProjId === item.dataset.projDrag) return;
        const rect = item.getBoundingClientRect();
        const after = e.clientY > rect.top + rect.height / 2;
        moveProjectInSidebar(draggedProjId, item.dataset.projCat!, item.dataset.projDrag!, after);
      });
    });

    // Wire drag-and-drop (reorder groups OR drop projects into groups) + right-click menu on group headers
    elSidebarNav.querySelectorAll<HTMLElement>('[data-cat-header]').forEach((hdr) => {
      const gid = hdr.dataset.catHeader!;
      hdr.addEventListener('contextmenu', (e) => {
        const grp = findGroup(gid);
        if (grp) showGroupCtxMenu(e, grp);
      });
      hdr.addEventListener('dragstart', (e) => {
        if (draggedProjId) return;
        draggedGroupId = gid;
        hdr.classList.add('is-dragging');
        e.dataTransfer?.setData('text/plain', `group:${gid}`);
      });
      hdr.addEventListener('dragend', () => {
        draggedGroupId = null;
        elSidebarNav.querySelectorAll('.is-dragging,.drop-above,.drop-below,.is-drop-target').forEach((n) => n.classList.remove('is-dragging', 'drop-above', 'drop-below', 'is-drop-target'));
      });
      hdr.addEventListener('dragover', (e) => {
        if (draggedProjId) {
          e.preventDefault();
          hdr.classList.add('is-drop-target');
        } else if (draggedGroupId && draggedGroupId !== gid) {
          e.preventDefault();
          const rect = hdr.getBoundingClientRect();
          const after = e.clientY > rect.top + rect.height / 2;
          hdr.classList.toggle('drop-above', !after);
          hdr.classList.toggle('drop-below', after);
        }
      });
      hdr.addEventListener('dragleave', () => hdr.classList.remove('is-drop-target', 'drop-above', 'drop-below'));
      hdr.addEventListener('drop', (e) => {
        e.preventDefault();
        hdr.classList.remove('is-drop-target', 'drop-above', 'drop-below');
        if (draggedProjId) {
          moveProjectInSidebar(draggedProjId, gid);
        } else if (draggedGroupId && draggedGroupId !== gid) {
          const rect = hdr.getBoundingClientRect();
          const after = e.clientY > rect.top + rect.height / 2;
          reorderSidebarGroup(draggedGroupId, gid, after);
        }
      });
    });

    // Allow dropping a project directly onto an empty group dropzone too
    elSidebarNav.querySelectorAll<HTMLElement>('[data-cat-drop]').forEach((wrap) => {
      const gid = wrap.dataset.catDrop!;
      const emptyLi = wrap.querySelector<HTMLElement>('.nav-group__empty');
      if (!emptyLi) return;
      emptyLi.addEventListener('dragover', (e) => { if (!draggedProjId) return; e.preventDefault(); emptyLi.classList.add('is-drop-target'); });
      emptyLi.addEventListener('dragleave', () => emptyLi.classList.remove('is-drop-target'));
      emptyLi.addEventListener('drop', (e) => {
        e.preventDefault();
        emptyLi.classList.remove('is-drop-target');
        if (draggedProjId) moveProjectInSidebar(draggedProjId, gid);
      });
    });
  }

  function wireLinks(rootEl: HTMLElement, activeTab?: IdeTab) {
    rootEl.querySelectorAll<HTMLButtonElement>('[data-open-project-tab]').forEach((b) => {
      b.addEventListener('click', () => {
        const id = b.dataset.openProjectTab;
        const sec = b.dataset.targetSection as ProjectSection | undefined;
        if (id) openOrActivate('project', { projectId: id, projectSection: sec });
      });
    });
    rootEl.querySelectorAll<HTMLButtonElement>('[data-open-category]').forEach((b) => {
      b.addEventListener('click', () => openOrActivate('category', { categoryId: b.dataset.openCategory as ProjectCategory }));
    });
    rootEl.querySelectorAll<HTMLButtonElement>('[data-open-kind]').forEach((b) => {
      b.addEventListener('click', () => openOrActivate(b.dataset.openKind as IdeTabKind));
    });
    rootEl.querySelectorAll<HTMLButtonElement>('[data-project-section]').forEach((b) => {
      b.addEventListener('click', () => {
        const t = activeTab || getActiveTab();
        if (t?.kind === 'project') {
          t.projectSection = b.dataset.projectSection as ProjectSection;
          if (t.projectSection === 'paper' && !t.paperViewMode) t.paperViewMode = 'formatted';
          if (t.projectId) t.url = projectTabUrl(t.projectId, t.projectSection, t.paperViewMode);
          t.scrollTop = 0;
          saveState(state);
          rebuildPane(t);
          showActivePane();
          renderInspector();
          syncUrl(t);
        }
      });
    });
    rootEl.querySelectorAll<HTMLButtonElement>('[data-action-print]').forEach((b) => {
      b.addEventListener('click', () => window.print());
    });
    rootEl.querySelectorAll<HTMLButtonElement>('[data-open-upload-paper]').forEach((b) => {
      b.addEventListener('click', () => openUploadPaperModal(b.dataset.openUploadPaper!));
    });
    rootEl.querySelectorAll<HTMLButtonElement>('[data-action-print-paper]').forEach((b) => {
      b.addEventListener('click', () => {
        const pid = b.dataset.actionPrintPaper!;
        const proj = getOrderedProjects().find((x) => x.id === pid);
        const t = activeTab || getActiveTab();
        if (!proj) return;
        const { activePaper } = resolveActivePaper(papersCache.get(pid), t?.selectedPaperId);
        void printPublicationPaper(proj, activePaper, state.theme);
      });
    });
    rootEl.querySelectorAll<HTMLButtonElement>('[data-action-export-paper-md]').forEach((b) => {
      b.addEventListener('click', () => {
        const pid = b.dataset.actionExportPaperMd!;
        const proj = getOrderedProjects().find((x) => x.id === pid);
        const t = activeTab || getActiveTab();
        if (!proj) return;
        const { activePaper } = resolveActivePaper(papersCache.get(pid), t?.selectedPaperId);
        const md = buildPaperMarkdownExport(proj, activePaper);
        const blob = new Blob([md], { type: 'text/markdown; charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${proj.id}-research-paper.md`;
        a.click();
        URL.revokeObjectURL(url);
      });
    });
    rootEl.querySelectorAll<HTMLButtonElement>('[data-paper-mode]').forEach((b) => {
      b.addEventListener('click', () => {
        const t = activeTab || getActiveTab();
        if (t?.kind !== 'project' || !t.projectId) return;
        t.paperViewMode = (b.dataset.paperMode as 'formatted' | 'pdf') || 'formatted';
        t.url = projectTabUrl(t.projectId, 'paper', t.paperViewMode);
        saveState(state);
        rebuildPane(t);
        showActivePane();
        syncUrl(t);
      });
    });
    rootEl.querySelectorAll<HTMLSelectElement>('[data-paper-select]').forEach((sel) => {
      sel.addEventListener('change', async () => {
        const t = activeTab || getActiveTab();
        if (t?.kind !== 'project' || !t.projectId) return;
        t.selectedPaperId = sel.value;
        saveState(state);
        if (sel.value !== '__auto__' && serverAvailable) {
          fetch(`/api/projects/${encodeURIComponent(t.projectId)}/papers/${encodeURIComponent(sel.value)}`, {
            method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1' },
            body: JSON.stringify({ setActive: true }),
          }).catch(() => {});
        }
        rebuildPane(t);
        showActivePane();
      });
    });
    rootEl.querySelectorAll<HTMLButtonElement>('[data-paper-delete]').forEach((b) => {
      b.addEventListener('click', async () => {
        const t = activeTab || getActiveTab();
        const paperId = b.dataset.paperDelete!;
        if (t?.kind !== 'project' || !t.projectId) return;
        if (!window.confirm('Delete this uploaded research paper from local storage?')) return;
        const r = await fetch(`/api/projects/${encodeURIComponent(t.projectId)}/papers/${encodeURIComponent(paperId)}`, {
          method: 'DELETE', headers: { 'X-OSKA-CSRF': '1' },
        });
        if (!r.ok) { window.alert(`Failed deleting paper (${r.status}).`); return; }
        const data = (await r.json()) as IdeProjectPapersState;
        papersCache.set(t.projectId, { activePaperId: data.activePaperId, papers: data.papers });
        t.selectedPaperId = data.activePaperId || '__auto__';
        if (!data.papers.some((x) => x.kind === 'pdf') && t.paperViewMode === 'pdf') {
          t.paperViewMode = 'formatted';
          t.url = projectTabUrl(t.projectId, 'paper', 'formatted');
          syncUrl(t, true);
        }
        saveState(state);
        rebuildPane(t);
        showActivePane();
      });
    });
    rootEl.querySelectorAll<HTMLButtonElement>('[data-open-edit-project]').forEach((b) => {
      b.addEventListener('click', () => openEditModal(b.dataset.openEditProject!));
    });
    rootEl.querySelectorAll<HTMLButtonElement>('[data-open-new-issue]').forEach((b) => {
      b.addEventListener('click', () => openNewIssueModal(b.dataset.openNewIssue!));
    });
    rootEl.querySelectorAll<HTMLButtonElement>('[data-admin-refresh]').forEach((b) => {
      b.addEventListener('click', () => loadAdminConsole());
    });
    rootEl.querySelectorAll<HTMLButtonElement>('[data-open-manage-groups]').forEach((b) => {
      b.addEventListener('click', () => openTaxonomyManagerModal());
    });
    rootEl.querySelectorAll<HTMLButtonElement>('[data-edit-group]').forEach((b) => {
      b.addEventListener('click', () => openGroupEditorModal(b.dataset.editGroup!));
    });
    rootEl.querySelectorAll<HTMLButtonElement>('[data-toggle-pin-project]').forEach((b) => {
      b.addEventListener('click', () => togglePinProject(b.dataset.togglePinProject!));
    });
    rootEl.querySelectorAll<HTMLButtonElement>('[data-open-resources-for]').forEach((b) => {
      b.addEventListener('click', () => {
        const pid = b.dataset.openResourcesFor || '';
        resourcesUi.projectFilter = pid;
        resourcesUi.activeGroup = '__all__';
        resourcesUi.search = '';
        openOrActivate('resources');
        const rt = findTab('resources');
        if (rt) { rebuildPane(rt); showActivePane(); }
      });
    });
    rootEl.querySelectorAll<HTMLButtonElement>('[data-open-tasks-for]').forEach((b) => {
      b.addEventListener('click', () => {
        const pid = b.dataset.openTasksFor || '';
        tasksUi.projectFilter = pid;
        tasksUi.activeView = '__all__';
        openOrActivate('tasks');
        const tt = findTab('tasks');
        if (tt) { rebuildPane(tt); showActivePane(); }
      });
    });
    rootEl.querySelectorAll<HTMLButtonElement>('[data-open-page-id]').forEach((b) => {
      b.addEventListener('click', () => {
        const pgId = b.dataset.openPageId || '';
        if (!pgId) return;
        pagesUi.activePageId = pgId;
        openOrActivate('pages');
        const pt = findTab('pages');
        if (pt) { rebuildPane(pt); showActivePane(); }
      });
    });
    rootEl.querySelectorAll<HTMLButtonElement>('[data-new-page-for]').forEach((b) => {
      b.addEventListener('click', () => void createNewWikiPage(b.dataset.newPageFor || ''));
    });
    rootEl.querySelectorAll<HTMLButtonElement>('[data-open-resource-item]').forEach((b) => {
      b.addEventListener('click', () => {
        const rid = b.dataset.openResourceItem || '';
        resourcesUi.focusItemId = rid;
        resourcesUi.activeCategory = '__all__';
        resourcesUi.activeGroup = '__all__';
        resourcesUi.search = '';
        openOrActivate('resources');
        const rt = findTab('resources');
        if (rt) { rebuildPane(rt); showActivePane(); }
      });
    });
  }

  let editInitialSig = '';
  let lastCommittedPrSig = '';
  let editPrInFlight = false;
  let editServerInFlight = false;

  function syncEditServerButtonState() {
    const srvBtn = document.getElementById('edit-server-btn') as HTMLButtonElement | null;
    if (!srvBtn) return;
    if (editServerInFlight) {
      srvBtn.disabled = true;
      srvBtn.textContent = 'Saving…';
      return;
    }
    const canSave = Boolean(serverAvailable && authUser && !authUser.mustResetPasswordOnFirstLogin);
    srvBtn.disabled = !canSave;
    srvBtn.textContent = 'Save to Server';
    if (!serverAvailable) srvBtn.title = 'Server API is unavailable';
    else if (!authUser) srvBtn.title = 'Sign in first to save changes to the server';
    else if (authUser.mustResetPasswordOnFirstLogin) srvBtn.title = 'Reset your temporary password first';
    else srvBtn.title = 'Save metadata & group changes to the shared database and audit log';
  }

  function getEditFormSig(): string {
    const fd = new FormData(elEditForm);
    return [
      String(fd.get('projectId') || ''),
      String(fd.get('summary') || '').trim(),
      String(fd.get('owner') || '').trim(),
      String(fd.get('priority') || '').trim(),
      String(fd.get('status') || '').trim(),
      String(fd.get('stage') || '').trim(),
    ].join('\u0000');
  }

  function syncEditPrButtonState() {
    const prBtn = document.getElementById('edit-pr-btn') as HTMLButtonElement | null;
    if (!prBtn) return;
    if (editPrInFlight) {
      prBtn.disabled = true;
      prBtn.textContent = 'Opening PR…';
      return;
    }
    const canAuth = Boolean(ghToken || serverGithubConfigured);
    const sig = getEditFormSig();
    if (!canAuth) {
      prBtn.disabled = true;
      prBtn.textContent = 'Commit & PR (Needs GitHub Auth)';
      return;
    }
    if (lastCommittedPrSig && sig === lastCommittedPrSig) {
      prBtn.disabled = true;
      return;
    }
    const dirty = sig !== editInitialSig;
    prBtn.disabled = !dirty;
    prBtn.textContent = ghToken ? `Commit & Open PR (@${ghUser})` : 'Commit & Open PR (Server)';
    prBtn.title = dirty ? 'Commit changes to a new branch and open a Pull Request' : 'Edit a field first to open a Pull Request';
  }

  elEditForm.addEventListener('input', () => syncEditPrButtonState());
  elEditForm.addEventListener('change', () => syncEditPrButtonState());

  function openEditModal(projectId: string) {
    const p = getOrderedProjects(true).find((x) => x.id === projectId);
    if (!p) return;
    (elEditForm.elements.namedItem('projectId') as HTMLInputElement).value = p.id;
    (elEditForm.elements.namedItem('displayName') as HTMLInputElement).value = p.name;
    const grpSel = document.getElementById('edit-project-group-select') as HTMLSelectElement | null;
    if (grpSel) {
      grpSel.innerHTML = state.taxonomy.groups
        .map((g) => `<option value="${esc(g.id)}" ${p.category === g.id ? 'selected' : ''}>${esc(groupDisplayText(g))}</option>`)
        .join('') + `<option value="__hide__" ${p.category === 'hidden' ? 'selected' : ''}>Hidden (Removed from sidebar)</option>`;
    }
    (elEditForm.elements.namedItem('summary') as HTMLTextAreaElement).value = p.summary;
    (elEditForm.elements.namedItem('owner') as HTMLInputElement).value = p.owner;
    (elEditForm.elements.namedItem('priority') as HTMLInputElement).value = p.priority;
    const statusSel = elEditForm.elements.namedItem('status') as HTMLSelectElement;
    statusSel.value = p.status;
    (elEditForm.elements.namedItem('stage') as HTMLInputElement).value = p.stage;
    editInitialSig = getEditFormSig();
    lastCommittedPrSig = '';
    editPrInFlight = false;
    editServerInFlight = false;
    elEditStatus.textContent = '';
    elEditBackdrop.hidden = false;
    enhanceSelects(elEditForm);
    if (grpSel) syncCustomSelect(grpSel);
    syncCustomSelect(statusSel);
    syncEditServerButtonState();
    syncEditPrButtonState();
  }

  async function commitEditAsPR(projectId: string, patch: Partial<IdeProject>) {
    if (editPrInFlight) return;
    const sig = getEditFormSig();
    if (lastCommittedPrSig && sig === lastCommittedPrSig) {
      elEditStatus.textContent = 'Already submitted — edit a field before opening another PR.';
      return;
    }
    const prBtn = document.getElementById('edit-pr-btn') as HTMLButtonElement | null;
    editPrInFlight = true;
    syncEditPrButtonState();
    try {
      if (serverAvailable && (ghToken || serverGithubConfigured)) {
        elEditStatus.textContent = 'Submitting branch, commit & PR via server…';
        const headers: Record<string, string> = { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1' };
        if (ghToken) headers['X-GitHub-Token'] = ghToken;
        const r = await fetch('/api/github/edit-pr', { method: 'POST', headers, body: JSON.stringify({ projectId, ...patch }) });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) { elEditStatus.textContent = `Error: ${d.error || r.status}`; return; }
        lastCommittedPrSig = sig;
        if (prBtn) prBtn.textContent = `PR #${d.number} Opened ✓`;
        elEditStatus.innerHTML = `PR opened: <a href="${esc(d.url)}" target="_blank" rel="noopener noreferrer" style="color:var(--accent-hover);">#${d.number}</a>`;
        return;
      }
      if (!ghToken) return;
      elEditStatus.textContent = 'Creating branch and PR on ZenOska/Oska-Wiki…';
      const headers = {
        Authorization: `Bearer ${ghToken}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
      };
      const repo = 'ZenOska/Oska-Wiki';
      const refRes = await fetch(`https://api.github.com/repos/${repo}/git/ref/heads/main`, { headers });
      if (!refRes.ok) throw new Error(`Failed to read main branch (${refRes.status})`);
      const refData = await refRes.json();
      const baseSha = refData.object.sha;

      const branch = `wiki/${projectId}-${Date.now().toString(36)}`;
      const createBranch = await fetch(`https://api.github.com/repos/${repo}/git/refs`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: baseSha }),
      });
      if (!createBranch.ok) throw new Error(`Failed to create branch (${createBranch.status})`);

      const filePath = `src/data/projects/${projectId}.json`;
      const existingRes = await fetch(`https://api.github.com/repos/${repo}/contents/${filePath}?ref=main`, { headers });
      let sha: string | undefined;
      let existingObj: Record<string, unknown> = { id: projectId };
      if (existingRes.ok) {
        const ef = await existingRes.json();
        sha = ef.sha;
        existingObj = JSON.parse(atob(String(ef.content).replace(/\n/g, '')));
      }
      const nextObj = {
        ...existingObj,
        summary: patch.summary,
        ownerRole: patch.owner,
        priority: patch.priority,
        status: patch.status,
        stage: patch.stage,
        manualOverrides: Array.from(new Set([...((existingObj.manualOverrides as string[]) || []), 'summary', 'ownerRole', 'priority', 'status', 'stage'])),
      };
      const putRes = await fetch(`https://api.github.com/repos/${repo}/contents/${filePath}`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          message: `docs(${projectId}): update project metadata via OSKA Wiki`,
          content: btoa(Array.from(new TextEncoder().encode(JSON.stringify(nextObj, null, 2) + '\n'), (b) => String.fromCharCode(b)).join('')),
          branch,
          sha,
        }),
      });
      if (!putRes.ok) throw new Error(`Failed to commit file (${putRes.status})`);

      const prRes = await fetch(`https://api.github.com/repos/${repo}/pulls`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          title: `docs(${projectId}): update project metadata via OSKA Wiki`,
          head: branch,
          base: 'main',
          body: `Live metadata update submitted via OSKA Wiki by @${ghUser}.\n\n- Updated fields: \`summary\`, \`ownerRole\`, \`priority\`, \`status\`, \`stage\`\n- Marked in \`manualOverrides\` so automated imports preserve human edits.`,
        }),
      });
      if (!prRes.ok) throw new Error(`Failed to open PR (${prRes.status})`);
      const pr = await prRes.json();
      lastCommittedPrSig = sig;
      if (prBtn) prBtn.textContent = `PR #${pr.number} Opened ✓`;
      elEditStatus.innerHTML = `PR opened: <a href="${esc(pr.html_url)}" target="_blank" rel="noopener noreferrer" style="color:var(--accent-hover);">#${pr.number}</a>`;
    } catch (err) {
      elEditStatus.textContent = `Error: ${(err as Error).message}`;
    } finally {
      editPrInFlight = false;
      syncEditPrButtonState();
    }
  }

  function buildPaneElement(tab: IdeTab): HTMLElement {
    const pane = document.createElement('div');
    pane.className = 'tab-pane';
    pane.dataset.tabPaneId = tab.id;
    pane.setAttribute('role', 'tabpanel');
    const projects = getOrderedProjects();

    if (tab.kind === 'feed') {
      if (!feedCache && !feedLoading) void loadFeed();
      pane.innerHTML = renderFeedView(feedCache, projects, state.taxonomy.groups, feedUi, feedRefreshing);
      pane.querySelector('[data-feed-refresh]')?.addEventListener('click', () => void refreshFeedLive());
      pane.querySelector<HTMLButtonElement>('[data-feed-dismiss-hl]')?.addEventListener('click', (e) => {
        feedUi.dismissedHighlightId = (e.currentTarget as HTMLButtonElement).dataset.feedDismissHl;
        rebuildPane(tab); showActivePane();
      });
      pane.querySelectorAll<HTMLButtonElement>('[data-feed-view-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          feedUi.viewMode = (btn.dataset.feedViewMode as FeedUiState['viewMode']) || 'stream';
          rebuildPane(tab); showActivePane();
        });
      });
      pane.querySelectorAll<HTMLButtonElement>('[data-feed-tracker-filter]').forEach((btn) => {
        btn.addEventListener('click', () => {
          feedUi.trackerFilter = (btn.dataset.feedTrackerFilter as FeedUiState['trackerFilter']) || '';
          rebuildPane(tab); showActivePane();
        });
      });
      pane.querySelector('[data-feed-trk-proj-toggle-all]')?.addEventListener('click', () => {
        if (feedUi.expandedProjects.size > 0) {
          feedUi.expandedProjects.clear();
        } else {
          pane.querySelectorAll<HTMLElement>('[data-feed-trk-proj]').forEach((el, i) => {
            if (i < 5 && el.dataset.feedTrkProj) feedUi.expandedProjects.add(el.dataset.feedTrkProj);
          });
        }
        rebuildPane(tab); showActivePane();
      });
      pane.querySelectorAll<HTMLElement>('[data-feed-trk-proj]').forEach((el) => {
        const toggle = () => {
          const repo = el.dataset.feedTrkProj!;
          if (feedUi.expandedProjects.has(repo)) feedUi.expandedProjects.delete(repo);
          else feedUi.expandedProjects.add(repo);
          rebuildPane(tab); showActivePane();
        };
        el.addEventListener('click', (e) => {
          const target = e.target as HTMLElement;
          if (target.closest('[data-stop-prop="1"]') || target.closest('a')) return;
          toggle();
        });
        el.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
        });
      });
      pane.querySelectorAll<HTMLElement>('[data-feed-member]').forEach((el) => {
        const pick = () => {
          feedUi.selectedMemberKey = el.dataset.feedMember || '';
          rebuildPane(tab); showActivePane();
        };
        el.addEventListener('click', pick);
        el.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); }
        });
      });
      pane.querySelector('[data-feed-toggle-ext]')?.addEventListener('click', () => {
        feedUi.showExternalMembers = !feedUi.showExternalMembers;
        rebuildPane(tab); showActivePane();
      });
      pane.querySelectorAll<HTMLButtonElement>('[data-feed-kind]').forEach((btn) => {
        btn.addEventListener('click', () => {
          feedUi.kindFilter = btn.dataset.feedKind || '';
          rebuildPane(tab); showActivePane();
        });
      });
      pane.querySelector<HTMLInputElement>('[data-feed-search]')?.addEventListener('input', (e) => {
        const inp = e.currentTarget as HTMLInputElement;
        const pos = inp.selectionStart ?? inp.value.length;
        feedUi.search = inp.value;
        rebuildPane(tab); showActivePane();
        const re = paneEls.get(tab.id)?.querySelector<HTMLInputElement>('[data-feed-search]');
        if (re) { re.focus(); re.setSelectionRange(pos, pos); }
      });
      pane.querySelector<HTMLSelectElement>('[data-feed-group]')?.addEventListener('change', (e) => {
        feedUi.groupFilter = (e.currentTarget as HTMLSelectElement).value;
        rebuildPane(tab); showActivePane();
      });
      pane.querySelectorAll<HTMLButtonElement>('[data-feed-stack-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          feedUi.stackMode = (btn.dataset.feedStackMode as 'burst' | 'repo' | 'flat') || 'burst';
          rebuildPane(tab); showActivePane();
        });
      });
      pane.querySelector('[data-feed-toggle-all]')?.addEventListener('click', () => {
        if (feedUi.expandedStacks.size > 0) {
          feedUi.expandedStacks.clear();
        } else {
          pane.querySelectorAll<HTMLElement>('[data-feed-stack-toggle]').forEach((el) => {
            if (el.dataset.feedStackToggle) feedUi.expandedStacks.add(el.dataset.feedStackToggle);
          });
        }
        rebuildPane(tab); showActivePane();
      });
      pane.querySelectorAll<HTMLElement>('[data-feed-stack-toggle]').forEach((el) => {
        const toggle = () => {
          const key = el.dataset.feedStackToggle!;
          if (feedUi.expandedStacks.has(key)) feedUi.expandedStacks.delete(key);
          else feedUi.expandedStacks.add(key);
          rebuildPane(tab); showActivePane();
        };
        el.addEventListener('click', (e) => {
          const target = e.target as HTMLElement;
          if (target.closest('[data-stop-prop="1"]') || target.closest('a')) return;
          toggle();
        });
        el.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
        });
      });
      const inkeskPatSlot = pane.querySelector<HTMLElement>('#inkesk-team-pat-slot');
      if (inkeskPatSlot) void loadInkeskTeamOverview(inkeskPatSlot);
    } else if (tab.kind === 'tasks') {
      pane.innerHTML = renderTasksHubView(state.tasksState, projects, bundle.principals, tasksUi);
      wireTaskControls(pane, tab);
    } else if (tab.kind === 'pages') {
      if (!wikiPages.some((pg) => pg.id === pagesUi.activePageId) && wikiPages[0]) {
        pagesUi.activePageId = wikiPages[0].id;
      }
      pane.innerHTML = renderNotionPagesView(wikiPages, projects, pagesUi, state.resourcesLibrary.items);
      pane.querySelector<HTMLInputElement>('[data-page-search]')?.addEventListener('input', (e) => {
        const inp = e.currentTarget as HTMLInputElement;
        const pos = inp.selectionStart ?? inp.value.length;
        pagesUi.search = inp.value;
        rebuildPane(tab); showActivePane();
        const re = paneEls.get(tab.id)?.querySelector<HTMLInputElement>('[data-page-search]');
        if (re) { re.focus(); re.setSelectionRange(pos, pos); }
      });
      pane.querySelectorAll<HTMLButtonElement>('[data-page-group-filter]').forEach((b) => {
        b.addEventListener('click', () => {
          const g = b.dataset.pageGroupFilter || '';
          pagesUi.groupFilter = pagesUi.groupFilter === g ? '' : g;
          if (!g) pagesUi.topicFilter = '';
          rebuildPane(tab); showActivePane();
        });
      });
      pane.querySelectorAll<HTMLButtonElement>('[data-page-topic-filter]').forEach((b) => {
        b.addEventListener('click', () => {
          const t = b.dataset.pageTopicFilter || '';
          pagesUi.topicFilter = pagesUi.topicFilter === t ? '' : t;
          rebuildPane(tab); showActivePane();
        });
      });
      pane.querySelector('[data-page-new]')?.addEventListener('click', () => void createNewWikiPage(pagesUi.projectFilter || ''));
      pane.querySelectorAll<HTMLButtonElement>('[data-page-select]').forEach((b) => {
        b.addEventListener('click', () => {
          pagesUi.activePageId = b.dataset.pageSelect!;
          rebuildPane(tab); showActivePane();
        });
      });
      pane.querySelector('[data-page-toggle-props]')?.addEventListener('click', () => {
        pagesUi.propsOpen = !pagesUi.propsOpen;
        rebuildPane(tab); showActivePane();
      });
      const activeId = pagesUi.activePageId;
      const activeMeta = wikiPages.find((x) => x.id === activeId);
      pane.querySelector<HTMLInputElement>('[data-page-title-input]')?.addEventListener('change', (e) => {
        const title = (e.currentTarget as HTMLInputElement).value.trim();
        if (activeId && title) {
          void savePagePatch(activeId, { title }).then(() => { rebuildPane(tab); showActivePane(); });
        }
      });
      pane.querySelector<HTMLSelectElement>('[data-page-group-select]')?.addEventListener('change', (e) => {
        const group = (e.currentTarget as HTMLSelectElement).value;
        if (activeId && group) void savePagePatch(activeId, { group }).then(() => { rebuildPane(tab); showActivePane(); });
      });
      pane.querySelector('[data-page-custom-group]')?.addEventListener('click', () => {
        const next = window.prompt('New note group / folder name:');
        if (activeId && next && next.trim()) {
          void savePagePatch(activeId, { group: next.trim().slice(0, 48) }).then(() => { rebuildPane(tab); showActivePane(); });
        }
      });
      pane.querySelector<HTMLInputElement>('[data-page-topics-input]')?.addEventListener('change', (e) => {
        const topics = (e.currentTarget as HTMLInputElement).value.split(',').map((t) => t.trim().toLowerCase().replace(/^#/, '')).filter(Boolean);
        if (activeId) void savePagePatch(activeId, { topics }).then(() => { rebuildPane(tab); showActivePane(); });
      });
      pane.querySelector<HTMLSelectElement>('[data-page-vis-select]')?.addEventListener('change', (e) => {
        const visibility = (e.currentTarget as HTMLSelectElement).value as 'team' | 'public';
        if (activeId) void savePagePatch(activeId, { visibility });
      });
      pane.querySelector<HTMLSelectElement>('[data-page-add-project]')?.addEventListener('change', (e) => {
        const pid = (e.currentTarget as HTMLSelectElement).value;
        if (!activeId || !activeMeta || !pid) return;
        const next = Array.from(new Set([...(activeMeta.linkedProjectIds || []), pid]));
        void savePagePatch(activeId, { linkedProjectIds: next }).then(() => { rebuildPane(tab); showActivePane(); });
      });
      pane.querySelectorAll<HTMLButtonElement>('[data-page-rem-project]').forEach((b) => {
        b.addEventListener('click', () => {
          if (!activeId || !activeMeta) return;
          const next = (activeMeta.linkedProjectIds || []).filter((id) => id !== b.dataset.pageRemProject);
          void savePagePatch(activeId, { linkedProjectIds: next }).then(() => { rebuildPane(tab); showActivePane(); });
        });
      });
      pane.querySelector<HTMLSelectElement>('[data-page-add-resource]')?.addEventListener('change', (e) => {
        const rid = (e.currentTarget as HTMLSelectElement).value;
        if (!activeId || !activeMeta || !rid) return;
        const next = Array.from(new Set([...(activeMeta.linkedResourceIds || []), rid]));
        void savePagePatch(activeId, { linkedResourceIds: next }).then(() => { rebuildPane(tab); showActivePane(); });
      });
      pane.querySelectorAll<HTMLButtonElement>('[data-page-rem-resource]').forEach((b) => {
        b.addEventListener('click', () => {
          if (!activeId || !activeMeta) return;
          const next = (activeMeta.linkedResourceIds || []).filter((id) => id !== b.dataset.pageRemResource);
          void savePagePatch(activeId, { linkedResourceIds: next }).then(() => { rebuildPane(tab); showActivePane(); });
        });
      });
      pane.querySelector<HTMLSelectElement>('[data-page-add-note]')?.addEventListener('change', (e) => {
        const nid = (e.currentTarget as HTMLSelectElement).value;
        if (!activeId || !activeMeta || !nid) return;
        const next = Array.from(new Set([...(activeMeta.linkedPageIds || []), nid]));
        void savePagePatch(activeId, { linkedPageIds: next }).then(() => { rebuildPane(tab); showActivePane(); });
      });
      pane.querySelectorAll<HTMLButtonElement>('[data-page-rem-note]').forEach((b) => {
        b.addEventListener('click', () => {
          if (!activeId || !activeMeta) return;
          const next = (activeMeta.linkedPageIds || []).filter((id) => id !== b.dataset.pageRemNote);
          void savePagePatch(activeId, { linkedPageIds: next }).then(() => { rebuildPane(tab); showActivePane(); });
        });
      });
      pane.querySelector<HTMLButtonElement>('[data-page-toggle-lock]')?.addEventListener('click', () => {
        if (!activeId || !activeMeta) return;
        const nextLocked = !activeMeta.locked;
        void savePagePatch(activeId, { locked: nextLocked }).then(() => {
          mountedEditors.get(tab.id)?.setReadonly(nextLocked);
          rebuildPane(tab); showActivePane();
          showToast(nextLocked ? 'Note locked (read-only)' : 'Note unlocked for editing');
        });
      });
      pane.querySelector<HTMLButtonElement>('[data-page-toggle-pin]')?.addEventListener('click', () => {
        if (!activeId || !activeMeta) return;
        void savePagePatch(activeId, { pinned: !activeMeta.pinned }).then(() => { rebuildPane(tab); showActivePane(); });
      });
      pane.querySelector<HTMLButtonElement>('[data-page-save-now]')?.addEventListener('click', () => {
        const ed = mountedEditors.get(tab.id);
        const md = ed ? ed.getMarkdown() : pageMarkdownCache.get(activeId) || '';
        const titleEl = pane.querySelector<HTMLInputElement>('[data-page-title-input]');
        void savePagePatch(activeId, { markdown: md, title: titleEl?.value.trim() || undefined });
        showToast('Saved note to Markdown');
      });
      pane.querySelector<HTMLButtonElement>('[data-page-export-md]')?.addEventListener('click', () => {
        const ed = mountedEditors.get(tab.id);
        const md = ed ? ed.getMarkdown() : pageMarkdownCache.get(activeId) || '';
        const blob = new Blob([md], { type: 'text/markdown; charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a'); a.href = url; a.download = `${activeId}.md`; a.click(); URL.revokeObjectURL(url);
      });
      pane.querySelector<HTMLButtonElement>('[data-page-delete]')?.addEventListener('click', async () => {
        if (!activeId || !window.confirm('Delete this note permanently?')) return;
        if (serverAvailable) {
          await fetch(`/api/pages/${encodeURIComponent(activeId)}`, { method: 'DELETE', headers: { 'X-OSKA-CSRF': '1' } }).catch(() => {});
        }
        wikiPages = wikiPages.filter((p) => p.id !== activeId);
        pageMarkdownCache.delete(activeId);
        pagesUi.activePageId = wikiPages[0]?.id || '';
        rebuildPane(tab); showActivePane(); renderSidebar(); renderInspector();
        showToast('Deleted note');
      });
      window.requestAnimationFrame(() => void mountPagesPaneEditor(tab, pane));
    } else if (tab.kind === 'home') {
      pane.innerHTML = renderHomeView(bundle, projects, state.taxonomy.groups, state.taxonomy.pinnedProjectIds);
    } else if (tab.kind === 'category' && tab.categoryId) {
      const grp = findGroup(tab.categoryId) || state.taxonomy.groups[0];
      if (grp) {
        pane.innerHTML = renderCategoryView(projects, grp, tab.filterText || '', tab.filterSelect || '');
      }
      const tIn = pane.querySelector<HTMLInputElement>('[data-cat-filter="text"]');
      const sSel = pane.querySelector<HTMLSelectElement>('[data-cat-filter="status"]');
      const apply = () => {
        tab.filterText = tIn?.value || '';
        tab.filterSelect = sSel?.value || '';
        saveState(state);
        rebuildPane(tab);
        const re = paneEls.get(tab.id)?.querySelector<HTMLInputElement>('[data-cat-filter="text"]');
        if (re) { re.focus(); re.setSelectionRange(re.value.length, re.value.length); }
      };
      tIn?.addEventListener('input', apply);
      sSel?.addEventListener('change', apply);
    } else if (tab.kind === 'project' && tab.projectId) {
      const p = getOrderedProjects(true).find((x) => x.id === tab.projectId);
      if (p) {
        const st = detailStatus.get(p.id);
        const loadState = st === 'error' ? 'error' : p.detailLoaded ? 'idle' : 'loading';
        pane.innerHTML = renderProjectView(
          bundle,
          projects,
          p,
          tab.projectSection || 'overview',
          ghUser,
          loadState,
          papersCache.get(p.id) || null,
          tab.paperViewMode || 'formatted',
          tab.selectedPaperId,
          state.taxonomy.pinnedProjectIds.includes(p.id),
          state.tasksState,
          tasksUi,
          wikiPages
        );
        wireTaskControls(pane, tab);
        if (!p.detailLoaded && st !== 'error') ensureProjectDetail(p.id);
        if (tab.projectSection === 'paper') void ensureProjectPapers(p.id);
        const docReader = pane.querySelector<HTMLElement>('[data-doc-reader]');
        if (docReader && p.docs?.length) {
          const activePath = docReader.querySelector<HTMLElement>('[data-doc-active-path]');
          const activeMeta = docReader.querySelector<HTMLElement>('[data-doc-active-meta]');
          const activeBody = docReader.querySelector<HTMLElement>('[data-doc-active-body]');
          docReader.querySelectorAll<HTMLButtonElement>('[data-doc-idx]').forEach((btn) => {
            btn.addEventListener('click', () => {
              const idx = Number(btn.dataset.docIdx || 0);
              const doc = p.docs?.[idx];
              if (!doc || !activeBody) return;
              docReader.querySelectorAll('.doc-reader__item').forEach((n) => { n.classList.remove('is-active'); n.setAttribute('aria-selected', 'false'); });
              btn.classList.add('is-active');
              btn.setAttribute('aria-selected', 'true');
              if (activePath) activePath.textContent = doc.path;
              if (activeMeta) activeMeta.textContent = `${doc.size.toLocaleString()} B · ${doc.source}${doc.truncatedLarge ? ' · excerpted (large file)' : ''}`;
              activeBody.innerHTML = renderSafeMarkdown(doc.content);
              hydrateMermaid(activeBody);
              hydrateCodeCopy(activeBody);
            });
          });
        }
      }
    } else if (tab.kind === 'connectors') {
      pane.innerHTML = renderConnectorsView(state.connectors, ghUser);
      pane.querySelector<HTMLFormElement>('[data-gh-auth-form]')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget as HTMLFormElement);
        const token = String(fd.get('token') || '').trim();
        if (!token) return;
        const res = await fetch('https://api.github.com/user', { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' } });
        if (!res.ok) { window.alert(`GitHub token rejected (${res.status}).`); return; }
        const u = await res.json();
        ghToken = token;
        ghUser = u.login;
        sessionStorage.setItem(GH_TOKEN_SESSION_KEY, token);
        sessionStorage.setItem(GH_USER_SESSION_KEY, u.login);
        if (serverAvailable) {
          fetch('/api/github/pat/verify', {
            method: 'POST',
            headers: { 'X-OSKA-CSRF': '1', 'X-GitHub-Token': token },
          }).catch(() => {});
        }
        rebuildPane(tab);
        showActivePane();
      });
      pane.querySelector('[data-gh-logout]')?.addEventListener('click', () => {
        ghToken = null; ghUser = null;
        sessionStorage.removeItem(GH_TOKEN_SESSION_KEY);
        sessionStorage.removeItem(GH_USER_SESSION_KEY);
        if (serverAvailable) {
          fetch('/api/github/pat/verify', {
            method: 'DELETE',
            headers: { 'X-OSKA-CSRF': '1' },
          }).catch(() => {});
        }
        rebuildPane(tab); showActivePane();
      });
      pane.querySelector('[data-ws-export]')?.addEventListener('click', () => {
        const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a'); a.href = url; a.download = 'oska-wiki-workspace.json'; a.click(); URL.revokeObjectURL(url);
      });
      pane.querySelector<HTMLInputElement>('[data-ws-import]')?.addEventListener('change', async (e) => {
        const input = e.currentTarget as HTMLInputElement | null;
        const file = input?.files?.[0];
        if (!file) return;
        try {
          const imported = JSON.parse(await file.text()) as Partial<IdePersistedState>;
          state = {
            ...state,
            ...imported,
            taxonomy: imported.taxonomy ? normalizeTaxonomy(imported.taxonomy, bundle) : state.taxonomy,
          };
          commitTaxonomyChange();
          paneEls.forEach((el) => el.remove()); paneEls.clear();
          applyTheme(); applyChrome(); renderTabs(); renderSidebar(); showActivePane(); renderInspector();
        } catch { window.alert('Invalid workspace JSON file.'); }
      });
      pane.querySelector('[data-reset-sidebar-order]')?.addEventListener('click', () => {
        if (!window.confirm('Reset all sidebar groups, headers, order, renames, and hidden projects to default?')) return;
        state.taxonomy = buildDefaultTaxonomy(bundle);
        collapsedSidebarGroups.clear();
        collapsedSidebarGroups.add('library');
        state.taxonomy.groups.filter((g) => g.collapsedByDefault).forEach((g) => collapsedSidebarGroups.add(g.id));
        commitTaxonomyChange();
      });
      pane.querySelector<HTMLFormElement>('[data-add-connector-form]')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget as HTMLFormElement);
        const url = safeUrl(String(fd.get('url') || ''));
        if (!url) { window.alert('Enter a valid http(s) URL.'); return; }
        state.connectors.push({
          id: uid('conn-custom'),
          name: String(fd.get('name') || '').trim(),
          kind: String(fd.get('kind') || 'custom') as 'custom',
          url,
          status: 'connected',
          description: String(fd.get('description') || '').trim(),
        });
        saveState(state); rebuildPane(tab); showActivePane();
      });
      pane.querySelectorAll<HTMLButtonElement>('[data-del-connector]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.connectors = state.connectors.filter((c) => c.id !== btn.dataset.delConnector);
          saveState(state); rebuildPane(tab); showActivePane();
        });
      });
    } else if (tab.kind === 'resources') {
      pane.innerHTML = renderAdvancedResourcesView(state.resourcesLibrary, projects, resourcesUi, wikiPages);
      pane.querySelectorAll<HTMLButtonElement>('[data-res-cat]').forEach((b) => {
        b.addEventListener('click', () => {
          resourcesUi.activeCategory = b.dataset.resCat || '__all__';
          resourcesUi.activeGroup = '__all__';
          resourcesUi.focusItemId = '';
          rebuildPane(tab); showActivePane();
        });
      });
      pane.querySelectorAll<HTMLButtonElement>('[data-res-new-cat]').forEach((b) => {
        b.addEventListener('click', () => openResCatEditorModal());
      });
      pane.querySelectorAll<HTMLButtonElement>('[data-res-edit-cat]').forEach((b) => {
        b.addEventListener('click', () => openResCatEditorModal(b.dataset.resEditCat!));
      });
      pane.querySelectorAll<HTMLButtonElement>('[data-res-focus-item]').forEach((b) => {
        b.addEventListener('click', () => {
          resourcesUi.focusItemId = b.dataset.resFocusItem || '';
          rebuildPane(tab); showActivePane();
        });
      });
      pane.querySelectorAll<HTMLButtonElement>('[data-res-group]').forEach((b) => {
        b.addEventListener('click', () => {
          resourcesUi.activeGroup = b.dataset.resGroup || '__all__';
          resourcesUi.focusItemId = '';
          rebuildPane(tab); showActivePane();
        });
      });
      pane.querySelectorAll<HTMLButtonElement>('[data-res-project]').forEach((b) => {
        b.addEventListener('click', () => {
          resourcesUi.projectFilter = b.dataset.resProject || '';
          resourcesUi.focusItemId = '';
          rebuildPane(tab); showActivePane();
        });
      });
      pane.querySelector<HTMLInputElement>('[data-res-search]')?.addEventListener('input', (e) => {
        const inp = e.currentTarget as HTMLInputElement;
        const pos = inp.selectionStart ?? inp.value.length;
        resourcesUi.search = inp.value;
        resourcesUi.focusItemId = '';
        rebuildPane(tab); showActivePane();
        const re = paneEls.get(tab.id)?.querySelector<HTMLInputElement>('[data-res-search]');
        if (re) { re.focus(); re.setSelectionRange(pos, pos); }
      });
      pane.querySelector<HTMLSelectElement>('[data-res-kind]')?.addEventListener('change', (e) => {
        resourcesUi.kindFilter = (e.currentTarget as HTMLSelectElement).value;
        rebuildPane(tab); showActivePane();
      });
      pane.querySelector<HTMLSelectElement>('[data-res-sort]')?.addEventListener('change', (e) => {
        resourcesUi.sortBy = (e.currentTarget as HTMLSelectElement).value as ResourcesUiState['sortBy'];
        rebuildPane(tab); showActivePane();
      });
      pane.querySelectorAll<HTMLButtonElement>('[data-res-view]').forEach((b) => {
        b.addEventListener('click', () => {
          resourcesUi.viewMode = (b.dataset.resView as 'cards' | 'list') || 'list';
          rebuildPane(tab); showActivePane();
        });
      });
      pane.querySelectorAll<HTMLButtonElement>('[data-res-tag]').forEach((b) => {
        b.addEventListener('click', () => {
          const tag = b.dataset.resTag || '';
          resourcesUi.tagFilter = resourcesUi.tagFilter === tag ? '' : tag;
          rebuildPane(tab); showActivePane();
        });
      });
      pane.querySelectorAll<HTMLButtonElement>('[data-res-toggle-star]').forEach((b) => {
        b.addEventListener('click', () => {
          const item = state.resourcesLibrary.items.find((x) => x.id === b.dataset.resToggleStar);
          if (!item) return;
          item.starred = !item.starred;
          commitResourcesChange();
          showToast(item.starred ? `Starred ${item.title}` : `Unstarred ${item.title}`);
        });
      });
      pane.querySelectorAll<HTMLButtonElement>('[data-res-copy-usage]').forEach((b) => {
        b.addEventListener('click', async () => {
          const txt = b.dataset.resCopyUsage || '';
          try { await navigator.clipboard.writeText(txt); showToast('Copied to clipboard'); } catch {}
        });
      });
      pane.querySelectorAll<HTMLButtonElement>('[data-res-new-item]').forEach((b) => {
        b.addEventListener('click', () => openResourceEditorModal());
      });
      pane.querySelectorAll<HTMLButtonElement>('[data-res-new-paper]').forEach((b) => {
        b.addEventListener('click', () => openResourceEditorModal(undefined, { categoryId: 'papers', kind: 'paper' }));
      });
      pane.querySelectorAll<HTMLButtonElement>('[data-res-edit-item]').forEach((b) => {
        b.addEventListener('click', () => openResourceEditorModal(b.dataset.resEditItem!));
      });
      pane.querySelectorAll<HTMLButtonElement>('[data-res-del-item]').forEach((b) => {
        b.addEventListener('click', () => {
          const id = b.dataset.resDelItem!;
          const idx = state.resourcesLibrary.items.findIndex((x) => x.id === id);
          if (idx < 0) return;
          const [removed] = state.resourcesLibrary.items.splice(idx, 1);
          commitResourcesChange();
          showToast(`Removed ${removed.title}`, {
            actionLabel: 'Undo',
            onAction: () => { state.resourcesLibrary.items.splice(idx, 0, removed); commitResourcesChange(); },
            durationMs: 4200,
          });
        });
      });
      pane.querySelectorAll<HTMLButtonElement>('[data-res-new-group]').forEach((b) => {
        b.addEventListener('click', () => openResGroupEditorModal());
      });
      pane.querySelectorAll<HTMLButtonElement>('[data-res-edit-group]').forEach((b) => {
        b.addEventListener('click', () => openResGroupEditorModal(b.dataset.resEditGroup!));
      });
      pane.querySelectorAll<HTMLButtonElement>('[data-res-open-stars]').forEach((b) => {
        b.addEventListener('click', () => void openGitHubStarsModal());
      });
    } else {
      pane.innerHTML = renderStaticView(bundle, projects, tab, state.taxonomy.groups);
      if (tab.kind === 'graph') {
        const sIn = pane.querySelector<HTMLInputElement>('[data-graph-search]');
        const rSel = pane.querySelector<HTMLSelectElement>('[data-graph-rel]');
        const cEl = pane.querySelector<HTMLElement>('[data-graph-count]');
        const rows = Array.from(pane.querySelectorAll<HTMLTableRowElement>('[data-graph-table] tbody tr'));
        const canvas = pane.querySelector<HTMLElement>('[data-graph-canvas]');
        const mkEls = (rels: typeof bundle.relationships) => {
          const ns = new Map<string, { data: { id: string; label: string } }>();
          const es = rels.map((r) => {
            if (!ns.has(r.source)) ns.set(r.source, { data: { id: r.source, label: r.source } });
            if (!ns.has(r.target)) ns.set(r.target, { data: { id: r.target, label: r.target } });
            return { data: { id: r.id, source: r.source, target: r.target, label: r.relation } };
          });
          return [...ns.values(), ...es];
        };
        let cy: cytoscape.Core | null = null;
        if (canvas) {
          cy = cytoscape({
            container: canvas,
            elements: mkEls(bundle.relationships),
            layout: { name: 'cose', animate: false, padding: 55, nodeRepulsion: () => 8000 },
            style: [
              { selector: 'node', style: { label: 'data(label)', 'background-color': '#3b82f6', color: '#e6edf3', 'text-background-color': '#0d1117', 'text-background-opacity': 0.85, 'text-background-padding': '2px', 'font-size': 11, width: 24, height: 24 } },
              { selector: 'edge', style: { label: 'data(label)', 'font-size': 9, color: '#8b949e', 'curve-style': 'bezier', 'target-arrow-shape': 'triangle', 'line-color': '#4b5563', 'target-arrow-color': '#4b5563', width: 1.5 } },
            ],
          });
          cy.on('tap', 'node', (ev) => { const id = ev.target.id(); if (projects.some((p) => p.id === id)) openOrActivate('project', { projectId: id }); });
          graphs.set(tab.id, cy);
        }
        const applyG = () => {
          const q = (sIn?.value || '').trim().toLowerCase();
          const rel = rSel?.value || '';
          const filtered = bundle.relationships.filter((r) => (!rel || r.relation === rel) && (!q || `${r.source} ${r.relation} ${r.target} ${r.rationale}`.toLowerCase().includes(q)));
          rows.forEach((row) => { row.hidden = !((!rel || row.dataset.rel === rel) && (!q || (row.dataset.hay || '').includes(q))); });
          if (cEl) cEl.textContent = `${filtered.length} relationship${filtered.length === 1 ? '' : 's'}`;
          if (cy) { cy.elements().remove(); cy.add(mkEls(filtered)); cy.layout({ name: 'cose', animate: false, padding: 55, nodeRepulsion: () => 8000 }).run(); cy.fit(undefined, 55); }
        };
        sIn?.addEventListener('input', applyG);
        rSel?.addEventListener('change', applyG);
      }
    }

    pane.addEventListener('scroll', () => {
      if (!pane.hidden) tab.scrollTop = pane.scrollTop;
    }, { passive: true });
    wireLinks(pane, tab);
    hydrateMermaid(pane);
    hydrateCodeCopy(pane);
    enhanceSelects(pane);
    return pane;
  }

  function rebuildPane(tab: IdeTab) {
    const old = paneEls.get(tab.id);
    // Capture live scroll offset BEFORE detaching old pane so expanding stacks/tasks never jumps to top!
    const prevScroll = old && !old.hidden ? old.scrollTop : (tab.scrollTop || 0);
    tab.scrollTop = prevScroll;

    const cy = graphs.get(tab.id);
    if (cy) { cy.destroy(); graphs.delete(tab.id); }
    const ed = mountedEditors.get(tab.id);
    if (ed) { mountedEditors.delete(tab.id); void ed.destroy(); }

    const next = buildPaneElement(tab);
    next.classList.add('no-pane-anim');
    next.hidden = tab.id !== state.activeTabId;
    if (old) old.replaceWith(next);
    else elMain.appendChild(next);
    paneEls.set(tab.id, next);

    // Restore scroll AFTER element is live in the DOM
    if (!next.hidden && prevScroll > 0) {
      next.scrollTop = prevScroll;
      window.requestAnimationFrame(() => { if (!next.hidden) next.scrollTop = prevScroll; });
    }
  }

  function showActivePane() {
    const active = getActiveTab();
    if (!active) return;
    if (!paneEls.has(active.id)) {
      const el = buildPaneElement(active);
      elMain.appendChild(el);
      paneEls.set(active.id, el);
    }
    paneEls.forEach((el, id) => { el.hidden = id !== active.id; });
    const activeEl = paneEls.get(active.id);
    if (activeEl && active.scrollTop > 0 && Math.abs(activeEl.scrollTop - active.scrollTop) > 2) {
      const target = active.scrollTop;
      activeEl.scrollTop = target;
      window.requestAnimationFrame(() => { if (!activeEl.hidden) activeEl.scrollTop = target; });
    }
    if (active.kind === 'graph') {
      const cy = graphs.get(active.id);
      window.requestAnimationFrame(() => { try { cy?.resize(); cy?.fit(undefined, 55); } catch {} });
    } else if (active.kind === 'operations') {
      window.requestAnimationFrame(() => { loadAdminConsole(); });
    }
  }

  function renderInspector() {
    const active = getActiveTab();
    elInspector.innerHTML = buildInspectorHtml(bundle, getOrderedProjects(true), active, state.tabs, state.closedTabs.length, state.resourcesLibrary.items, state.tasksState, wikiPages);
    if (active) wireLinks(elInspector, active);
  }

  function paletteItems(query: string) {
    const q = query.trim().toLowerCase();
    const allProjs = getOrderedProjects(true);
    const pinnedItems = state.taxonomy.pinnedProjectIds
      .map((id) => allProjs.find((p) => p.id === id))
      .filter((p): p is IdeProject => Boolean(p))
      .map((p) => ({ label: p.name, meta: `Pinned · ${p.categoryLabel}`, icon: ICONS.pin, run: () => openOrActivate('project', { projectId: p.id }) }));
    const list = [
      ...pinnedItems,
      { label: 'Activity Feed', meta: 'Global · Default', icon: ICONS.feed, run: () => openOrActivate('feed') },
      { label: 'Tasks (Google Tasks + Board)', meta: `Global · ${state.tasksState.items.filter((t) => !t.completed).length} open`, icon: ICONS.checkSquare, run: () => openOrActivate('tasks') },
      { label: 'Pages / Notes (Slash Block Editor)', meta: `Global · ${wikiPages.length} notes`, icon: ICONS.fileText, run: () => openOrActivate('pages') },
      { label: 'New Page / Note', meta: 'Action', icon: ICONS.plus, run: () => void createNewWikiPage('') },
      { label: 'Resources (Skills, Papers & Refs)', meta: `Global · ${state.resourcesLibrary.items.length}`, icon: ICONS.bookmark, run: () => openOrActivate('resources') },
      { label: 'Add Research Paper Reference', meta: 'Action', icon: ICONS.paper, run: () => { openOrActivate('resources'); openResourceEditorModal(undefined, { categoryId: 'papers', kind: 'paper' }); } },
      { label: 'Home / Portfolio', meta: 'Global', icon: ICONS.home, run: () => openOrActivate('home') },
      { label: 'Add Resource / Skill', meta: 'Action', icon: ICONS.plus, run: () => { openOrActivate('resources'); openResourceEditorModal(); } },
      { label: 'Import from GitHub Stars', meta: 'Action', icon: ICONS.star, run: () => { openOrActivate('resources'); void openGitHubStarsModal(); } },
      ...state.taxonomy.groups.map((g) => ({
        label: groupDisplayText(g),
        meta: `Group · ${g.projectIds.length}`,
        icon: groupIcon(g.icon),
        run: () => openOrActivate('category', { categoryId: g.id }),
      })),
      { label: 'New Sidebar Group / Header', meta: 'Action', icon: ICONS.folderPlus, run: () => openGroupEditorModal() },
      { label: 'Manage Groups, Pinned & Hidden', meta: 'Action', icon: ICONS.sliders, run: () => openTaxonomyManagerModal() },
      { label: 'Connectors & GitHub Auth', meta: 'Global', icon: ICONS.plug, run: () => openOrActivate('connectors') },
      { label: 'Handoff Rollup', meta: 'Global', icon: ICONS.activity, run: () => openOrActivate('handoff-rollup') },
      { label: 'Knowledge Graph', meta: 'Global', icon: ICONS.graph, run: () => openOrActivate('graph') },
      { label: 'Reopen Closed Tab', meta: 'Action', icon: ICONS.rotateCcw, run: reopenClosedTab },
      { label: 'Toggle Theme (Light / Dark)', meta: 'Action', icon: state.theme === 'dark' ? ICONS.sun : ICONS.moon, run: () => { state.theme = state.theme === 'dark' ? 'light' : 'dark'; applyTheme(); saveState(state); } },
      ...allProjs.map((p) => ({ label: p.name, meta: `${p.categoryLabel} · ${p.stage}`, icon: ICONS.box, run: () => openOrActivate('project', { projectId: p.id }) })),
    ];
    return q ? list.filter((it) => `${it.label} ${it.meta}`.toLowerCase().includes(q)) : list;
  }

  function renderPalette() {
    const items = paletteItems(elPaletteInput.value);
    paletteIdx = Math.max(0, Math.min(paletteIdx, items.length - 1));
    elPaletteResults.innerHTML = items.length === 0
      ? '<div style="padding:20px;text-align:center;color:var(--text-muted);font-size:13px;">No matches found.</div>'
      : items.slice(0, 26).map((it, i) => `<button type="button" class="palette-item ${i === paletteIdx ? 'is-selected' : ''}" data-pi="${i}"><span class="palette-item__main"><span class="palette-item__icon">${it.icon}</span><span>${esc(it.label)}</span></span><span class="palette-item__meta">${esc(it.meta)}</span></button>`).join('');
    elPaletteResults.querySelectorAll<HTMLButtonElement>('[data-pi]').forEach((b) => b.addEventListener('click', () => { const it = items[Number(b.dataset.pi)]; elPaletteBackdrop.hidden = true; it?.run(); }));
  }

  // Global bindings
  document.getElementById('ide-brand-btn')?.addEventListener('click', () => openOrActivate('feed'));
  document.getElementById('ide-search-btn')?.addEventListener('click', () => { elPaletteBackdrop.hidden = false; elPaletteInput.value = ''; paletteIdx = 0; renderPalette(); elPaletteInput.focus(); });
  document.getElementById('ide-sidebar-toggle')?.addEventListener('click', () => { state.sidebarOpen = !state.sidebarOpen; saveState(state); applyChrome(); });
  document.getElementById('ide-inspector-toggle')?.addEventListener('click', () => { state.inspectorOpen = !state.inspectorOpen; saveState(state); applyChrome(); });
  document.getElementById('ide-refresh-tab-btn')?.addEventListener('click', () => { const a = getActiveTab(); if (a) { rebuildPane(a); showActivePane(); renderInspector(); } });
  document.getElementById('ide-reopen-tab-btn')?.addEventListener('click', reopenClosedTab);
  document.getElementById('ide-new-group-btn')?.addEventListener('click', () => openGroupEditorModal());
  document.getElementById('ide-manage-groups-btn')?.addEventListener('click', () => openTaxonomyManagerModal());
  elThemeBtn.addEventListener('click', () => { state.theme = state.theme === 'dark' ? 'light' : 'dark'; applyTheme(); saveState(state); });
  elSidebarFilter.addEventListener('input', renderSidebar);

  // Universal modal header close buttons
  document.querySelectorAll<HTMLButtonElement>('[data-modal-close]').forEach((btn) => {
    btn.addEventListener('click', () => {
      closeActiveSelect(false);
      const target = document.getElementById(btn.dataset.modalClose!);
      if (target) target.hidden = true;
    });
  });

  // Group Editor Modal bindings
  elGroupEditorBackdrop.addEventListener('click', (e) => { if (e.target === elGroupEditorBackdrop) { closeActiveSelect(false); elGroupEditorBackdrop.hidden = true; } });
  document.getElementById('group-editor-cancel-btn')?.addEventListener('click', () => { closeActiveSelect(false); elGroupEditorBackdrop.hidden = true; });
  elGroupEditorDeleteBtn.addEventListener('click', () => {
    const gid = (elGroupEditorForm.elements.namedItem('editingGroupId') as HTMLInputElement).value;
    if (!gid) return;
    elGroupEditorBackdrop.hidden = true;
    openTaxonomyManagerModal();
    const box = elTaxMgrContent.querySelector<HTMLElement>(`[data-tax-del-box="${CSS.escape(gid)}"]`);
    if (box) box.hidden = false;
  });
  elGroupEditorForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(elGroupEditorForm);
    const editingId = String(fd.get('editingGroupId') || '').trim();
    const label = String(fd.get('label') || '').trim().slice(0, 60);
    const brand = '';
    const icon = String(fd.get('icon') || 'folder') as GroupIconKey;
    const description = String(fd.get('description') || '').trim().slice(0, 280);
    const pinned = fd.get('pinned') === 'on';
    const collapsedByDefault = fd.get('collapsedByDefault') === 'on';
    if (!label) { elGroupEditorStatus.textContent = 'Group header name is required.'; return; }

    if (editingId) {
      const existing = findGroup(editingId);
      if (existing) {
        existing.label = label;
        existing.brand = brand;
        existing.icon = icon;
        existing.description = description;
        existing.pinned = pinned;
        existing.collapsedByDefault = collapsedByDefault;
      }
    } else {
      const existingIds = new Set(state.taxonomy.groups.map((g) => g.id));
      const newGroup: SidebarGroup = {
        id: slugifyGroupId(label, existingIds),
        label,
        brand,
        description,
        icon,
        pinned,
        collapsedByDefault,
        projectIds: [],
      };
      if (pinned) {
        let lastPinned = -1;
        state.taxonomy.groups.forEach((g, idx) => { if (g.pinned) lastPinned = idx; });
        state.taxonomy.groups.splice(lastPinned + 1, 0, newGroup);
      } else {
        state.taxonomy.groups.push(newGroup);
      }
    }
    elGroupEditorBackdrop.hidden = true;
    closeActiveSelect(false);
    commitTaxonomyChange();
    showToast(editingId ? `Updated group "${label}"` : `Created group "${label}"`);
  });

  // Manage Groups & Hidden Projects Modal bindings
  elTaxMgrBackdrop.addEventListener('click', (e) => { if (e.target === elTaxMgrBackdrop) { closeActiveSelect(false); elTaxMgrBackdrop.hidden = true; } });
  document.getElementById('tax-mgr-close-btn')?.addEventListener('click', () => { closeActiveSelect(false); elTaxMgrBackdrop.hidden = true; });
  document.getElementById('tax-mgr-new-btn')?.addEventListener('click', () => { closeActiveSelect(false); elTaxMgrBackdrop.hidden = true; openGroupEditorModal(); });
  document.getElementById('tax-mgr-reset-btn')?.addEventListener('click', () => {
    if (!window.confirm('Reset all sidebar groups, headers, pinned items, project placement, renames, and hidden projects back to default?')) return;
    state.taxonomy = buildDefaultTaxonomy(bundle);
    collapsedSidebarGroups.clear();
    collapsedSidebarGroups.add('library');
    state.taxonomy.groups.filter((g) => g.collapsedByDefault).forEach((g) => collapsedSidebarGroups.add(g.id));
    commitTaxonomyChange();
    renderTaxonomyManagerContent();
    showToast('Reset sidebar taxonomy to defaults');
  });

  document.addEventListener('click', (e) => { if (!elCtxMenu.hidden && !elCtxMenu.contains(e.target as Node)) hideCtxMenu(); });
  elPaletteBackdrop.addEventListener('click', (e) => { if (e.target === elPaletteBackdrop) elPaletteBackdrop.hidden = true; });
  elPaletteInput.addEventListener('input', () => { paletteIdx = 0; renderPalette(); });
  elPaletteInput.addEventListener('keydown', (e) => {
    const items = paletteItems(elPaletteInput.value);
    if (e.key === 'ArrowDown') { e.preventDefault(); paletteIdx = Math.min(items.length - 1, paletteIdx + 1); renderPalette(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); paletteIdx = Math.max(0, paletteIdx - 1); renderPalette(); }
    else if (e.key === 'Enter' && items[paletteIdx]) { e.preventDefault(); const fn = items[paletteIdx].run; elPaletteBackdrop.hidden = true; fn(); }
    else if (e.key === 'Escape') elPaletteBackdrop.hidden = true;
  });

  function applyProjectTaxonomyFromEditForm(id: string, fd: FormData, opts?: { skipSync?: boolean }): boolean {
    const nextDisplayName = String(fd.get('displayName') || '').trim();
    const nextGroupId = String(fd.get('groupId') || '').trim();
    const canonical = bundle.projects.find((p) => p.id === id)?.name;
    let taxDirty = false;
    if (nextDisplayName && nextDisplayName !== canonical) {
      if (state.taxonomy.projectRenames[id] !== nextDisplayName) {
        state.taxonomy.projectRenames[id] = nextDisplayName.slice(0, 80);
        taxDirty = true;
      }
    } else if (state.taxonomy.projectRenames[id]) {
      delete state.taxonomy.projectRenames[id];
      taxDirty = true;
    }
    if (nextGroupId === '__hide__') {
      if (!state.taxonomy.hiddenProjectIds.includes(id)) {
        for (const g of state.taxonomy.groups) g.projectIds = g.projectIds.filter((pid) => pid !== id);
        state.taxonomy.hiddenProjectIds.push(id);
        taxDirty = true;
      }
    } else if (nextGroupId && findGroup(nextGroupId)) {
      const curr = state.taxonomy.groups.find((g) => g.projectIds.includes(id));
      if (curr?.id !== nextGroupId || state.taxonomy.hiddenProjectIds.includes(id)) {
        for (const g of state.taxonomy.groups) g.projectIds = g.projectIds.filter((pid) => pid !== id);
        state.taxonomy.hiddenProjectIds = state.taxonomy.hiddenProjectIds.filter((pid) => pid !== id);
        findGroup(nextGroupId)!.projectIds.push(id);
        taxDirty = true;
      }
    }
    if (taxDirty) commitTaxonomyChange(opts);
    return taxDirty;
  }

  elEditBackdrop.addEventListener('click', (e) => { if (e.target === elEditBackdrop) { closeActiveSelect(false); elEditBackdrop.hidden = true; } });
  document.getElementById('edit-cancel-btn')?.addEventListener('click', () => { closeActiveSelect(false); elEditBackdrop.hidden = true; });
  elEditForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(elEditForm);
    const id = String(fd.get('projectId'));
    state.localEdits[id] = {
      summary: String(fd.get('summary') || '').trim(),
      owner: String(fd.get('owner') || '').trim(),
      priority: String(fd.get('priority') || '').trim(),
      status: String(fd.get('status') || '').trim(),
      stage: String(fd.get('stage') || '').trim(),
    };
    applyProjectTaxonomyFromEditForm(id, fd);
    saveState(state);
    const t = findTab('project', undefined, id);
    if (t) rebuildPane(t);
    renderSidebar(); showActivePane(); renderInspector();
    closeActiveSelect(false);
    elEditBackdrop.hidden = true;
    showToast('Project metadata saved');
  });
  document.getElementById('edit-pr-btn')?.addEventListener('click', async () => {
    const fd = new FormData(elEditForm);
    const id = String(fd.get('projectId'));
    const patch = {
      summary: String(fd.get('summary') || '').trim(),
      owner: String(fd.get('owner') || '').trim(),
      priority: String(fd.get('priority') || '').trim(),
      status: String(fd.get('status') || '').trim(),
      stage: String(fd.get('stage') || '').trim(),
    };
    state.localEdits[id] = patch;
    applyProjectTaxonomyFromEditForm(id, fd);
    saveState(state);
    await commitEditAsPR(id, patch);
  });

  document.getElementById('edit-server-btn')?.addEventListener('click', async () => {
    if (editServerInFlight) return;
    if (!serverAvailable || !authUser) {
      elEditStatus.textContent = 'Sign in required to save edits to the server.';
      return;
    }
    if (authUser.mustResetPasswordOnFirstLogin) {
      elEditStatus.textContent = 'Reset your temporary password first.';
      return;
    }
    const fd = new FormData(elEditForm);
    const id = String(fd.get('projectId') || '').trim();
    if (!id) {
      elEditStatus.textContent = 'Missing project ID.';
      return;
    }
    const patch = {
      summary: String(fd.get('summary') || '').trim(),
      owner: String(fd.get('owner') || '').trim(),
      priority: String(fd.get('priority') || '').trim(),
      status: String(fd.get('status') || '').trim().toLowerCase(),
      stage: String(fd.get('stage') || '').trim(),
    };

    editServerInFlight = true;
    syncEditServerButtonState();
    elEditStatus.textContent = 'Saving to server…';
    try {
      const r = await fetch(`/api/projects/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1' },
        body: JSON.stringify(patch),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        elEditStatus.textContent = `Server error: ${d.error || `HTTP ${r.status}`}`;
        return;
      }

      const savedRecord = d?.record && typeof d.record === 'object' ? d.record : {};
      state.localEdits[id] = {
        ...patch,
        ...(typeof savedRecord.summary === 'string' ? { summary: savedRecord.summary } : {}),
        ...(typeof savedRecord.owner === 'string' ? { owner: savedRecord.owner } : {}),
        ...(typeof savedRecord.priority === 'string' ? { priority: savedRecord.priority } : {}),
        ...(typeof savedRecord.status === 'string' ? { status: savedRecord.status } : {}),
        ...(typeof savedRecord.stage === 'string' ? { stage: savedRecord.stage } : {}),
      };

      const taxDirty = applyProjectTaxonomyFromEditForm(id, fd, { skipSync: true });
      let taxNote = '';
      if (taxDirty) {
        const taxRes = await saveTaxonomyToServerNow();
        if (!taxRes.ok) {
          saveState(state);
          elEditStatus.textContent = `Metadata saved, but group/name update failed: ${taxRes.error || 'Unknown error'}`;
          return;
        }
        taxNote = ' + sidebar/group updated';
      }

      saveState(state);
      for (const tab of state.tabs) {
        if (['feed', 'home', 'category', 'handoff-rollup', 'project', 'reference', 'resources'].includes(tab.kind)) {
          const old = paneEls.get(tab.id);
          if (old) { old.remove(); paneEls.delete(tab.id); }
        }
      }
      renderSidebar();
      showActivePane();
      renderInspector();

      const storageLabel = d.storage === 'neon-postgres'
        ? 'Neon Postgres'
        : `src/data/projects/${id}.json`;
      elEditStatus.textContent = `Saved to server (${storageLabel})${taxNote} & recorded in audit log.`;
      showToast('Saved to server');
    } catch (err) {
      elEditStatus.textContent = `Network error: ${err instanceof Error ? err.message : 'Unable to reach server.'}`;
    } finally {
      editServerInFlight = false;
      syncEditServerButtonState();
    }
  });

  elAuthBtn?.addEventListener('click', () => openAuthModal(false));
  elAuthBackdrop.addEventListener('click', (e) => { if (e.target === elAuthBackdrop && !authUser?.mustResetPasswordOnFirstLogin) elAuthBackdrop.hidden = true; });
  elIssueBackdrop.addEventListener('click', (e) => { if (e.target === elIssueBackdrop) { closeActiveSelect(false); elIssueBackdrop.hidden = true; } });
  document.getElementById('issue-cancel-btn')?.addEventListener('click', () => { closeActiveSelect(false); elIssueBackdrop.hidden = true; });
  document.getElementById('issue-copy-btn')?.addEventListener('click', () => {
    const fd = new FormData(elIssueForm);
    const md = `# ${fd.get('title')}\n\nLabels: ${fd.get('typeLabel')}, ${fd.get('priorityLabel')}\n\n${fd.get('body')}`;
    navigator.clipboard?.writeText(md);
    elIssueStatus.textContent = 'Copied Issue Markdown to clipboard.';
    showToast('Issue Markdown copied');
  });
  elIssueForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(elIssueForm);
    const headers: Record<string, string> = { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1' };
    if (ghToken) headers['X-GitHub-Token'] = ghToken;
    elIssueStatus.textContent = 'Submitting issue to ZenOska/Oska-Wiki…';
    const r = await fetch('/api/github/issue', {
      method: 'POST', headers,
      body: JSON.stringify({
        title: fd.get('title'),
        body: fd.get('body'),
        labels: [fd.get('typeLabel'), fd.get('priorityLabel')].filter(Boolean),
      }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { elIssueStatus.textContent = `Error: ${d.error || r.status}`; return; }
    elIssueStatus.innerHTML = `Issue opened: <a href="${esc(d.url)}" target="_blank" rel="noopener noreferrer" style="color:var(--accent-hover);">#${d.number}</a>`;
  });

  elPaperUploadBackdrop.addEventListener('click', (e) => { if (e.target === elPaperUploadBackdrop) elPaperUploadBackdrop.hidden = true; });
  document.getElementById('paper-upload-cancel-btn')?.addEventListener('click', () => { elPaperUploadBackdrop.hidden = true; });
  elPaperUploadForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(elPaperUploadForm);
    const projectId = String(fd.get('projectId') || '');
    const fileInput = document.getElementById('paper-file-input') as HTMLInputElement | null;
    const file = fileInput?.files?.[0];
    if (!projectId || !file) { elPaperUploadStatus.textContent = 'Select a .pdf, .md, or .txt file first.'; return; }
    if (file.size > 25 * 1024 * 1024) { elPaperUploadStatus.textContent = 'File exceeds 25 MB limit.'; return; }

    const subBtn = document.getElementById('paper-upload-submit-btn') as HTMLButtonElement | null;
    if (subBtn) subBtn.disabled = true;
    elPaperUploadStatus.textContent = `Uploading & extracting ${file.name}…`;

    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed reading file from disk.'));
        reader.readAsDataURL(file);
      });
      const r = await fetch(`/api/projects/${encodeURIComponent(projectId)}/papers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1' },
        body: JSON.stringify({
          filename: file.name,
          mimeType: file.type,
          base64,
          title: String(fd.get('title') || '').trim(),
          authors: String(fd.get('authors') || '').trim(),
          keywords: String(fd.get('keywords') || '').trim(),
          abstract: String(fd.get('abstract') || '').trim(),
          companionMarkdown: String(fd.get('companionMarkdown') || '').trim(),
          setActive: true,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        elPaperUploadStatus.textContent = `Error: ${d.error || `HTTP ${r.status}`}`;
        return;
      }
      papersCache.set(projectId, { activePaperId: d.activePaperId, papers: d.papers });
      papersLoaded.add(projectId);
      const t = findTab('project', undefined, projectId);
      if (t) {
        t.projectSection = 'paper';
        t.selectedPaperId = d.paper?.id;
        // Show formatted view if text was extracted or markdown uploaded; otherwise jump straight to PDF viewer!
        t.paperViewMode = d.paper?.kind === 'pdf' && !d.paper?.formattedMarkdown ? 'pdf' : 'formatted';
        t.url = projectTabUrl(projectId, 'paper', t.paperViewMode);
        saveState(state);
        rebuildPane(t);
        showActivePane();
        syncUrl(t);
      }
      elPaperUploadBackdrop.hidden = true;
    } catch (err) {
      elPaperUploadStatus.textContent = `Error: ${(err as Error).message}`;
    } finally {
      if (subBtn) subBtn.disabled = false;
    }
  });

  // Resources, Categories & Groups Editor Modal bindings
  elResProjFilter.addEventListener('input', renderResProjectPicker);
  elResEditorBackdrop.addEventListener('click', (e) => { if (e.target === elResEditorBackdrop) { closeActiveSelect(false); elResEditorBackdrop.hidden = true; } });
  document.getElementById('res-editor-cancel-btn')?.addEventListener('click', () => { closeActiveSelect(false); elResEditorBackdrop.hidden = true; });
  elResEditorForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(elResEditorForm);
    const editingId = String(fd.get('editingItemId') || '').trim();
    const title = String(fd.get('title') || '').trim().slice(0, 160);
    const url = safeUrl(String(fd.get('url') || ''));
    if (!title || !url) { showToast('Enter a valid title and http(s) URL'); return; }
    const categoryId = String(fd.get('categoryId') || state.resourcesLibrary.categories[0]?.id || 'skills');
    const kind = String(fd.get('kind') || 'skill') as ResourceKind;
    const groupId = String(fd.get('groupId') || state.resourcesLibrary.groups[0]?.id || 'general');
    const authors = String(fd.get('authors') || '').trim().slice(0, 180) || undefined;
    const year = String(fd.get('year') || '').trim().slice(0, 16) || undefined;
    const venue = String(fd.get('venue') || '').trim().slice(0, 140) || undefined;
    const description = String(fd.get('description') || '').trim().slice(0, 420);
    const usageNote = String(fd.get('usageNote') || '').trim().slice(0, 260);
    const tags = Array.from(new Set(String(fd.get('tags') || '').split(',').map((t) => t.trim().toLowerCase().replace(/^#/, '')).filter(Boolean))).slice(0, 16);
    const starred = fd.get('starred') === 'on';
    const linkedProjectIds = Array.from(selectedResProjects);
    const linkedPageIds = Array.from(selectedResPages);
    const relatedResourceIds = Array.from(selectedResRelated);

    if (editingId) {
      const idx = state.resourcesLibrary.items.findIndex((x) => x.id === editingId);
      if (idx >= 0) {
        state.resourcesLibrary.items[idx] = {
          ...state.resourcesLibrary.items[idx],
          title, url, categoryId, kind, groupId, authors, year, venue, description, usageNote, tags,
          linkedProjectIds, linkedPageIds, relatedResourceIds, starred,
        };
      }
    } else {
      state.resourcesLibrary.items.unshift({
        id: uid('res'),
        title, url, categoryId, kind, groupId, authors, year, venue, description, usageNote, tags,
        linkedProjectIds, linkedPageIds, relatedResourceIds, starred,
        addedAt: new Date().toISOString().slice(0, 10),
      });
    }
    closeActiveSelect(false);
    elResEditorBackdrop.hidden = true;
    commitResourcesChange();
    showToast(editingId ? `Updated "${title}"` : `Added "${title}"`);
  });

  // Resource Category Editor Modal bindings
  elResCatBackdrop.addEventListener('click', (e) => { if (e.target === elResCatBackdrop) { closeActiveSelect(false); elResCatBackdrop.hidden = true; } });
  document.getElementById('res-cat-cancel-btn')?.addEventListener('click', () => { closeActiveSelect(false); elResCatBackdrop.hidden = true; });
  elResCatDeleteBtn.addEventListener('click', () => {
    const cid = (elResCatForm.elements.namedItem('editingCategoryId') as HTMLInputElement).value;
    if (!cid || state.resourcesLibrary.categories.length <= 1) return;
    if (!window.confirm('Delete this resource category? Items and groups in it will move to the first remaining category.')) return;
    state.resourcesLibrary.categories = state.resourcesLibrary.categories.filter((c) => c.id !== cid);
    const fallbackCat = state.resourcesLibrary.categories[0].id;
    state.resourcesLibrary.groups.forEach((g) => { if (g.categoryId === cid) g.categoryId = fallbackCat; });
    state.resourcesLibrary.items.forEach((it) => { if (it.categoryId === cid) it.categoryId = fallbackCat; });
    if (resourcesUi.activeCategory === cid) resourcesUi.activeCategory = '__all__';
    closeActiveSelect(false);
    elResCatBackdrop.hidden = true;
    commitResourcesChange();
    showToast('Deleted resource category');
  });
  elResCatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(elResCatForm);
    const editingId = String(fd.get('editingCategoryId') || '').trim();
    const name = String(fd.get('name') || '').trim().slice(0, 60);
    if (!name) return;
    const color = String(fd.get('color') || 'purple') as TabGroupColor;
    const icon = String(fd.get('icon') || 'bookmark') as GroupIconKey;
    const description = String(fd.get('description') || '').trim().slice(0, 220);
    if (editingId) {
      const existing = state.resourcesLibrary.categories.find((c) => c.id === editingId);
      if (existing) { existing.name = name; existing.color = color; existing.icon = icon; existing.description = description; }
    } else {
      const ids = new Set(state.resourcesLibrary.categories.map((c) => c.id));
      state.resourcesLibrary.categories.push({ id: slugifyGroupId(name, ids), name, color, icon, description });
    }
    closeActiveSelect(false);
    elResCatBackdrop.hidden = true;
    commitResourcesChange();
    showToast(editingId ? `Updated category "${name}"` : `Created category "${name}"`);
  });

  // Resource Group Editor Modal bindings
  elResGroupBackdrop.addEventListener('click', (e) => { if (e.target === elResGroupBackdrop) { closeActiveSelect(false); elResGroupBackdrop.hidden = true; } });
  document.getElementById('res-grp-cancel-btn')?.addEventListener('click', () => { closeActiveSelect(false); elResGroupBackdrop.hidden = true; });
  elResGroupDeleteBtn.addEventListener('click', () => {
    const gid = (elResGroupForm.elements.namedItem('editingGroupId') as HTMLInputElement).value;
    if (!gid || state.resourcesLibrary.groups.length <= 1) return;
    if (!window.confirm('Delete this resource group? Items in it will move to the first remaining group.')) return;
    state.resourcesLibrary.groups = state.resourcesLibrary.groups.filter((g) => g.id !== gid);
    const fallbackId = state.resourcesLibrary.groups[0].id;
    state.resourcesLibrary.items.forEach((it) => { if (it.groupId === gid) it.groupId = fallbackId; });
    if (resourcesUi.activeGroup === gid) resourcesUi.activeGroup = '__all__';
    closeActiveSelect(false);
    elResGroupBackdrop.hidden = true;
    commitResourcesChange();
    showToast('Deleted resource group');
  });
  elResGroupForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(elResGroupForm);
    const editingId = String(fd.get('editingGroupId') || '').trim();
    const name = String(fd.get('name') || '').trim().slice(0, 60);
    if (!name) return;
    const categoryId = String(fd.get('categoryId') || state.resourcesLibrary.categories[0]?.id || 'skills');
    const color = String(fd.get('color') || 'blue') as TabGroupColor;
    const icon = String(fd.get('icon') || 'bookmark') as GroupIconKey;
    const description = String(fd.get('description') || '').trim().slice(0, 220);
    if (editingId) {
      const existing = state.resourcesLibrary.groups.find((g) => g.id === editingId);
      if (existing) { existing.name = name; existing.categoryId = categoryId; existing.color = color; existing.icon = icon; existing.description = description; }
    } else {
      const ids = new Set(state.resourcesLibrary.groups.map((g) => g.id));
      state.resourcesLibrary.groups.push({ id: slugifyGroupId(name, ids), name, categoryId, color, icon, description });
    }
    closeActiveSelect(false);
    elResGroupBackdrop.hidden = true;
    commitResourcesChange();
    showToast(editingId ? `Updated group "${name}"` : `Created group "${name}"`);
  });

  // Import from GitHub Stars Modal bindings
  elGhStarsBackdrop.addEventListener('click', (e) => { if (e.target === elGhStarsBackdrop) { closeActiveSelect(false); elGhStarsBackdrop.hidden = true; } });
  document.getElementById('gh-stars-close-btn')?.addEventListener('click', () => { closeActiveSelect(false); elGhStarsBackdrop.hidden = true; });
  elGhStarsSearch.addEventListener('input', renderGitHubStarsList);
  elGhStarsSkillsOnly.addEventListener('change', renderGitHubStarsList);

  // Quick Tasks Top-Bar Drawer & Task/List Modal bindings
  elQtBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    elQtDrawer.hidden = !elQtDrawer.hidden;
    if (!elQtDrawer.hidden) renderQuickTasksDrawer();
  });
  document.addEventListener('click', (e) => {
    if (!elQtDrawer.hidden && !elQtDrawer.contains(e.target as Node) && !elQtBtn?.contains(e.target as Node)) {
      elQtDrawer.hidden = true;
    }
  });

  elTaskEditorBackdrop.addEventListener('click', (e) => { if (e.target === elTaskEditorBackdrop) { closeActiveSelect(false); elTaskEditorBackdrop.hidden = true; } });
  document.getElementById('task-editor-cancel-btn')?.addEventListener('click', () => { closeActiveSelect(false); elTaskEditorBackdrop.hidden = true; });
  elTaskEditorForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(elTaskEditorForm);
    const id = String(fd.get('taskId') || '');
    const title = String(fd.get('title') || '').trim().slice(0, 220);
    if (!title) return;
    const assignees = fd.getAll('assignees').map((v) => String(v).trim()).filter(Boolean);
    const notes = String(fd.get('notes') || '').trim().slice(0, 2000);
    const listId = String(fd.get('listId') || state.tasksState.lists[0]?.id || 'my-tasks');
    const projectId = String(fd.get('projectId') || '');
    const dueDate = String(fd.get('dueDate') || '');
    const priority = (String(fd.get('priority') || 'none') as TaskPriority);
    const starred = fd.get('starred') === 'on';
    const now = new Date().toISOString();

    if (!id) {
      state.tasksState.items.unshift({
        id: `task-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        listId,
        title,
        notes,
        completed: false,
        completedAt: '',
        starred,
        dueDate,
        priority,
        assignee: assignees[0] || '',
        assignees,
        projectId,
        subtasks: [],
        order: 0,
        createdAt: now,
        updatedAt: now,
      });
      closeActiveSelect(false);
      elTaskEditorBackdrop.hidden = true;
      if (elNewProjectBackdrop) elNewProjectBackdrop.hidden = true;
      commitTasksChange();
      showToast('Task created & synced with team');
      return;
    }

    const t = state.tasksState.items.find((x) => x.id === id);
    if (!t) return;
    t.title = title;
    t.notes = notes;
    t.listId = listId;
    t.projectId = projectId;
    t.dueDate = dueDate;
    t.priority = priority;
    t.assignee = assignees[0] || '';
    t.assignees = assignees;
    t.starred = starred;
    t.updatedAt = now;
    closeActiveSelect(false);
    elTaskEditorBackdrop.hidden = true;
    commitTasksChange();
    showToast('Task updated');
  });

  const elNewProjectBackdrop = document.getElementById('new-project-backdrop');
  const elNewProjectForm = document.getElementById('new-project-form') as HTMLFormElement | null;
  document.getElementById('ide-new-project-btn')?.addEventListener('click', () => {
    if (!elNewProjectBackdrop || !elNewProjectForm) return;
    elNewProjectForm.reset();
    const grpSel = document.getElementById('new-project-group-select') as HTMLSelectElement | null;
    if (grpSel) {
      grpSel.innerHTML = state.taxonomy.groups.map((g) => `<option value="${esc(g.id)}">${esc(groupDisplayText(g))}</option>`).join('');
      enhanceSelects(elNewProjectForm);
      syncCustomSelect(grpSel);
    }
    elNewProjectBackdrop.hidden = false;
    (elNewProjectForm.elements.namedItem('name') as HTMLInputElement | null)?.focus();
  });
  elNewProjectBackdrop?.addEventListener('click', (e) => {
    if (e.target === elNewProjectBackdrop) { closeActiveSelect(false); elNewProjectBackdrop.hidden = true; }
  });
  document.getElementById('new-project-cancel-btn')?.addEventListener('click', () => {
    closeActiveSelect(false);
    if (elNewProjectBackdrop) elNewProjectBackdrop.hidden = true;
  });
  elNewProjectForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(elNewProjectForm);
    const name = String(fd.get('name') || '').trim();
    if (!name) return;
    const category = String(fd.get('category') || state.taxonomy.groups[0]?.id || 'independent');
    const summary = String(fd.get('summary') || '').trim();
    const repoUrl = String(fd.get('repoUrl') || '').trim();
    const status = String(fd.get('status') || 'active');
    const visibility = String(fd.get('visibility') || 'private');
    const owner = String(fd.get('owner') || '').trim();
    const language = String(fd.get('language') || '').trim();
    const submitBtn = document.getElementById('new-project-submit-btn') as HTMLButtonElement | null;
    if (submitBtn) submitBtn.disabled = true;
    try {
      const r = await fetch('/api/projects/custom', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-OSKA-CSRF': '1' },
        body: JSON.stringify({ name, category, summary, repoUrl, status, visibility, owner, language }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.project) {
        showToast(d.error || `Failed to create project (${r.status})`);
        return;
      }
      const p = d.project as IdeProject;
      if (!bundle.projects.some((x) => x.id === p.id)) bundle.projects.push(p);
      detailCache.set(p.id, p as any);
      detailStatus.set(p.id, 'loaded');
      const grp = state.taxonomy.groups.find((g) => g.id === category);
      if (grp && !grp.projectIds.includes(p.id)) {
        grp.projectIds.unshift(p.id);
        syncTaxonomyToServer();
      }
      closeActiveSelect(false);
      if (elNewProjectBackdrop) elNewProjectBackdrop.hidden = true;
      renderSidebar();
      openOrActivate('project', { projectId: p.id, projectSection: 'overview' });
      showToast(`Created project "${p.name}"`);
    } catch {
      showToast('Failed to reach server to create project.');
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  elTaskListBackdrop.addEventListener('click', (e) => { if (e.target === elTaskListBackdrop) { closeActiveSelect(false); elTaskListBackdrop.hidden = true; } });
  document.getElementById('task-list-cancel-btn')?.addEventListener('click', () => { closeActiveSelect(false); elTaskListBackdrop.hidden = true; });
  elTaskListDeleteBtn.addEventListener('click', () => {
    const lid = (elTaskListForm.elements.namedItem('editingListId') as HTMLInputElement).value;
    if (!lid || state.tasksState.lists.length <= 1) return;
    if (!window.confirm('Delete this task list? Tasks in it will move to the first remaining list.')) return;
    state.tasksState.lists = state.tasksState.lists.filter((l) => l.id !== lid);
    const fallbackId = state.tasksState.lists[0].id;
    state.tasksState.items.forEach((t) => { if (t.listId === lid) t.listId = fallbackId; });
    if (tasksUi.activeView === lid) tasksUi.activeView = '__all__';
    closeActiveSelect(false);
    elTaskListBackdrop.hidden = true;
    commitTasksChange();
    showToast('Deleted task list');
  });
  elTaskListForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(elTaskListForm);
    const editingId = String(fd.get('editingListId') || '').trim();
    const name = String(fd.get('name') || '').trim().slice(0, 60);
    if (!name) return;
    const color = String(fd.get('color') || 'blue') as TabGroupColor;
    const visibility = fd.get('visibility') === 'personal' ? 'personal' : 'team';
    if (editingId) {
      const existing = state.tasksState.lists.find((l) => l.id === editingId);
      if (existing) { existing.name = name; existing.color = color; existing.visibility = visibility; }
    } else {
      const ids = new Set(state.tasksState.lists.map((l) => l.id));
      state.tasksState.lists.push({ id: slugifyGroupId(name, ids), name, color, visibility });
    }
    closeActiveSelect(false);
    elTaskListBackdrop.hidden = true;
    commitTasksChange();
    showToast(editingId ? `Updated list "${name}"` : `Created list "${name}"`);
  });

  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && getActiveTab()?.kind === 'pages') {
      e.preventDefault();
      const activeId = pagesUi.activePageId;
      const tab = getActiveTab();
      if (activeId && tab) {
        const ed = mountedEditors.get(tab.id);
        const md = ed ? ed.getMarkdown() : pageMarkdownCache.get(activeId) || '';
        void savePagePatch(activeId, { markdown: md });
        showToast('Saved page to Markdown');
      }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (elPaletteBackdrop.hidden) { elPaletteBackdrop.hidden = false; elPaletteInput.value = ''; paletteIdx = 0; renderPalette(); elPaletteInput.focus(); }
      else elPaletteBackdrop.hidden = true;
    } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 't') {
      e.preventDefault();
      reopenClosedTab();
    } else if (e.key === 'Escape') {
      closeActiveSelect(false);
      hideCtxMenu();
      elQtDrawer.hidden = true;
      elPaletteBackdrop.hidden = true;
      elEditBackdrop.hidden = true;
      elIssueBackdrop.hidden = true;
      elPaperUploadBackdrop.hidden = true;
      elGroupEditorBackdrop.hidden = true;
      elTaxMgrBackdrop.hidden = true;
      elResEditorBackdrop.hidden = true;
      elResCatBackdrop.hidden = true;
      elResGroupBackdrop.hidden = true;
      elGhStarsBackdrop.hidden = true;
      elTaskEditorBackdrop.hidden = true;
      if (elNewProjectBackdrop) elNewProjectBackdrop.hidden = true;
      elTaskListBackdrop.hidden = true;
      if (!authUser?.mustResetPasswordOnFirstLogin) elAuthBackdrop.hidden = true;
    }
  });

  window.addEventListener('resize', () => {
    const a = getActiveTab();
    if (a?.kind === 'graph') { try { graphs.get(a.id)?.resize(); graphs.get(a.id)?.fit(undefined, 55); } catch {} }
  });

  window.addEventListener('popstate', () => {
    const spec = routeToSpec(window.location.pathname, bundle, state.taxonomy);
    openOrActivate(spec.kind, { ...spec, replaceUrl: true });
  });

  applyTheme();
  applyChrome();
  updateQuickTasksBadge();
  enhanceSelects(document);
  const initial = routeToSpec(window.location.pathname, bundle, state.taxonomy);
  openOrActivate(initial.kind, { ...initial, replaceUrl: true });
  updateAuthButton();

  // Probe production Node server (/api/auth/me); silently degrades on static astro preview
  fetch('/api/auth/me')
    .then((r) => (r.ok ? r.json() : null))
    .then(async (data) => {
      if (!data) return;
      serverGithubConfigured = !!data.serverGithubConfigured;
      if (data.persistenceMode === 'browser-local') {
        serverAvailable = false;
        authUser = null;
        updateAuthButton();
        return;
      }
      serverAvailable = true;
      authUser = data.authenticated ? data.user : null;
      if (data.authRequired && !authUser && !window.location.pathname.startsWith('/login')) {
        window.location.replace(`/login/?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
        return;
      }
      updateAuthButton();
      if (authUser?.mustResetPasswordOnFirstLogin) openAuthModal(true);
      await hydrateFromServer();
    })
    .catch(() => { updateAuthButton(); });
}

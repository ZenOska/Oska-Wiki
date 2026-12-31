export type ProjectCategory = string;

export type GroupIconKey = 'star' | 'layers' | 'folder' | 'play' | 'box' | 'flask' | 'shield' | 'bookmark';

export interface SidebarGroup {
  id: string;
  label: string;
  brand?: string;
  description?: string;
  icon: GroupIconKey;
  pinned?: boolean;
  collapsedByDefault?: boolean;
  projectIds: string[];
}

export interface TaxonomyState {
  version: number;
  groups: SidebarGroup[];
  pinnedProjectIds: string[];
  hiddenProjectIds: string[];
  projectRenames: Record<string, string>;
  updatedAt?: string;
  updatedBy?: string;
}

export type ProjectSection =
  | 'overview'
  | 'tasks'
  | 'paper'
  | 'documentation'
  | 'architecture'
  | 'research'
  | 'demonstrations'
  | 'decisions'
  | 'development'
  | 'operations'
  | 'handoff'
  | 'changelog'
  | 'related';

export type TabGroupColor = 'blue' | 'purple' | 'green' | 'amber' | 'red' | 'gray';

export interface IdeTabGroup {
  id: string;
  label: string;
  color: TabGroupColor;
  collapsed: boolean;
}

export interface IdeConnector {
  id: string;
  name: string;
  kind: 'github-org' | 'github-repo' | 'docs-site' | 'oidc' | 'custom';
  url: string;
  status: 'connected' | 'read-only' | 'not-configured';
  description: string;
}

export type ResourceKind = 'skill' | 'repo' | 'spec' | 'paper' | 'design' | 'dataset' | 'demo' | 'link';

export interface ResourceCategory {
  id: string;
  name: string;
  description?: string;
  icon: GroupIconKey;
  color: TabGroupColor;
}

export interface ResourceGroup {
  id: string;
  name: string;
  categoryId: string;
  description?: string;
  icon: GroupIconKey;
  color: TabGroupColor;
}

export interface ResourceItem {
  id: string;
  title: string;
  url: string;
  kind: ResourceKind;
  categoryId: string;
  groupId: string;
  description: string;
  usageNote?: string;
  authors?: string;
  year?: string;
  venue?: string;
  tags: string[];
  linkedProjectIds: string[];
  linkedPageIds?: string[];
  relatedResourceIds?: string[];
  starred?: boolean;
  starsCount?: number;
  addedAt: string;
}

export interface ResourcesLibraryState {
  version: number;
  categories: ResourceCategory[];
  groups: ResourceGroup[];
  items: ResourceItem[];
  updatedAt?: string;
  updatedBy?: string;
}

export interface GitHubStarEntry {
  fullName: string;
  url: string;
  description: string;
  language: string;
  starsCount: number;
  topics: string[];
  suggestedKind: 'skill' | 'repo';
}

export type FeedEventKind =
  | 'pr_merged'
  | 'pr_opened'
  | 'pr_closed'
  | 'push'
  | 'issue_opened'
  | 'issue_closed'
  | 'issue_comment'
  | 'release'
  | 'create'
  | 'review';

export interface FeedEvent {
  id: string;
  kind: FeedEventKind;
  repo: string;
  projectId: string | null;
  projectName: string;
  category: string;
  visibility: 'public' | 'private';
  actor: string;
  title: string;
  detail: string;
  ref: string;
  url: string;
  timestamp: string;
  date: string;
  source: 'live-github' | 'repo-snapshot';
}

export interface FeedHeatmapCell {
  date: string;
  count: number;
  pushes: number;
  prs: number;
  issues: number;
  releases: number;
}

export interface FeedRepoVelocity {
  repo: string;
  projectId: string | null;
  projectName: string;
  category: string;
  count: number;
  pushes: number;
  prs: number;
  issues: number;
  releases: number;
  latestAt: string;
}

export type TrackerPrReviewState = 'unreviewed' | 'approved' | 'changes_requested' | 'commented';

export interface TrackerReviewerEntry {
  login: string;
  rbacId: string | null;
  state: string;
  submittedAt: string;
  isBot: boolean;
}

export interface TrackerPrItem {
  id: string;
  number: number;
  title: string;
  repo: string;
  projectId: string | null;
  projectName: string;
  category: string;
  visibility: 'public' | 'team' | 'private';
  author: string;
  authorRbacId: string | null;
  state: 'open' | 'merged' | 'closed';
  draft: boolean;
  createdAt: string;
  updatedAt: string;
  mergedAt: string;
  closedAt: string;
  ageDays: number;
  reviewState: TrackerPrReviewState;
  humanReviewers: TrackerReviewerEntry[];
  botReviewers: TrackerReviewerEntry[];
  requestedReviewers: string[];
  labels: string[];
  url: string;
}

export interface TrackerIssueItem {
  id: string;
  number: number;
  title: string;
  repo: string;
  projectId: string | null;
  projectName: string;
  category: string;
  visibility: 'public' | 'team' | 'private';
  author: string;
  authorRbacId: string | null;
  assignees: string[];
  assigneeRbacIds: string[];
  state: 'open' | 'closed';
  createdAt: string;
  updatedAt: string;
  closedAt: string;
  ageDays: number;
  labels: string[];
  url: string;
}

export interface TrackerProjectRollup {
  projectId: string | null;
  projectName: string;
  repo: string;
  category: string;
  visibility: 'public' | 'team' | 'private';
  prsTotal: number;
  prsOpen: number;
  prsDraft: number;
  prsUnreviewed: number;
  prsReviewed: number;
  prsApproved: number;
  prsChangesRequested: number;
  prsOpenUnmerged: number;
  prsMerged: number;
  prsClosedUnmerged: number;
  issuesTotal: number;
  issuesOpen: number;
  issuesClosed: number;
  stalePrs7d: number;
  prs: TrackerPrItem[];
  issues: TrackerIssueItem[];
}

export interface TrackerPersonRollup {
  key: string;
  rbacId: string | null;
  githubHandle: string;
  displayName: string;
  role: 'superadmin' | 'team' | 'external';
  isTeam: boolean;
  aliasOf?: string | null;
  prsOpened: number;
  prsOpen: number;
  prsOpenUnmerged: number;
  prsDraft: number;
  prsUnreviewed: number;
  prsReviewed: number;
  prsApproved: number;
  prsChangesRequested: number;
  prsMerged: number;
  prsClosedUnmerged: number;
  prsReviewedByThem: number;
  reviewRequestsPending: number;
  issuesOpened: number;
  issuesOpen: number;
  issuesClosed: number;
  issuesAssignedOpen: number;
  prsAuthored: TrackerPrItem[];
  prsToReview: TrackerPrItem[];
  issuesAuthored: TrackerIssueItem[];
  issuesAssigned: TrackerIssueItem[];
}

export interface FeedTrackerPayload {
  generatedAt: string;
  lastSyncedAt: string;
  source: string;
  viewerId: string | null;
  viewerRole: 'superadmin' | 'team' | 'guest';
  publicOnly: boolean;
  reposScanned: number;
  reposWithActivity: number;
  summary: {
    prsTotal: number;
    prsOpen: number;
    prsDraft: number;
    prsUnreviewed: number;
    prsReviewed: number;
    prsApproved: number;
    prsChangesRequested: number;
    prsOpenUnmerged: number;
    prsMerged: number;
    prsClosedUnmerged: number;
    issuesTotal: number;
    issuesOpen: number;
    issuesClosed: number;
    stalePrs7d: number;
  };
  byProject: TrackerProjectRollup[];
  byPerson: TrackerPersonRollup[];
  needsReviewQueue: TrackerPrItem[];
}

export interface FeedPayload {
  generatedAt: string;
  lastSyncedAt: string;
  liveCount: number;
  stats: {
    totalEvents: number;
    pushes: number;
    prsMerged: number;
    prsOpened: number;
    issues: number;
    releases: number;
    activeRepos7d: number;
    activeRepos30d: number;
    trackedRepos: number;
  };
  latestHighlight: FeedEvent | null;
  dailyHeatmap: FeedHeatmapCell[];
  repoVelocity: FeedRepoVelocity[];
  events: FeedEvent[];
  tracker?: FeedTrackerPayload;
}

export interface IdeResource {
  id: string;
  title: string;
  url: string;
  scope: string; // legacy compatibility
  kind: ResourceKind;
  note: string;
  addedAt: string;
}

export interface TaskList {
  id: string;
  name: string;
  color: TabGroupColor;
  visibility: 'team' | 'personal';
}

export interface TaskSubtask {
  id: string;
  title: string;
  completed: boolean;
}

export type TaskPriority = 'high' | 'medium' | 'low' | 'none';

export interface TaskItem {
  id: string;
  listId: string;
  title: string;
  notes: string;
  completed: boolean;
  completedAt: string;
  starred: boolean;
  dueDate: string; // YYYY-MM-DD or ''
  priority: TaskPriority;
  assignee: string;
  assignees?: string[];
  projectId: string;
  subtasks: TaskSubtask[];
  order: number;
  createdAt: string;
  updatedAt: string;
}

export interface TasksState {
  version: number;
  lists: TaskList[];
  items: TaskItem[];
  updatedAt?: string;
  updatedBy?: string;
}

export interface WikiPageMeta {
  id: string;
  title: string;
  icon: string;
  group: string;
  summary: string;
  projectId: string;
  linkedProjectIds: string[];
  topics: string[];
  tags: string[];
  linkedResourceIds: string[];
  linkedPageIds: string[];
  pinned: boolean;
  locked?: boolean;
  visibility: 'team' | 'public';
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
}

export interface WikiPageRecord extends WikiPageMeta {
  markdown: string;
}

export type IdeTabKind =
  | 'feed'
  | 'home'
  | 'tasks'
  | 'pages'
  | 'category'
  | 'project'
  | 'handoff-rollup'
  | 'graph'
  | 'research-report'
  | 'candidates'
  | 'connectors'
  | 'resources'
  | 'demos'
  | 'decisions'
  | 'operations'
  | 'conventions'
  | 'reference'
  | 'glossary'
  | 'about';

export interface IdeDocItem {
  path: string;
  size: number;
  source: string;
  truncatedLarge?: boolean;
  summary: string;
  headings: string[];
  content: string;
  url: string;
}

export interface IdeIntelNote {
  date: string;
  conversationId: string;
  text: string;
}

export interface IdeSessionSummary {
  id: string;
  source: string;
  title: string;
  date: string;
  earliestDate: string;
  hitUser: boolean;
  msgCount: number;
  userHits: number;
  assistantHits: number;
  topic: string;
  lastState: string;
  refs: string[];
}

export interface IdeArtifactSummary {
  conversationId: string;
  source: string;
  file: string;
  title: string;
  size: number;
  headings: string[];
  summary: string;
}

export interface IdeProject {
  id: string;
  name: string;
  category: ProjectCategory;
  categoryLabel: string;
  status: string;
  stage: string;
  health: string;
  completenessScore: number;
  scope: string;
  sourceOrg: string;
  repoFullName: string;
  repoUrl: string;
  owner: string;
  primaryLanguage: string;
  technologies: string[];
  discussedTechs: Array<{ name: string; count: number }>;
  topRefs: Array<{ ref: string; count: number }>;
  topics: string[];
  priority: string;
  visibility: 'public' | 'private' | 'team';
  defaultBranch: string;
  license: string;
  homepageUrl: string;
  pushedAt: string;
  pushedDate: string;
  pushedAgeDays: number;
  stale: boolean;
  lastVerified: string;
  confidence: string;
  summary: string;
  narrative: string;
  isEmpty: boolean;
  isScaffold: boolean;
  hasReadme: boolean;
  hasDocs: boolean;
  hasCI: boolean;
  hasTests: boolean;
  hasDocker: boolean;
  hasLicense: boolean;
  hasRelease: boolean;
  readmeLength: number;
  docCount: number;
  totalDocsDiscovered: number;
  docsSource: string;
  chatCount: number;
  userMentionCount: number;
  artifactCount: number;
  decisionCount: number;
  milestoneCount: number;
  bugCount: number;
  todoCount: number;
  rootCount: number;
  issueCount: number;
  prCount: number;
  lastCommitShort: string;
  lastCompletedWork: string;
  whereWorkStopped: string;
  recommendedNextStep: string;
  relatedIds: string[];
  hasDetailJson: boolean;
  // Populated lazily from /data/projects/<id>.json (absent on lightweight core index!)
  detailLoaded?: boolean;
  readmeHeadings?: Array<{ level: number; text: string }>;
  readmeContent?: string;
  mermaidDiagram?: string;
  rootBuckets?: {
    source: string[];
    config: string[];
    docs: string[];
    tests: string[];
    ci: string[];
    other: string[];
  };
  docs?: IdeDocItem[];
  allDocPaths?: Array<{ path: string; size: number; truncatedLarge?: boolean }>;
  workflows?: string[];
  releases?: Array<{ tag: string; name?: string; publishedAt: string }>;
  commits?: Array<{ sha: string; date: string; message: string }>;
  openIssues?: Array<{ number: number; title: string }>;
  openPRs?: Array<{ number: number; title: string }>;
  completed?: string[];
  whatsLeft?: string[];
  crossChecks?: Array<{ claim: string; label: string; evidence: string; citation: string }>;
  intel?: {
    conversationCount: number;
    directUserMentions: number;
    assistantMentions: number;
    artifactCount: number;
    earliestDate: string;
    latestDate: string;
    decisions: IdeIntelNote[];
    milestones: IdeIntelNote[];
    bugs: IdeIntelNote[];
    todos: IdeIntelNote[];
    sessions: IdeSessionSummary[];
    artifacts: IdeArtifactSummary[];
  };
  curated?: {
    sources: string[];
    overviewSummary?: string;
    highlights: string[];
    trainedModels?: Array<{ run: string; size: string; data: string; result: string; status: string }>;
    exactStoppingPoint?: string;
    modelRealism?: string;
  } | null;
  mergedSources?: string[];
  features?: string[];
}

export interface IdeProjectDetailPayload {
  id: string;
  readmeHeadings: Array<{ level: number; text: string }>;
  readmeContent: string;
  mermaidDiagram: string;
  rootBuckets: {
    source: string[];
    config: string[];
    docs: string[];
    tests: string[];
    ci: string[];
    other: string[];
  };
  docs: IdeDocItem[];
  allDocPaths: Array<{ path: string; size: number; truncatedLarge?: boolean }>;
  workflows: string[];
  releases: Array<{ tag: string; name?: string; publishedAt: string }>;
  commits: Array<{ sha: string; date: string; message: string }>;
  openIssues: Array<{ number: number; title: string }>;
  openPRs: Array<{ number: number; title: string }>;
  completed: string[];
  whatsLeft: string[];
  crossChecks: Array<{ claim: string; label: string; evidence: string; citation: string }>;
  intel: NonNullable<IdeProject['intel']>;
  curated: IdeProject['curated'];
}

export interface IdeRelationship {
  id: string;
  source: string;
  sourceType: string;
  relation: string;
  target: string;
  targetType: string;
  rationale: string;
  sourceCitation: string;
  confidence: string;
  lastVerified: string;
  visibility: string;
}

export interface IdeCandidate {
  name: string;
  aliases: string[];
  repo: string;
  likelyCategory: string;
  conversationCount: number;
  directUserMentions: number;
  earliestDate: string;
  latestDate: string;
  confidence: string;
  action: string;
  sample?: string;
}

export interface IdeDiscoveredRepo {
  repo: string;
  conversationCount: number;
  hits: number;
  earliestDate: string;
  latestDate: string;
}

export interface IdeExtrasEntry {
  name: string;
  location: string;
  classification: string;
  kind: string;
  hasGit: boolean;
  hasReadme: boolean;
  entryCount: number;
  stack: string;
  remote: string;
  summary: string;
}

export interface IdePrincipal {
  id: string;
  role: 'superadmin' | 'team';
  displayLabel: string;
  description: string;
  permissions: string[];
}

export interface IdeBundle {
  generatedAt: string;
  generatedDate: string;
  buildVisibility: string;
  totalMapped: number;
  totalDocsAnalyzed: number;
  totalDocsDiscovered: number;
  defaultTaxonomy?: TaxonomyState;
  defaultResources?: ResourcesLibraryState;
  defaultTasks?: TasksState;
  defaultPages?: WikiPageRecord[];
  conversationStats: {
    uniqueConversationIds?: number;
    summariesDbRows?: number;
    ftsDistinctConvs?: number;
    transcriptFullScanned?: number;
    transcriptCompactScanned?: number;
    ftsFallbackScanned?: number;
    noTextAccessible?: number;
    readErrors?: number;
    totalMBRead?: string;
    totalLinesParsed?: number;
    userMessagesParsed?: number;
    assistantMessagesParsed?: number;
    mdArtifactsScanned?: number;
    mdArtifactsMB?: string;
    recoveredMdScanned?: boolean;
    earliestDate?: string;
    latestDate?: string;
  };
  extrasSummary: {
    topLevelTotal: number;
    nestedTotal: number;
    unlistedTopLevel: number;
    unlistedNested: number;
    mappedLocal: number;
    excludedCollisions: number;
    unreadableCount: number;
    unreadablePaths: string[];
  };
  projects: IdeProject[];
  relationships: IdeRelationship[];
  candidates: IdeCandidate[];
  discoveredOrgRepos: IdeDiscoveredRepo[];
  extrasUnlisted: IdeExtrasEntry[];
  extrasNestedUnlisted: IdeExtrasEntry[];
  principals: IdePrincipal[];
  validProjectIds: string[];
}

export interface IdeUploadedPaper {
  id: string;
  projectId: string;
  kind: 'pdf' | 'markdown';
  originalFilename: string;
  storedFilename: string;
  mimeType: string;
  sizeBytes: number;
  pageCount: number;
  extractedFromPdf: boolean;
  title: string;
  authors: string;
  abstract: string;
  keywords: string[];
  formattedMarkdown: string;
  uploadedAt: string;
  uploadedBy: string;
  fileUrl: string;
  apiFileUrl: string;
}

export interface IdeProjectPapersState {
  activePaperId: string | null;
  papers: IdeUploadedPaper[];
}

export interface IdeTab {
  id: string;
  kind: IdeTabKind;
  title: string;
  pinned: boolean;
  groupId?: string;
  url: string;
  scopeLevel: 'Global' | 'Category' | 'Project';
  categoryId?: ProjectCategory;
  projectId?: string;
  projectSection?: ProjectSection;
  paperViewMode?: 'formatted' | 'pdf';
  selectedPaperId?: string; // '__auto__' or uploaded paper id
  selectedPageId?: string; // active Notion-style wiki page id
  scrollTop: number;
  filterText?: string;
  filterSelect?: string;
}

export interface IdePersistedState {
  version: number;
  theme: 'dark' | 'light';
  inspectorOpen: boolean;
  sidebarOpen: boolean;
  activeTabId: string;
  tabs: IdeTab[];
  groups: IdeTabGroup[];
  closedTabs: IdeTab[];
  taxonomy: TaxonomyState;
  resourcesLibrary: ResourcesLibraryState;
  tasksState: TasksState;
  connectors: IdeConnector[];
  resources: IdeResource[];
  localEdits: Record<string, Partial<Pick<IdeProject, 'summary' | 'owner' | 'priority' | 'status' | 'stage'>>>;
}

export const PROJECT_SECTIONS: Array<{ id: ProjectSection; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'tasks', label: 'Tasks' },
  { id: 'paper', label: 'Research Paper' },
  { id: 'documentation', label: 'Documentation' },
  { id: 'architecture', label: 'Architecture' },
  { id: 'research', label: 'Research & Chats' },
  { id: 'demonstrations', label: 'Demonstrations' },
  { id: 'decisions', label: 'Decisions & Milestones' },
  { id: 'development', label: 'Development' },
  { id: 'operations', label: 'Operations' },
  { id: 'handoff', label: 'Handoff / What\'s Left' },
  { id: 'changelog', label: 'Changelog' },
  { id: 'related', label: 'Related Projects' },
];

export const DEFAULT_CONNECTORS: IdeConnector[] = [
  {
    id: 'conn-zenoska',
    name: 'ZenOska Organization',
    kind: 'github-org',
    url: 'https://github.com/ZenOska',
    status: 'read-only',
    description: 'Primary OSKA org hosting Oska-Wiki, Nous-Oska, Karion-Oska, Monad-Oska, and sibling initiatives.',
  },
  {
    id: 'conn-eozkahq',
    name: 'eOzkahq Organization',
    kind: 'github-org',
    url: 'https://github.com/eOzkahq',
    status: 'read-only',
    description: 'Platform org hosting HomeLab-Skill, AutoDeploy, Lens, Decipher, Edge, Kelvin, and DevBuildz.',
  },
  {
    id: 'conn-inkesk',
    name: 'Inkesk-Dozing Account',
    kind: 'github-org',
    url: 'https://github.com/Inkesk-Dozing',
    status: 'read-only',
    description: 'Personal account hosting Vibhu-Oska, CodeAtlas (grouped under eOzkahq), DIKE, entab-D, DOSS, beam, Xyrun.',
  },
  {
    id: 'conn-wiki-repo',
    name: 'OSKA Wiki Repository',
    kind: 'github-repo',
    url: 'https://github.com/ZenOska/Oska-Wiki',
    status: 'connected',
    description: 'Source of truth for OSKA Wiki. Supports live browser Edit → Branch → PR commits when GitHub Auth is active.',
  },
  {
    id: 'conn-oidc',
    name: 'OIDC / SSO Provider',
    kind: 'oidc',
    url: 'https://auth.example.com',
    status: 'not-configured',
    description: 'Optional Authentik or Keycloak SSO for self-hosted team RBAC enforcement.',
  },
];

export const DEFAULT_RESOURCES: IdeResource[] = [
  {
    id: 'res-astro-docs',
    title: 'Astro Content Collections Reference',
    url: 'https://docs.astro.build/en/guides/content-collections/',
    scope: 'global',
    kind: 'spec',
    note: 'Primary technical reference for typed schemas and static build architecture.',
    addedAt: '2026-12-31',
  },
  {
    id: 'res-wcag',
    title: 'W3C WCAG 2.2 Overview',
    url: 'https://www.w3.org/WAI/standards-guidelines/wcag/',
    scope: 'global',
    kind: 'spec',
    note: 'Accessibility baseline for keyboard navigation, focus visibility, and contrast.',
    addedAt: '2026-12-31',
  },
  {
    id: 'res-agentscan',
    title: 'AgentScan Profile Check',
    url: 'https://agentscan.tools/user/inkesk-dozing',
    scope: 'global',
    kind: 'link',
    note: 'Public GitHub event window guardrail reference (check locally via @unveil/identity).',
    addedAt: '2026-12-31',
  },
];

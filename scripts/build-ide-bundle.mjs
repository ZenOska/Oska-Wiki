#!/usr/bin/env node
/**
 * OSKA Wiki Data Bundle Compiler (v6 — Unified 64 Projects + Companion Merges + Clean Syntheses)
 * Unifies:
 *   1. Original 27 GitHub-scanned repos (github-deep-scan.json + all-repos-docs-full.json)
 *   2. Merged companion folders (stubvi/.issues -> Vibhu-Oska, zenoska-browser-blueprint -> Nous-Oska,
 *      elysian-oska-plan -> Elysian-Oska, AutoDeploy-test-anveshna -> AutoDeploy)
 *   3. 37 newly promoted Extras/ projects (unified-extras-projects.json) -> 64 TOTAL projects!
 *   4. Curated executive syntheses (curated-syntheses.json) for 22 core & flagship projects
 *   5. Noise-filtered full-archive conversation intelligence (515/517 unique sessions)
 *   6. Remaining unpromoted leftovers/external references under /research/candidates/
 *
 * Privacy: wipes public/data/projects/ on every run; BUILD_VISIBILITY=public emits ONLY confirmed public GitHub repos!
 */
import fs from 'node:fs';
import path from 'node:path';
import { createFeedService } from '../server/feed.mjs';

const ROOT = process.cwd();
const readJson = (p, fb) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '')) : fb);

const scan = readJson(path.join(ROOT, 'src/data/generated/github-deep-scan.json'), []);
const fullDocsMap = readJson(path.join(ROOT, 'src/data/generated/all-repos-docs-full.json'), {});
const fallbackRemoteDocs = readJson(path.join(ROOT, 'src/data/generated/github-docs-scan.json'), []);
const unifiedPack = readJson(path.join(ROOT, 'src/data/generated/unified-extras-projects.json'), { companions: {}, newItems: [] });
const decidensoScan = readJson(path.join(ROOT, 'src/data/generated/decidenso-scan.json'), null);
const curatedMap = readJson(path.join(ROOT, 'src/data/generated/curated-syntheses.json'), {});
const archiveIntel = readJson(path.join(ROOT, 'src/data/generated/full-archive-intelligence.json'), {
  audit: {}, projects: {}, candidates: [], discoveredOrgRepos: [],
});
const extrasDeep = readJson(path.join(ROOT, 'src/data/generated/extras-deep-inventory.json'), {
  summary: { topLevelTotal: 0, nestedTotal: 0, unlistedTopLevel: 0, unlistedNested: 0, mappedLocal: 0, excludedCollisions: 0, unreadableCount: 0, unreadablePaths: [] },
  top: [], nested: [],
});
const relationships = readJson(path.join(ROOT, 'src/data/graph/relationships.json'), []);
const rbacPrincipals = readJson(path.join(ROOT, 'src/data/rbac/principals.json'), []);
const rawTaxonomy = readJson(path.join(ROOT, 'src/data/taxonomy.json'), {
  version: 1,
  groups: [],
  hiddenProjectIds: [],
  projectRenames: {},
});
const rawResources = readJson(path.join(ROOT, 'src/data/resources.json'), {
  version: 1,
  groups: [],
  items: [],
});
const rawTasks = readJson(path.join(ROOT, 'src/data/tasks.json'), {
  version: 1,
  lists: [{ id: 'my-tasks', name: 'My Tasks', color: 'blue', visibility: 'team' }],
  items: [],
});
const rawPagesIdx = readJson(path.join(ROOT, 'src/data/pages/index.json'), {
  version: 1,
  pages: [],
});
const PROJECTS_DIR = path.join(ROOT, 'src/data/projects');
const LAZY_OUT_DIR = path.join(ROOT, 'public/data/projects');

const CATEGORY_LABELS = {
  core: 'Core',
  anex: 'Anex',
  oska: 'Core',
  eozkahq: 'eOzkahq Projects',
  'omu-sora': 'Omu-Sora',
  independent: 'Independent',
};

const TAXONOMY_GROUP_BY_PROJECT = new Map();
for (const g of rawTaxonomy.groups || []) {
  CATEGORY_LABELS[g.id] = g.label;
  for (const pid of g.projectIds || []) {
    if (!TAXONOMY_GROUP_BY_PROJECT.has(pid)) TAXONOMY_GROUP_BY_PROJECT.set(pid, g);
  }
}

function resolveGroupFor(projectId, fallbackCat) {
  const g = TAXONOMY_GROUP_BY_PROJECT.get(projectId);
  if (g) return { category: g.id, categoryLabel: g.label };
  const mapped = fallbackCat === 'oska' ? 'core' : fallbackCat;
  return { category: mapped, categoryLabel: CATEGORY_LABELS[mapped] || mapped };
}

// Projects already promoted into the 64-project catalog (keep candidates page clean!)
const PROMOTED_CANDIDATE_KEYS = new Set([
  'mindspace', 'awaaz', 'amicare', 'resume-and-thread', 'vinculo', 'eos', 'paradigm_shift',
  'krmu-works', 'flashcard_quiz_app', 'eventsphere', 'tbrls', 'origin_ai', 'imposter-game',
  'gitwatcher', 'leetlogger / gfglogger / cflogger', 'devtrackr', 'ibyuo', 'avenzaaesthetics',
  'socialtrace', 'saferoute', 'pseudo-os', 'voi-oska', 'letheos', 'zenoska-web-blueprint',
  'zenoska-browser-blueprint', 'omu-sora', 'phonix (eozka-phonix)', 'devdigest',
  'vaastuinfrabuild', 'automation-description', 'echomind', 'n.a.v.r.a.a.h', 'stubvi',
  'eozka-essentials / hub', 'eozka-documentations',
]);

function redact(s) {
  return String(s || '')
    .replace(/\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{12,}\b/g, '[REDACTED]')
    .replace(/\bgithub_pat_[A-Za-z0-9_]{12,}\b/g, '[REDACTED]')
    .replace(/\btskey-[A-Za-z0-9_-]{12,}\b/g, '[REDACTED]')
    .replace(/\bsk-[A-Za-z0-9_-]{16,}\b/g, '[REDACTED]')
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._-]{16,}/gi, 'Bearer [REDACTED]')
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]')
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY_HEADER]')
    .replace(/(password|passwd|secret|token|apikey|api_key|eoi_api_token)\s*[:=]\s*["']?[^\s"'`,;]{6,}/gi, '$1=[REDACTED]');
}

function truncateClean(s, max = 320) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const slice = t.slice(0, max);
  const sent = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '));
  if (sent >= Math.floor(max * 0.45)) return slice.slice(0, sent + 1).trim();
  const sp = slice.lastIndexOf(' ');
  const trimmed = (sp > 20 ? slice.slice(0, sp) : slice)
    .replace(/(?:\s+(?:and|or|an|a|the|of|with|to|for|in|on|by|at|as|from))+$/i, '')
    .replace(/[,;:\-–—]+$/, '')
    .trim();
  return trimmed + '…';
}

function cleanProse(s) {
  return redact(String(s || ''))
    .replace(/\r\n/g, '\n')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*\*+/g, '')
    .replace(/\[([^\]]+)\]\(file:\/\/\/[^)]+\)/g, '$1')
    .replace(/^\s*[:\-–—|#>]+\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isNoisyNote(text) {
  const t = String(text || '').trim();
  if (t.length < 28) return true;
  if (/(-->|==>|\|\s*C\s*>=|Next Step \(Required|If reporting what model you are|Say the word if you want me to|Should I mirror this|Before Submitting|OSS Issue, PR & Review Automation|AgentScan|coordinated star rings|idx=\d+:|\[\]\()/i.test(t)) return true;
  if (/^\|.*\|/.test(t)) return true;
  return false;
}

function cleanNotes(arr, max = 18) {
  const seen = new Set();
  const out = [];
  for (const item of arr || []) {
    const text = cleanProse(item.text || '');
    if (isNoisyNote(text)) continue;
    const sig = text.toLowerCase().slice(0, 64);
    if (seen.has(sig)) continue;
    seen.add(sig);
    out.push({ date: item.date || '', conversationId: item.conversationId || '', text: text.slice(0, 260) });
    if (out.length >= max) break;
  }
  return out;
}

function cleanSessions(sessions) {
  // Put real project sessions ahead of meta chat c88b023f ("Random All Chat")
  return (sessions || [])
    .filter((s) => s.id !== 'c88b023f')
    .map((s) => ({
      ...s,
      topic: cleanProse(s.topic || '').slice(0, 180),
      lastState: cleanProse(s.lastState || '').slice(0, 220),
    }));
}

function safeUrl(raw) {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '';
  } catch {
    return '';
  }
}

function extractSummary(md, fallback) {
  if (!md) return fallback;
  const cleaned = String(md)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
    .replace(/\[\]\([^)]+\)/g, '')
    .replace(/<[^>]+>/g, ' ');
  for (const block of cleaned.split(/\r?\n\s*\r?\n/)) {
    const t = block
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/^[#>*\-\s|]+/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (t.length >= 45 && !t.startsWith('http') && !/^(table of contents|badges?|license)/i.test(t)) {
      return cleanProse(t.slice(0, 420) + (t.length > 420 ? '…' : ''));
    }
  }
  return fallback;
}

function extractHeadings(md, max = 16) {
  if (!md) return [];
  const out = [];
  let inFence = false;
  for (const line of String(md).split(/\r?\n/)) {
    if (line.trim().startsWith('```') || line.trim().startsWith('~~~')) { inFence = !inFence; continue; }
    if (inFence) continue;
    const m = /^(#{1,3})\s+(.+?)\s*$/.exec(line);
    if (m) {
      const text = cleanProse(m[2].replace(/<[^>]+>/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1'));
      if (text && out.length < max) out.push({ level: m[1].length, text });
    }
  }
  return out;
}

function classifyRoot(entries) {
  const b = { source: [], config: [], docs: [], tests: [], ci: [], other: [] };
  for (const e of entries || []) {
    const l = e.toLowerCase();
    if (l === '.github/' || l === '.github' || l.includes('workflow') || l.includes('dockerfile') || l.includes('compose') || l === 'caddyfile' || l === 'makefile') b.ci.push(e);
    else if (l === 'docs/' || l === 'docs' || l.endsWith('.md') || l.startsWith('license') || l.startsWith('licence')) b.docs.push(e);
    else if (l.includes('test') || l.includes('spec') || l === '__tests__/' || l === 'pytest.ini' || l.includes('vitest') || l.includes('jest')) b.tests.push(e);
    else if (['package.json', 'pnpm-lock.yaml', 'package-lock.json', 'bun.lock', 'tsconfig.json', 'pyproject.toml', 'requirements.txt', 'go.mod', 'go.sum', 'cargo.toml', 'cargo.lock', '.env.example', '.gitignore', 'vite.config.ts', 'vite.config.js', 'next.config.mjs', 'next.config.ts', 'next.config.js', 'electron.vite.config.ts'].some((k) => l === k || l.startsWith(k))) b.config.push(e);
    else if (['src/', 'src', 'app/', 'app', 'lib/', 'pkg/', 'cmd/', 'internal/', 'packages/', 'server/', 'server', 'client/', 'client', 'frontend/', 'frontend', 'backend/', 'backend', 'extension/', 'extension', 'scripts/', 'core/', 'modules/', 'agents/', 'api/', 'api', 'web/', 'desktop/', 'mobile/', 'blender', 'hardware', 'src-tauri', 'prisma'].includes(l)) b.source.push(e);
    else b.other.push(e);
  }
  return b;
}

function buildMermaidDiagram(id, name, primaryLanguage, buckets, hasTests, hasCI, hasDocker, isEmpty) {
  const custom = {
    'vibhu-oska': `flowchart TB
    UI["frontend/next_app (Next.js 16 + React 19)<br/>/admin · /atlas · /beam"] --> GW["Backend/Gateway (FastAPI + JWT/RBAC)<br/>owner > admin > operator > user"]
    GW --> VAULT["PrivateVault (SQLite encrypted)<br/>owner-only /v1/vault/*"]
    GW --> ORCH["MainCore.OrchestratorCore (ZeroMQ Bus)"]
    ORCH --> HUB["Backend/Plugins (McpHub · WebScraper · Connectors)"]
    ORCH --> SPEC["SpecializedCore (Pilot · Beam · DataCore · Spatial · Voice)"]
    ORCH --> MODELS["Trained Model Wave<br/>run_004 (17.1M) → 006a → 006b/c/d"]
    SPEC --> STUB["Merged Companion: stubvi + .issues"]`,
    'nous-oska': `flowchart LR
    UI["Desktop Shell (Electron / Rust IPC)"] --> IPC["oska-ipcgen Typed Schemas"]
    IPC --> POLICY["policy.toml Capability Gate"]
    POLICY --> CORE["Browser Engine & Blueprint Specs"]
    CORE --> BP["Merged: zenoska-browser-blueprint (01..08)"]`,
    'elysian-oska': `flowchart LR
    CRAWL["Crawler Pipeline Spec (06)"] --> INDEX["Index / Query / Ranking Spec (07)"]
    INDEX --> ARCH["System Architecture (04) + PDD (03)"]
    ARCH --> LEGAL["Privacy, Legal & Security Model (08)"]`,
    codeatlas: `flowchart LR
    GH["Git / Repo Source"] --> PARSE["AST / Graph Parser"]
    PARSE --> STORE["Index & Knowledge Graph"]
    STORE --> UI["Web UI / Visual Map (React)"]
    UI --> REL["v0.1.0 Release · M1 Closed"]`,
    autodeploy: `flowchart LR
    PUSH["Git Push / Trigger"] --> ENG["Go Monolith Engine (ADR-0001)"]
    ENG --> DB["SQLite / PostgreSQL (ADR-0003)"]
    ENG --> WEB["React + Vite Dashboard (ADR-0002)"]
    WEB --> DEPLOY["Docker / Cloudflare / Vercel"]`,
    edge: `flowchart LR
    INFRA["OpenTofu + Ansible IaC"] --> CTRL["Go Control Plane (Edge)"]
    CTRL --> MESH["Tailscale Mesh & Homelab Nodes"]
    MESH --> OBS["Prometheus + Grafana (Kaggle Scrape)"]`,
    dike: `flowchart LR
    REQ["API Requests"] --> IDEM["Idempotency Key Engine (DIKE)"]
    IDEM --> STORE["Consistent Backend Store"]
    STORE --> TEST["Concurrency Integration Tests"]`,
    doss: `flowchart LR
    DATA["GitHub / Repo Activity"] --> API["Express Scorer API"]
    API --> DB["MongoDB Store"]
    DB --> UI["React + Vite Dashboard (CI + Vercel)"]`,
    'homelab-skill': `flowchart LR
    OP["Operator / Agent Skill"] --> SH["Shell Provisioning Scripts"]
    SH --> NAS["NAS ACL Isolation & Restic Backup"]
    NAS --> MESH["Tailscale / Colab / Kaggle"]`,
    decipher: `flowchart LR
    IN["Target Repo / Code"] --> CLI["Decipher CLI Engine"]
    CLI --> NORM["Normalized Terminal Formatter"]`,
    lens: `flowchart LR
    EVT["Public GitHub Events"] --> SIG["packages/engine/signals.ts<br/>(22 Detectors)"]
    SIG --> REP["Detection Replay Runner (#13)"]`,
    beam: `flowchart LR
    PA["Client A"] <-->|WebRTC / Relay| R["oska-beam-v1 Engine"]
    R <-->|Encrypted Stream| PB["Client B"]`,
    xyrun: `flowchart LR
    DISK["Source Disk / Image"] --> CARVE["Forensic Carver (C >= 70%)"]
    CARVE --> STAGE["Staged Evidence"]
    CARVE --> WIPE["Verified Drive Wipe"]`,
    phonix: `flowchart LR
    BLENDER["Blender 5.3 Models"] --> THREE["Three.js Inspector (phone.html)"]
    THREE --> CMP["Compare View (compare.html) + GSAP/Lenis"]`,
    'eozka-web': `flowchart LR
    NEXT["Next.js App"] --> MOTION["Three.js + GSAP + Framer Motion + Lenis"]
    MOTION --> HUB["Catalog · eOzka Connect · Help Center"]`,
    awaaz: `flowchart LR
    MIC["Audio Input"] --> DSP["Tone.js + SoundTouchJS DSP"]
    DSP --> P2P["PeerJS WebRTC Stream"]
    P2P --> STATE["React + Zustand UI"]`,
    amicare: `flowchart LR
    CAM["Camera / Input"] --> HUD["60fps Live Canvas HUD"]
    HUD --> API["Python Assessment Backend"]
    API --> REF["Support Referral Workflow"]`,
    tbrls: `flowchart LR
    REQ["Client Requests"] --> RL["Fastify Rate Limiter<br/>(Token Bucket & Sliding Window)"]
    RL --> PG["PostgreSQL State"]
    RL --> LT["Load Tests + Docker"]`,
    'cp-loggers': `flowchart LR
    EXT["Chrome Extension<br/>(Leet · GFG · Codeforces)"] --> PARSE["Submission Extractor"]
    PARSE --> GH["GitHub Sync + Jest Tests"]`,
    omu: `flowchart TB
    OMU["omu (Stage 4 · Unified Shell)<br/>CRDT Sync + Parser Marketplace"] --> ANIA["Ania (Stage 1 · Anime)"]
    OMU --> YOMIK["Yomik (Stage 2 · Manga)"]
    OMU --> MOVE["Move-watt (Stage 3 · Cinema)"]
    YOMIK --> YP["yomik-parser (Kotlin/JVM .jar)"]`,
    ania: `flowchart LR
    MIR["Public Mirrors"] --> INT["Active .m3u8 Interceptor"]
    INT --> EXO["Media3 ExoPlayer (120Hz)"]
    EXO --> WAL["SQLite WAL Bookmarks"]`,
    yomik: `flowchart LR
    ANILIST["AniList GraphQL"] --> UI["Jetpack Compose LazyColumn"]
    YP["yomik-parser (.jar)"] --> UI
    UI --> COIL["Coil Bitmap Recycler (max 3 sheets)"]`,
    'yomik-parser': `flowchart LR
    SRC["Manga Sources"] --> JSOUP["Jsoup + OkHttp Scrapers"]
    JSOUP --> CONTRACT["OmuMangaParser Contract (.jar)"]`,
    'move-watt': `flowchart LR
    MAG["Magnet / Cyberlocker"] --> TOR["libtorrent / WebTorrent (Sequential)"]
    TOR --> PROXY["Localhost Loopback HTTP Proxy"]
    EXT["QuickJS JNI Extensions"] --> PROXY
    PROXY --> PLAYER["Native / Tauri Media Player"]`,
    decidenso: `flowchart LR
    ORG["Decidenso Org<br/>The Weight Of Choosing"] --> CORE["Decidenso/Deciden<br/>(Private Core Scaffold)"]
    ORG --> WIKI["Decidenso/wiki<br/>(Public Docs Repo)"]
    ORG --> GH["Decidenso/.github<br/>(Org Profile)"]`,
  };
  if (custom[id]) return custom[id];
  if (isEmpty) return `flowchart LR\n  EMPTY["${name} (Empty Repo)"] --> PLAN["Pending Scope & Architecture"]`;
  const src = buckets.source.slice(0, 3).join(', ') || 'Core Modules';
  const cfg = buckets.config.slice(0, 3).join(', ') || 'Manifests';
  const lines = ['flowchart LR'];
  lines.push(`  REPO["${name}<br/>(${primaryLanguage || 'Mixed'})"] --> SRC["${src}"]`);
  lines.push(`  REPO --> CFG["${cfg}"]`);
  if (buckets.docs.length > 0) lines.push(`  REPO --> DOCS["Docs (${buckets.docs.slice(0, 2).join(', ')})"]`);
  if (hasTests) lines.push(`  SRC --> TEST["Tests"]`);
  if (hasCI) lines.push(`  CFG --> CI["CI / Workflows"]`);
  if (hasDocker) lines.push(`  CI --> CTR["Container / Self-Host"]`);
  return lines.join('\n');
}

const fallbackDocsMap = new Map(fallbackRemoteDocs.map((d) => [d.id, d.docs || []]));
const today = new Date().toISOString().slice(0, 10);

// Collect valid project IDs across original 27 + unified Extras + Decidenso org!
const allIds = new Set([...scan.map((s) => s.id), ...(unifiedPack.newItems || []).map((n) => n.id), ...(decidensoScan ? [decidensoScan.id] : [])]);
const relatedMap = new Map();
for (const r of relationships) {
  if (allIds.has(r.source) && allIds.has(r.target) && r.source !== r.target) {
    if (!relatedMap.has(r.source)) relatedMap.set(r.source, new Set());
    if (!relatedMap.has(r.target)) relatedMap.set(r.target, new Set());
    relatedMap.get(r.source).add(r.target);
    relatedMap.get(r.target).add(r.source);
  }
}

// Lookup helper for candidate-matched chats (for newly added local projects!)
const candByName = new Map((archiveIntel.candidates || []).map((c) => [c.name, c]));

// Clean lazy JSON output directory so private files NEVER linger across public builds!
fs.rmSync(LAZY_OUT_DIR, { recursive: true, force: true });
fs.mkdirSync(LAZY_OUT_DIR, { recursive: true });

const buildVisibility = (process.env.BUILD_VISIBILITY || 'team').toLowerCase();
const coreProjects = [];
let totalDocsAnalyzed = 0;
let totalDocsDiscovered = 0;

function emitProject(pCore, pDetail, isPublic) {
  if (buildVisibility === 'public' && !isPublic) return;
  fs.writeFileSync(path.join(LAZY_OUT_DIR, `${pCore.id}.json`), JSON.stringify(pDetail), 'utf8');
  coreProjects.push(pCore);
  totalDocsAnalyzed += pDetail.docs.length;
  totalDocsDiscovered += pCore.totalDocsDiscovered;
}

// 1. Original 27 GitHub-scanned projects (now enriched with merged companion folders & clean curated syntheses!)
for (const item of scan) {
  const existingPath = path.join(PROJECTS_DIR, `${item.id}.json`);
  const existing = fs.existsSync(existingPath) ? JSON.parse(fs.readFileSync(existingPath, 'utf8')) : {};
  const curated = curatedMap[item.id] || null;
  const companion = unifiedPack.companions?.[item.id] || null;

  const fullPack = fullDocsMap[item.id];
  const baseDocs = fullPack?.files || (fallbackDocsMap.get(item.id) || []).map((d) => ({
    path: d.path, size: d.size || 0, truncatedLarge: false,
    headings: extractHeadings(d.excerpt, 8).map((h) => h.text),
    content: redact(String(d.excerpt || '')),
  }));
  const compDocs = (companion?.files || []).map((f) => ({ ...f, isCompanion: true }));
  const combinedRaw = [...baseDocs, ...compDocs];
  const docsSource = fullPack?.source || 'github-scan';
  const discoveredCount = (fullPack?.totalDiscovered ?? baseDocs.length) + (companion?.totalDiscovered || 0);

  const allDocPaths = combinedRaw.map((d) => ({ path: d.path, size: d.size || 0, truncatedLarge: !!d.truncatedLarge }));
  const docs = combinedRaw.slice(0, 50).map((d) => ({
    path: d.path,
    size: d.size || 0,
    source: d.isCompanion ? 'Merged Companion' : docsSource.startsWith('local:') ? 'Local Clone' : 'GitHub API',
    truncatedLarge: !!d.truncatedLarge,
    summary: extractSummary(d.content, 'Repository documentation file.').slice(0, 160),
    headings: d.headings || [],
    content: redact(String(d.content || '')).slice(0, 18_000),
    url: safeUrl(`https://github.com/${item.repoFullName}/blob/${item.defaultBranch}/${d.path}`),
  }));

  const rawIntel = archiveIntel.projects?.[item.id] || {};
  const cleanSess = cleanSessions(rawIntel.sessions);
  const decisions = cleanNotes(rawIntel.decisions, 18);
  const milestones = cleanNotes(rawIntel.milestones, 18);
  const bugs = cleanNotes(rawIntel.bugs, 14);
  const todos = cleanNotes(rawIntel.todos, 16);

  const rawTopics = Array.isArray(item.topics) ? item.topics : item.topics?.value || [];
  const topics = Array.from(new Set(rawTopics.filter((t) => typeof t === 'string').map((t) => t.trim().toLowerCase()).filter(Boolean)));
  const entries = item.rootEntries || [];
  const lower = entries.map((e) => e.toLowerCase());
  const hasReadme = (item.readmeLength || 0) > 0;
  const hasDocs = discoveredCount > 0 || lower.includes('docs/');
  const hasTests = lower.some((l) => l.includes('test') || l.includes('spec') || l.includes('vitest') || l.includes('jest') || l === 'pytest.ini');
  const hasCI = (item.workflows && item.workflows.length > 0) || lower.includes('.github/');
  const hasDocker = lower.some((l) => l.includes('dockerfile') || l.includes('compose'));
  const hasLicense = item.license && item.license !== 'Not specified' && item.license !== 'Unknown';
  const hasRelease = item.releases && item.releases.length > 0;
  const isEmpty = entries.length === 0 && (item.commits || []).length === 0;
  const isScaffold = !isEmpty && ((item.commits || []).length <= 1 || ((item.readmeLength || 0) < 1800 && lower.every((l) => !['src/', 'app/', 'cmd/', 'pkg/', 'lib/', 'frontend/', 'backend/', 'server/'].includes(l))));
  const pushedAgeDays = item.pushedAt ? Math.max(0, Math.floor((Date.now() - Date.parse(item.pushedAt)) / 86400000)) : 9999;
  const stale = pushedAgeDays > 60;

  let stage = 'Active Prototype', status = 'active', health = 'unknown';
  if (isEmpty) { stage = 'Empty Repository'; status = 'planned'; health = 'unknown'; }
  else if (isScaffold) { stage = 'Early Concept / Scaffold'; status = 'research'; health = stale ? 'at-risk' : 'unknown'; }
  else if (hasCI && (hasTests || hasRelease || discoveredCount >= 5)) { stage = hasRelease ? 'Released / Active' : 'CI-Backed Active Build'; status = 'active'; health = stale ? 'at-risk' : 'healthy'; }
  else { stage = 'Active Prototype'; status = 'active'; health = stale ? 'at-risk' : 'healthy'; }

  const completenessScore = Math.round(
    (hasReadme ? 20 : 0) + (hasDocs ? 25 : 0) + (hasCI ? 15 : 0) + (hasTests ? 15 : 0) + (hasDocker ? 10 : 0) + (hasLicense ? 5 : 0) + (hasRelease ? 10 : 0)
  );
  const buckets = classifyRoot(entries);
  const fullReadme = docs.find((d) => /^readme\.md$/i.test(d.path))?.content || item.readmeExcerpt || '';
  const narrative = curated?.overviewSummary || extractSummary(fullReadme, item.description && item.description !== 'Not yet documented' ? item.description : 'No README or description published yet.');
  const summary = curated?.overviewSummary
    ? truncateClean(curated.overviewSummary, 420)
    : item.description && item.description !== 'Not yet documented' ? cleanProse(item.description) : truncateClean(narrative, 340);
  const lastCommit = item.commits?.[0] || null;
  const mergedSources = companion ? companion.sources : [];

  const crossChecks = [];
  if (isEmpty) {
    crossChecks.push({ claim: 'Repository exists on GitHub', label: cleanSess.length > 0 ? 'Conflicting' : 'Needs verification', evidence: '0 files, 0 commits on default branch.', citation: item.repoFullName });
  } else {
    crossChecks.push({ claim: 'Repository anatomy & documentation', label: 'Verified', evidence: `${entries.length} root entries, ${discoveredCount} *.md docs (${docs.length} loaded)${mergedSources.length ? ` incl. ${mergedSources.join(', ')}` : ''}.`, citation: docsSource });
  }
  crossChecks.push({
    claim: 'Maintenance freshness',
    label: stale ? 'Stale' : 'Verified',
    evidence: stale ? `Last push ${pushedAgeDays}d ago (${item.pushedAt?.slice(0, 10) || '—'}).` : `Active push ${pushedAgeDays}d ago (${item.pushedAt?.slice(0, 10) || '—'}).`,
    citation: 'GitHub commits',
  });
  if (cleanSess.length > 0) {
    crossChecks.push({ claim: `Focused sessions linked (${cleanSess.length})`, label: 'Conversation-derived', evidence: `Meta-chat noise filtered out; span ${rawIntel.earliestDate || '—'}–${rawIntel.latestDate || '—'}.`, citation: cleanSess.slice(0, 2).map((s) => `#${s.id}`).join(', ') });
  }
  if (item.id === 'monad-oska') {
    crossChecks.push({ claim: 'Single canonical repo', label: 'Conflicting', evidence: 'Both ZenOska/Monad-Oska and Inkesk-Dozing/Monad-Oska exist (flagged, not merged).', citation: 'GitHub discovery' });
  }

  const completed = [], whatsLeft = [];
  if (isEmpty) {
    whatsLeft.push('Initialize repository structure, README, license, and initial architecture.');
  } else {
    if (hasReadme) completed.push(`README specification present (${(item.readmeLength || 0).toLocaleString()} B)`);
    else whatsLeft.push('Add comprehensive README.');
    if (discoveredCount > 0) completed.push(`${discoveredCount} *.md documentation file(s) unified${mergedSources.length ? ` (merged ${mergedSources.length} companion folder(s))` : ''}`);
    if (cleanSess.length > 0) completed.push(`${cleanSess.length} focused conversation(s) & ${rawIntel.artifactCount || 0} artifact(s) linked`);
    if (hasCI) completed.push(`CI workflows active (${item.workflows?.length ? item.workflows.join(', ') : '.github/'})`);
    else whatsLeft.push('Add CI workflow under .github/workflows/.');
    if (hasTests) completed.push('Test suite configuration detected');
    else whatsLeft.push('Add automated tests and document test commands.');
    if (hasDocker) completed.push('Container / self-hosting files present');
    if (hasLicense) completed.push(`License declared (${item.license})`);
    if (hasRelease) completed.push(`Latest release: ${item.releases[0].tag} (${item.releases[0].publishedAt})`);
    if ((item.openIssues || []).length > 0) whatsLeft.push(`Triage ${item.openIssues.length} open GitHub issue(s).`);
    if ((item.openPRs || []).length > 0) whatsLeft.push(`Review ${item.openPRs.length} open pull request(s).`);
    if (stale) whatsLeft.push(`Confirm resume / maintain / archive (${pushedAgeDays}d since push).`);
    whatsLeft.push('Verify human owner role and live demo endpoint.');
  }

  const whereWorkStopped = curated?.exactStoppingPoint || (lastCommit
    ? `Last commit on ${item.defaultBranch} was ${lastCommit.sha} (${lastCommit.date}): "${cleanProse(lastCommit.message)}". Open issues: ${(item.openIssues || []).length}, Open PRs: ${(item.openPRs || []).length}.`
    : 'Empty repository.');
  const recommendedNextStep = item.id === 'vibhu-oska'
    ? 'Disconnect idle Colab L4 if open; upload the 5 staged scripts to train Workers B/C/D + run eval_and_merge_specialists.py; rotate Tailscale key & EOI_API_TOKEN.'
    : (curated?.exactStoppingPoint || todos[0]?.text || whatsLeft[0] || 'Keep handoff notes updated.');

  const grp = resolveGroupFor(item.id, item.category);
  const core = {
    id: item.id, name: (rawTaxonomy.projectRenames && rawTaxonomy.projectRenames[item.id]) || item.name, category: grp.category, categoryLabel: grp.categoryLabel,
    status: existing.manualOverrides?.includes('status') ? existing.status : status,
    stage: existing.manualOverrides?.includes('stage') ? existing.stage : stage,
    health: existing.manualOverrides?.includes('health') ? existing.health : health,
    completenessScore, scope: `Project · ${item.repoFullName}`, sourceOrg: item.repoFullName.split('/')[0],
    repoFullName: item.repoFullName, repoUrl: safeUrl(`https://github.com/${item.repoFullName}`),
    owner: existing.ownerRole && existing.ownerRole !== 'Project maintainer (unassigned)' ? existing.ownerRole : 'Unassigned (needs verification)',
    primaryLanguage: item.primaryLanguage || 'Unknown',
    technologies: item.primaryLanguage && item.primaryLanguage !== 'Unknown' ? [item.primaryLanguage] : [],
    discussedTechs: (rawIntel.topTechs || []).slice(0, 10),
    topRefs: (rawIntel.topRefs || []).slice(0, 12),
    topics,
    priority: existing.priority || ((grp.category === 'core' || grp.category === 'anex' || item.category === 'oska') && !stale && !isEmpty && !isScaffold ? 'High' : !stale && !isScaffold && !isEmpty ? 'Standard' : 'Low — Triage'),
    visibility: item.visibility === 'public' ? 'public' : 'private',
    defaultBranch: item.defaultBranch || 'main',
    license: item.license || 'Not specified',
    homepageUrl: safeUrl(item.homepageUrl || ''),
    pushedAt: item.pushedAt || '', pushedDate: item.pushedAt ? item.pushedAt.slice(0, 10) : '—',
    pushedAgeDays, stale, lastVerified: today, confidence: isEmpty ? 'unknown' : 'verified',
    summary, narrative, isEmpty, isScaffold, hasReadme, hasDocs, hasCI, hasTests, hasDocker, hasLicense, hasRelease,
    readmeLength: item.readmeLength || 0,
    docCount: docs.length, totalDocsDiscovered: discoveredCount, docsSource,
    chatCount: cleanSess.length, userMentionCount: rawIntel.directUserMentions || 0,
    artifactCount: rawIntel.artifactCount || 0,
    decisionCount: decisions.length, milestoneCount: milestones.length, bugCount: bugs.length, todoCount: todos.length,
    rootCount: entries.length, issueCount: (item.openIssues || []).length, prCount: (item.openPRs || []).length,
    lastCommitShort: lastCommit ? `${lastCommit.date} ${cleanProse(lastCommit.message).slice(0, 44)}` : 'None',
    lastCompletedWork: lastCommit ? `${lastCommit.date} (${lastCommit.sha}): ${cleanProse(lastCommit.message)}` : 'No commits yet.',
    whereWorkStopped, recommendedNextStep, relatedIds: Array.from(relatedMap.get(item.id) || []),
    mergedSources, hasDetailJson: true,
  };

  const detail = {
    id: item.id,
    readmeHeadings: extractHeadings(fullReadme, 16),
    readmeContent: redact(String(fullReadme || '')).slice(0, 20_000),
    mermaidDiagram: buildMermaidDiagram(item.id, item.name, item.primaryLanguage, buckets, hasTests, hasCI, hasDocker, isEmpty),
    rootBuckets: buckets, docs, allDocPaths,
    workflows: item.workflows || [], releases: item.releases || [],
    commits: (item.commits || []).map((c) => ({ sha: c.sha, date: c.date, message: cleanProse(c.message) })),
    openIssues: (item.openIssues || []).map((i) => ({ number: i.number, title: cleanProse(i.title) })),
    openPRs: (item.openPRs || []).map((p) => ({ number: p.number, title: cleanProse(p.title) })),
    completed, whatsLeft, crossChecks,
    intel: {
      conversationCount: cleanSess.length,
      directUserMentions: rawIntel.directUserMentions || 0,
      assistantMentions: rawIntel.assistantMentions || 0,
      artifactCount: rawIntel.artifactCount || 0,
      earliestDate: rawIntel.earliestDate || '',
      latestDate: rawIntel.latestDate || '',
      decisions, milestones, bugs, todos, sessions: cleanSess, artifacts: rawIntel.artifacts || [],
    },
    curated, mergedSources,
  };

  emitProject(core, detail, item.visibility === 'public');
}

// 2. Newly promoted 37 unified Extras/ projects (strictly private until visibility verified on GitHub!)
for (const n of unifiedPack.newItems || []) {
  const curated = curatedMap[n.id] || null;
  const cand = n.chatKey ? candByName.get(n.chatKey) : null;
  const buckets = classifyRoot(n.rootEntries || []);
  const lastCommit = n.commits?.[0] || null;
  const pushedDate = lastCommit?.date || '—';
  const pushedAgeDays = lastCommit?.date ? Math.max(0, Math.floor((Date.now() - Date.parse(lastCommit.date)) / 86400000)) : 9999;
  const stale = pushedAgeDays > 60 && lastCommit !== null;
  const isScaffold = (n.rootEntries?.length || 0) <= 3 && (n.totalDiscovered || 0) <= 2;

  const docs = (n.files || []).slice(0, 45).map((f) => ({
    path: f.path, size: f.size || 0, source: 'Local Clone', truncatedLarge: !!f.truncatedLarge,
    summary: extractSummary(f.content, 'Local repository documentation file.').slice(0, 160),
    headings: f.headings || [], content: redact(String(f.content || '')).slice(0, 18_000),
    url: safeUrl(n.remoteUrl?.startsWith('http') ? n.remoteUrl : `https://github.com/${n.repo}`),
  }));

  const completenessScore = Math.round(
    (n.hasReadme ? 20 : 0) + (n.hasDocs ? 25 : 0) + (n.hasCI ? 15 : 0) + (n.hasTests ? 15 : 0) + (n.hasDocker ? 10 : 0) + (n.hasLicense ? 5 : 0)
  );
  const stage = isScaffold ? 'Early Concept / Scaffold' : n.hasCI && n.hasTests ? 'CI-Backed Active Build' : lastCommit ? 'Active Prototype' : 'Local Prototype (No Git)';
  const status = isScaffold ? 'research' : 'active';
  const health = !lastCommit ? 'unknown' : stale ? 'at-risk' : 'healthy';

  const narrative = curated?.overviewSummary || n.narrative || n.fallbackDesc;
  const summary = truncateClean(narrative, 280);
  const completed = [
    ...(n.hasReadme ? [`README present (${n.readmeLength.toLocaleString()} B)`] : []),
    ...(n.totalDiscovered > 0 ? [`${n.totalDiscovered} *.md file(s) unified from ${n.mergedSources.join(', ')}`] : []),
    ...(n.commits?.length > 0 ? [`${n.commits.length} recent git commit(s) captured`] : []),
    ...(n.deps?.length > 0 ? [`Dependencies detected: ${n.deps.slice(0, 6).join(', ')}`] : []),
    ...(n.hasCI ? ['CI workflow folder (.github/) present'] : []),
    ...(n.hasDocker ? ['Container / Docker setup present'] : []),
  ];
  const whatsLeft = [
    ...(n.hasReadme ? [] : ['Add a root README explaining purpose and run steps.']),
    ...(lastCommit ? [] : ['Initialize Git repository & verify remote GitHub URL.']),
    ...(n.hasTests ? [] : ['Add automated tests & test commands.']),
    ...(n.hasCI ? [] : ['Add CI workflow under .github/workflows/.']),
    ...(stale ? [`Confirm active vs archive status (${pushedAgeDays}d since commit).`] : []),
    'Verify GitHub visibility (public/private) and human owner role.',
  ];

  const whereWorkStopped = curated?.exactStoppingPoint || (lastCommit
    ? `Latest local commit ${lastCommit.sha} (${lastCommit.date}): "${cleanProse(lastCommit.message)}".`
    : `Local workspace (${n.mergedSources.join(', ')}) — no local .git commit history found.`);

  const crossChecks = [
    { claim: 'Local workspace & docs', label: 'Verified', evidence: `${n.rootEntries.length} root items, ${n.totalDiscovered} *.md docs across ${n.mergedSources.join(', ')}.`, citation: n.mergedSources[0] },
    { claim: 'GitHub visibility & remote', label: 'Needs verification', evidence: `Marked private by default until live GitHub visibility is audited (${n.repo}).`, citation: n.remoteUrl || 'Local only' },
  ];
  if (cand) {
    crossChecks.push({ claim: `Conversation archive hits (${cand.conversationCount})`, label: 'Conversation-derived', evidence: `Span ${cand.earliestDate || '—'} → ${cand.latestDate || '—'} (${cand.directUserMentions} direct user hits).`, citation: 'full-archive-intelligence.json' });
  }

  const repoUrl = safeUrl(
    n.remoteUrl?.includes('github.com')
      ? n.remoteUrl.replace(/\.git$/, '').replace(/^git@github\.com:/, 'https://github.com/')
      : /^[^/\s]+\/[^/\s]+$/.test(n.repo) ? `https://github.com/${n.repo}` : ''
  );

  const grp = resolveGroupFor(n.id, n.category);
  const core = {
    id: n.id, name: (rawTaxonomy.projectRenames && rawTaxonomy.projectRenames[n.id]) || n.name, category: grp.category, categoryLabel: grp.categoryLabel,
    status, stage, health, completenessScore,
    scope: `Project · ${n.repo}`, sourceOrg: n.org,
    repoFullName: n.repo, repoUrl,
    owner: 'Unassigned (needs verification)',
    primaryLanguage: n.lang,
    technologies: Array.from(new Set([n.lang, ...(n.deps || []).slice(0, 6)])).filter(Boolean),
    discussedTechs: (n.deps || []).slice(0, 8).map((d) => ({ name: d, count: 1 })),
    topRefs: [], topics: Array.from(new Set((n.scripts || []).slice(0, 6))),
    priority: (grp.category === 'core' || grp.category === 'anex' || n.category === 'oska') && !stale ? 'High' : stale ? 'Low — Triage' : 'Standard',
    visibility: 'private', // safe default until verified directly on GitHub
    defaultBranch: n.branch || 'main',
    license: n.hasLicense ? 'Declared in repo' : 'Not specified',
    homepageUrl: '', pushedAt: lastCommit?.date || '', pushedDate, pushedAgeDays, stale,
    lastVerified: today, confidence: lastCommit ? 'verified' : 'conversation-derived',
    summary, narrative, isEmpty: false, isScaffold,
    hasReadme: n.hasReadme, hasDocs: n.hasDocs, hasCI: n.hasCI, hasTests: n.hasTests,
    hasDocker: n.hasDocker, hasLicense: n.hasLicense, hasRelease: false,
    readmeLength: n.readmeLength, docCount: docs.length, totalDocsDiscovered: n.totalDiscovered,
    docsSource: n.mergedSources.join(', '),
    chatCount: cand?.conversationCount || 0, userMentionCount: cand?.directUserMentions || 0,
    artifactCount: 0, decisionCount: 0, milestoneCount: n.commits?.length || 0, bugCount: 0, todoCount: whatsLeft.length,
    rootCount: n.rootEntries.length, issueCount: 0, prCount: 0,
    lastCommitShort: lastCommit ? `${lastCommit.date} ${cleanProse(lastCommit.message).slice(0, 44)}` : 'Local only',
    lastCompletedWork: lastCommit ? `${lastCommit.date} (${lastCommit.sha}): ${cleanProse(lastCommit.message)}` : 'No git commits locally.',
    whereWorkStopped, recommendedNextStep: whatsLeft[0] || 'Keep notes updated.',
    relatedIds: Array.from(relatedMap.get(n.id) || []),
    mergedSources: n.mergedSources, features: n.features || [], hasDetailJson: true,
  };

  const detail = {
    id: n.id,
    readmeHeadings: n.readmeHeadings || [],
    readmeContent: n.readmeContent || '',
    mermaidDiagram: buildMermaidDiagram(n.id, n.name, n.lang, buckets, n.hasTests, n.hasCI, n.hasDocker, false),
    rootBuckets: buckets, docs,
    allDocPaths: (n.files || []).map((f) => ({ path: f.path, size: f.size || 0, truncatedLarge: !!f.truncatedLarge })),
    workflows: n.hasCI ? ['.github/'] : [], releases: [],
    commits: n.commits || [], openIssues: [], openPRs: [],
    completed, whatsLeft, crossChecks,
    intel: {
      conversationCount: cand?.conversationCount || 0,
      directUserMentions: cand?.directUserMentions || 0,
      assistantMentions: cand?.assistantMentions || 0,
      artifactCount: 0,
      earliestDate: cand?.earliestDate || '',
      latestDate: cand?.latestDate || '',
      decisions: [], milestones: (n.commits || []).map((c) => ({ date: c.date, conversationId: c.sha, text: cleanProse(c.message) })),
      bugs: [], todos: whatsLeft.slice(0, 6).map((w) => ({ date: today, conversationId: 'audit', text: w })),
      sessions: [], artifacts: [],
    },
    curated, mergedSources: n.mergedSources, features: n.features || [],
  };

  emitProject(core, detail, false);
}

// 3. Verified GitHub Organization Project: Decidenso (`Decidenso/Deciden`, `Decidenso/.github`, `Decidenso/wiki`)
if (decidensoScan) {
  const existingPath = path.join(PROJECTS_DIR, `${decidensoScan.id}.json`);
  const existing = fs.existsSync(existingPath) ? JSON.parse(fs.readFileSync(existingPath, 'utf8')) : {};
  const grp = resolveGroupFor(decidensoScan.id, 'anex');
  const pushedAgeDays = decidensoScan.pushedAt ? Math.max(0, Math.floor((Date.now() - Date.parse(decidensoScan.pushedAt)) / 86400000)) : 9999;
  const stale = pushedAgeDays > 60;
  const docs = (decidensoScan.docs || []).map((d) => ({
    path: d.path,
    size: d.size || 0,
    source: d.source || 'GitHub API (Decidenso org)',
    truncatedLarge: false,
    summary: extractSummary(d.content, 'Decidenso organization repository file.').slice(0, 160),
    headings: extractHeadings(d.content, 8).map((h) => h.text),
    content: redact(String(d.content || '')),
    url: safeUrl(`https://github.com/${d.path.split('/').slice(0, 2).join('/')}`),
  }));
  const lastCommit = decidensoScan.commits?.[0] || null;
  const buckets = classifyRoot(decidensoScan.rootEntries || ['README.md']);
  const completed = [
    'GitHub organization established (https://github.com/Decidenso)',
    'Org profile tagline published ("Decidenso - The Weight Of Choosing")',
    '3 repositories initialized: Decidenso/Deciden (private), Decidenso/.github (public), Decidenso/wiki (public)',
  ];
  const whatsLeft = [
    'Publish full problem statement, architecture spec, and technical stack inside Decidenso/Deciden README and Decidenso/wiki.',
    'Add initial source modules, CI workflows, automated tests, and license.',
    'Verify human owner role and active development milestone.',
  ];
  const crossChecks = [
    { claim: 'Organization & repositories exist on GitHub', label: 'Verified', evidence: 'Decidenso/Deciden (private), Decidenso/.github (public), Decidenso/wiki (public) verified via GitHub API.', citation: 'https://github.com/Decidenso' },
    { claim: 'Implementation progress', label: 'Needs verification', evidence: 'Repositories contain initial scaffold READMEs only (5 commits total across org; latest push 2026-10-19).', citation: 'Decidenso org commits' },
  ];
  const core = {
    id: decidensoScan.id,
    name: (rawTaxonomy.projectRenames && rawTaxonomy.projectRenames[decidensoScan.id]) || decidensoScan.name,
    category: grp.category,
    categoryLabel: grp.categoryLabel,
    status: existing.manualOverrides?.includes('status') ? existing.status : 'research',
    stage: existing.manualOverrides?.includes('stage') ? existing.stage : 'Early Concept / Scaffold',
    health: existing.manualOverrides?.includes('health') ? existing.health : (stale ? 'at-risk' : 'unknown'),
    completenessScore: 25,
    scope: `Organization · ${decidensoScan.repoFullName}`,
    sourceOrg: decidensoScan.org,
    repoFullName: decidensoScan.repoFullName,
    repoUrl: safeUrl(decidensoScan.orgUrl || decidensoScan.repoUrl),
    owner: existing.ownerRole || 'Unassigned (needs verification)',
    primaryLanguage: decidensoScan.primaryLanguage || 'Unknown',
    technologies: [],
    discussedTechs: [],
    topRefs: [],
    topics: ['decision-making', 'decidenso', 'anex'],
    priority: existing.priority || 'Standard',
    visibility: 'private',
    defaultBranch: decidensoScan.defaultBranch || 'main',
    license: decidensoScan.license || 'Not specified',
    homepageUrl: '',
    pushedAt: decidensoScan.pushedAt || '',
    pushedDate: decidensoScan.pushedAt ? decidensoScan.pushedAt.slice(0, 10) : '—',
    pushedAgeDays,
    stale,
    lastVerified: today,
    confidence: 'verified',
    summary: existing.manualOverrides?.includes('summary') ? existing.summary : decidensoScan.description,
    narrative: decidensoScan.description,
    isEmpty: false,
    isScaffold: true,
    hasReadme: true,
    hasDocs: docs.length > 0,
    hasCI: false,
    hasTests: false,
    hasDocker: false,
    hasLicense: false,
    hasRelease: false,
    readmeLength: 621,
    docCount: docs.length,
    totalDocsDiscovered: docs.length,
    docsSource: 'GitHub API (Decidenso org)',
    chatCount: 0,
    userMentionCount: 0,
    artifactCount: 0,
    decisionCount: 0,
    milestoneCount: decidensoScan.commits.length,
    bugCount: 0,
    todoCount: whatsLeft.length,
    rootCount: (decidensoScan.rootEntries || []).length,
    issueCount: 0,
    prCount: 0,
    lastCommitShort: lastCommit ? `${lastCommit.date} ${lastCommit.message.slice(0, 44)}` : 'None',
    lastCompletedWork: lastCommit ? `${lastCommit.date} (${lastCommit.sha}): ${lastCommit.message}` : 'Initial scaffold.',
    whereWorkStopped: 'Initial organization and repository scaffolds created (Decidenso/Deciden, Decidenso/.github, Decidenso/wiki); core architecture and implementation specs not yet committed.',
    recommendedNextStep: whatsLeft[0],
    relatedIds: Array.from(relatedMap.get(decidensoScan.id) || []),
    mergedSources: ['Decidenso/Deciden', 'Decidenso/.github', 'Decidenso/wiki'],
    hasDetailJson: true,
  };
  const detail = {
    id: decidensoScan.id,
    readmeHeadings: extractHeadings(docs[0]?.content || '', 8),
    readmeContent: docs[0]?.content || '',
    mermaidDiagram: buildMermaidDiagram('decidenso', 'Decidenso', 'Unknown', buckets, false, false, false, false),
    rootBuckets: buckets,
    docs,
    allDocPaths: docs.map((d) => ({ path: d.path, size: d.size, truncatedLarge: false })),
    workflows: [],
    releases: [],
    commits: decidensoScan.commits || [],
    openIssues: [],
    openPRs: [],
    completed,
    whatsLeft,
    crossChecks,
    intel: {
      conversationCount: 0, directUserMentions: 0, assistantMentions: 0, artifactCount: 0,
      earliestDate: '', latestDate: '',
      decisions: [], milestones: (decidensoScan.commits || []).map((c) => ({ date: c.date, conversationId: c.sha, text: c.message })),
      bugs: [], todos: whatsLeft.map((w) => ({ date: today, conversationId: 'audit', text: w })),
      sessions: [], artifacts: [],
    },
    curated: null,
    mergedSources: ['Decidenso/Deciden', 'Decidenso/.github', 'Decidenso/wiki'],
  };
  emitProject(core, detail, false);
}

const audit = archiveIntel.audit || {};
// Keep candidates list strictly for unpromoted leftovers, coursework, external OSS refs, & excluded devbuildz collision!
const remainingCandidates = (archiveIntel.candidates || [])
  .filter((c) => !PROMOTED_CANDIDATE_KEYS.has(c.name.toLowerCase()))
  .map((c) => ({
    name: c.name, aliases: c.aliases || [], repo: c.repo || 'Discovered in chat logs',
    likelyCategory: c.likelyCategory || 'Research',
    conversationCount: c.conversationCount || 0, directUserMentions: c.directUserMentions || 0,
    earliestDate: c.earliestDate || '', latestDate: c.latestDate || '',
    confidence: c.directUserMentions >= 2 ? 'Conversation-derived' : 'Needs verification',
    action: String(c.likelyCategory || '').includes('EXCLUDED') ? 'exclude (collision)' : 'external / hold',
    sample: (c.sample || '').slice(0, 140),
  }));

const extrasTop = (extrasDeep.top || []).filter((e) => e.readable && e.classification === 'unlisted-candidate');
const extrasNested = (extrasDeep.nested || []).filter((e) => e.readable && e.classification === 'unlisted-candidate');

const emittedIdSet = new Set(coreProjects.map((p) => p.id));
const defaultTaxonomy = {
  version: 1,
  groups: (rawTaxonomy.groups || []).map((g) => ({
    id: g.id,
    label: g.label,
    brand: g.brand || '',
    description: g.description || '',
    icon: g.icon || 'folder',
    pinned: Boolean(g.pinned),
    collapsedByDefault: Boolean(g.collapsedByDefault),
    projectIds: (g.projectIds || []).filter((id) => emittedIdSet.has(id)),
  })),
  pinnedProjectIds: (rawTaxonomy.pinnedProjectIds || []).filter((id) => emittedIdSet.has(id)),
  hiddenProjectIds: (rawTaxonomy.hiddenProjectIds || []).filter((id) => emittedIdSet.has(id)),
  projectRenames: Object.fromEntries(
    Object.entries(rawTaxonomy.projectRenames || {}).filter(([id]) => emittedIdSet.has(id)),
  ),
};

const defaultResources = {
  version: 2,
  categories: rawResources.categories || [],
  groups: rawResources.groups || [],
  items: (rawResources.items || []).map((it) => ({
    ...it,
    linkedProjectIds: (it.linkedProjectIds || []).filter((id) => emittedIdSet.has(id)),
  })),
};

const defaultTasks = buildVisibility === 'public'
  ? { version: 1, lists: [{ id: 'my-tasks', name: 'My Tasks', color: 'blue', visibility: 'team' }], items: [] }
  : {
      version: 1,
      lists: rawTasks.lists || [],
      items: (rawTasks.items || []).map((t) => ({
        ...t,
        projectId: t.projectId && emittedIdSet.has(t.projectId) ? t.projectId : '',
      })),
    };

const defaultPages = (rawPagesIdx.pages || [])
  .filter((pg) => buildVisibility !== 'public' || pg.visibility === 'public')
  .map((pg) => {
    const mdPath = path.join(ROOT, 'src/data/pages', `${pg.id}.md`);
    const markdown = fs.existsSync(mdPath) ? fs.readFileSync(mdPath, 'utf8') : '';
    return {
      ...pg,
      projectId: pg.projectId && emittedIdSet.has(pg.projectId) ? pg.projectId : '',
      markdown,
    };
  });

const bundle = {
  generatedAt: new Date().toISOString(),
  generatedDate: today,
  buildVisibility,
  totalMapped: coreProjects.length,
  totalDocsAnalyzed,
  totalDocsDiscovered,
  defaultTaxonomy,
  defaultResources,
  defaultTasks,
  defaultPages,
  conversationStats: {
    uniqueConversationIds: audit.uniqueConversationIds || 0,
    summariesDbRows: audit.summariesDbRows || 0,
    ftsDistinctConvs: audit.ftsDistinctConvs || 0,
    transcriptFullScanned: audit.transcriptFullScanned || 0,
    transcriptCompactScanned: audit.transcriptCompactScanned || 0,
    ftsFallbackScanned: audit.ftsFallbackScanned || 0,
    noTextAccessible: audit.noTextAccessible || 0,
    readErrors: audit.readErrors || 0,
    totalMBRead: audit.totalBytesRead ? (audit.totalBytesRead / 1048576).toFixed(2) : '0',
    totalLinesParsed: audit.totalLinesParsed || 0,
    userMessagesParsed: audit.userMessagesParsed || 0,
    assistantMessagesParsed: audit.assistantMessagesParsed || 0,
    mdArtifactsScanned: audit.mdArtifactsScanned || 0,
    mdArtifactsMB: audit.mdArtifactsBytes ? (audit.mdArtifactsBytes / 1048576).toFixed(2) : '0',
    recoveredMdScanned: !!audit.recoveredMdScanned,
    earliestDate: audit.earliestDate || '',
    latestDate: audit.latestDate || '',
  },
  extrasSummary: extrasDeep.summary,
  projects: coreProjects,
  relationships: buildVisibility === 'public' ? relationships.filter((r) => r.visibility === 'public') : relationships,
  candidates: remainingCandidates,
  discoveredOrgRepos: (archiveIntel.discoveredOrgRepos || []).slice(0, 45),
  extrasUnlisted: extrasTop,
  extrasNestedUnlisted: extrasNested,
  principals: rbacPrincipals.map((u) => ({ id: u.id, role: u.role, displayLabel: u.displayLabel, description: u.description, permissions: u.permissions })),
  validProjectIds: coreProjects.map((p) => p.id),
};

const outPath = path.join(ROOT, 'src/data/generated/ide-bundle.json');
fs.writeFileSync(outPath, JSON.stringify(bundle), 'utf8');
const indexKB = (fs.statSync(outPath).size / 1024).toFixed(1);

// Emit build-time static feed + PR/issue tracker snapshot so Vercel/static hosts load real data with zero 404s
const feedSvc = createFeedService({
  rootDir: ROOT,
  bundlePath: outPath,
  cachePath: path.join(ROOT, 'src/data/generated/github-feed-cache.json'),
});
const feedSnapshot = feedSvc.buildFeedPayload({
  publicOnly: buildVisibility === 'public',
  viewerId: null,
  viewerRole: 'guest',
});
const feedOutPath = path.join(ROOT, 'public/data/feed.json');
fs.mkdirSync(path.dirname(feedOutPath), { recursive: true });
fs.writeFileSync(feedOutPath, JSON.stringify(feedSnapshot), 'utf8');
const feedKB = (fs.statSync(feedOutPath).size / 1024).toFixed(1);

const grpSummary = defaultTaxonomy.groups.map((g) => `${g.label}=${g.projectIds.length}`).join(', ');
console.log(`[OK] v6 bundle (${buildVisibility}): ${coreProjects.length} projects (${grpSummary}), ${totalDocsAnalyzed}/${totalDocsDiscovered} *.md docs, core index = ${indexKB} KB, feed snapshot = ${feedKB} KB, lazy JSONs = ${coreProjects.length}, remaining candidates = ${remainingCandidates.length}.`);

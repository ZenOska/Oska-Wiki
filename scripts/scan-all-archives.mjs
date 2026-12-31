#!/usr/bin/env node
/**
 * Exhaustive Zero-Truncation Streaming Archive Scanner (OSKA Wiki)
 * Scans ALL accessible local Antigravity conversation sources:
 *   1. C:\Users\USER\.gemini\antigravity\brain       (transcript_full.jsonl / transcript.jsonl + *.md + nested *.md)
 *   2. C:\Users\USER\.gemini\antigravity-ide\brain   (transcript_full.jsonl / transcript.jsonl + *.md + nested *.md)
 *   3. C:\Users\USER\.gemini\antigravity-backup\brain (any *.md not seen above)
 *   4. C:\Users\USER\.gemini\antigravity\conversation_summaries.db (titles/previews for ALL 494 + FTS body for the 90 lacking transcripts)
 *   5. c:\Users\USER\Desktop\Extras\recovered_chat_history.md (70b6cbb4 Vibhu-Oska recovery)
 *
 * Strictly redacts all secrets. Produces:
 *   - src/data/generated/full-archive-intelligence.json (complete structured index + per-project intelligence)
 *   - src/data/generated/full-archive-audit.json        (exact verifiable audit counts)
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { DatabaseSync } from 'node:sqlite';

const ROOT = process.cwd();
const CURRENT_CONV = 'e4af5481-ca0b-4dca-94e1-202650a0ed1e';
const EXCLUDED_CONVS = new Set([
  CURRENT_CONV,
  '5e664fe0-89bf-4505-90c5-a8a56f1c5403', // browser subagent spawned by current info-website session
]);
const BOILERPLATE_RE = /(Next Step \(Required on First Turn\)|AgentScan Flagging|RAPID_PR_SPAM_MIN_PRS|coordinated star rings|organic.*100\/100|Before Submitting|OSS Issue, PR & Review Automation|pasted their AI Automation|excluded from GitHub Trending)/i;
const OUT_DIR = path.join(ROOT, 'src/data/generated');
fs.mkdirSync(OUT_DIR, { recursive: true });

const ARCHIVE_ROOTS = [
  { label: 'antigravity', dir: 'C:\\Users\\USER\\.gemini\\antigravity\\brain' },
  { label: 'antigravity-ide', dir: 'C:\\Users\\USER\\.gemini\\antigravity-ide\\brain' },
  { label: 'antigravity-backup', dir: 'C:\\Users\\USER\\.gemini\\antigravity-backup\\brain' },
];
const SUMMARIES_DB = 'C:\\Users\\USER\\.gemini\\antigravity\\conversation_summaries.db';
const RECOVERED_MD = 'c:\\Users\\USER\\Desktop\\Extras\\recovered_chat_history.md';

function redact(s) {
  return String(s || '')
    .replace(/\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{12,}\b/g, '[REDACTED]')
    .replace(/\bgithub_pat_[A-Za-z0-9_]{12,}\b/g, '[REDACTED]')
    .replace(/\btskey-[A-Za-z0-9_-]{12,}\b/g, '[REDACTED]')
    .replace(/\bsk-[A-Za-z0-9_-]{16,}\b/g, '[REDACTED]')
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._-]{16,}/gi, 'Bearer [REDACTED]')
    .replace(/(password|passwd|secret|token|apikey|api_key|eoi_api_token)\s*[:=]\s*["']?[^\s"'`,;]{6,}/gi, '$1=[REDACTED]')
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]');
}

function cleanSnippet(s, max = 320) {
  const c = redact(s)
    .replace(/```[\s\S]*?```/g, ' [code] ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\*\*+/g, '')
    .replace(/`+/g, '')
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return c.length > max ? c.slice(0, max - 1) + '…' : c;
}

// 27 mapped projects with strict patterns (avoid false positives on English words like "edge", "lens", "beam", "dike", "doss", "nous")
const MAPPED_PATTERNS = [
  { id: 'vibhu-oska', re: /\b(?:vibhu[-_\s]?oska|inkesk-dozing\/vibhu-oska|run_00[2-6][a-d]?|private_vault|ghost-node)\b/i, strong: true },
  { id: 'nous-oska', re: /\b(?:nous[-_]?oska|zenoska\/nous-oska|extras[\\/]zenoska[\\/]nous-oska)\b/i, strong: true },
  { id: 'karion-oska', re: /\b(?:karion[-_]?oska(?!-?ce)|zenoska\/karion-oska)\b/i, strong: true },
  { id: 'karionoska-ce', re: /\b(?:karionoska[-_]?ce|karion[-_]?oska[-_]?ce|zenoska\/karionoska-ce)\b/i, strong: true },
  { id: 'monad-oska', re: /\b(?:monad[-_]?oska|zenoska\/monad-oska|inkesk-dozing\/monad-oska|extras[\\/]zenoska[\\/]monad-oska)\b/i, strong: true },
  { id: 'elysian-oska', re: /\b(?:elysian[-_]?oska|elysian[-_]?oska[-_]?(?:org|plan)|zenoska\/elysian-oska)\b/i, strong: true },
  { id: 'lucent-oska', re: /\b(?:lucent[-_]?oska|zenoska\/lucent-oska)\b/i, strong: true },
  { id: 'eunoia-oska', re: /\b(?:eunoia[-_]?oska|zenoska\/eunoia-oska)\b/i, strong: true },
  { id: 'ethos-oska', re: /\b(?:ethos[-_]?oska|zenoska\/ethos-oska)\b/i, strong: true },
  { id: 'kratos-oska', re: /\b(?:kratos[-_]?oska|zenoska\/kratos-oska)\b/i, strong: true },
  { id: 'homelab-skill', re: /\b(?:homelab[-_]?skill|eozkahq\/homelab-skill|eozkull[\\/]homelab-skill)\b/i, strong: true },
  { id: 'autodeploy', re: /\b(?:autodeploy|auto-deploy|eozkahq\/autodeploy|pending-projects[\\/]autodeploy)\b/i, strong: true },
  { id: 'lens', re: /(?:eozkahq\/lens|eozkull[\\/]lens|\beozka[-_\s]lens\b|\bproject\s+lens\b|\blens\s+(?:repo|app|dashboard|frontend|backend|ui|api|cli)\b)/i, strong: false },
  { id: 'decipher', re: /\b(?:decipher|eozkahq\/decipher|eozkull[\\/]decipher)\b/i, strong: false },
  { id: 'edge', re: /(?:eozkahq\/edge|extras[\\/][^\s"'`]*\bedge\b|\bedge\s+(?:repo|control[- ]plane|cluster|homelab|infra|opentofu|ansible|cli|dashboard)\b|kaggle-prom-scrape)/i, strong: false },
  { id: 'kelvin', re: /(?:eozkahq\/kelvin|pending-projects[\\/]kelvin|\bkelvin\s+(?:repo|project|app|ai|cli|backend|frontend|issue|pr)\b|\bkelvin\b(?=[\s\S]{0,60}(?:eozka|repo|github|commit|branch|issue|pr\b)))/i, strong: false },
  { id: 'devbuildz', re: /(?:eozkahq\/devbuildz|\bdevbuildz\b(?!\.git))/i, strong: false },
  { id: 'codeatlas', re: /\b(?:codeatlas|code-atlas|inkesk-dozing\/codeatlas|pending-projects[\\/]codeatlas)\b/i, strong: true },
  { id: 'alisa', re: /(?:zenoska\/alisa|extras[\\/]zenoska[\\/]alisa|\balisa\b(?=[\s\S]{0,80}(?:zenoska|oska|repo|project|agent|assistant|python|node|app|voice|ai)))/i, strong: false },
  { id: 'ai-trial', re: /\b(?:ai[-_]trial|ai[-_]try|zenoska\/ai-trial|extras[\\/]zenoska[\\/]ai-try)\b/i, strong: true },
  { id: 'network-parallel', re: /\b(?:network[-_]parallel|zenoska\/network-parallel)\b/i, strong: true },
  { id: 'dike', re: /(?:inkesk-dozing\/dike|pending-projects[\\/]dike|\bdike\b(?=[\s\S]{0,80}(?:repo|github|project|app|agent|security|oska|python|rust|go|node|docker|issue|pr\b|legal|judge|justice)))/i, strong: false },
  { id: 'entab-d', re: /\b(?:entab[-_]?d|inkesk-dozing\/entab-d|pending-projects[\\/]entab-d|eozkull[\\/]entab-d)\b/i, strong: true },
  { id: 'doss', re: /(?:inkesk-dozing\/doss|pending-projects[\\/]doss|\bdoss\b(?=[\s\S]{0,80}(?:repo|github|project|oss|oska|dashboard|score|automation|issue|pr\b|cli|api|rust|python|node)))/i, strong: false },
  { id: 'beam', re: /(?:inkesk-dozing\/beam|extras[\\/]zenoska[\\/]beam|\bbeam\s+(?:transfer|repo|protocol|sync|p2p|app|client|server|project|share|file)\b|beamtransferdomain)/i, strong: false },
  { id: 'vibhu-pilot', re: /\b(?:vibhu[-_]pilot|inkesk-dozing\/vibhu-pilot|extras[\\/]zenoska[\\/]vibhu-pilot)\b/i, strong: true },
  { id: 'xyrun', re: /\b(?:xyrun|inkesk-dozing\/xyrun)\b/i, strong: true },
];

const MAPPED_SET = new Set(MAPPED_PATTERNS.map((p) => p.id));

// Known unlisted Extras / prior project names to track explicitly in conversations
const KNOWN_CANDIDATES = [
  { name: 'LetheOS', aliases: ['letheos', 'lethe-os'], re: /\blethe[-_\s]?os\b/i, category: 'OS / Desktop' },
  { name: 'Omu-Sora', aliases: ['omu-sora', 'omusora'], re: /\bomu[-_\s]?sora\b/i, category: 'AI / App' },
  { name: 'N.A.V.R.A.A.H', aliases: ['navraah', 'n.a.v.r.a.a.h'], re: /\b(?:n\.a\.v\.r\.a\.a\.h|navraah)\b/i, category: 'Research / App' },
  { name: 'Vinculo', aliases: ['vinculo'], re: /\bvinculo\b/i, category: 'Web / Social' },
  { name: 'EchoMind', aliases: ['echomind', 'echo-mind'], re: /\becho[-_\s]?mind\b/i, category: 'AI / Voice' },
  { name: 'Phonix (eozka-phonix)', aliases: ['phonix', 'eozka-phonix'], re: /\b(?:eozka[-_])?phonix\b/i, category: 'eOzkahq Candidate' },
  { name: 'SafeRoute', aliases: ['saferoute', 'safe-route'], re: /\bsafe[-_\s]?route\b/i, category: 'Web / Mobility' },
  { name: 'NeuralForge', aliases: ['neuralforge', 'neural-forge'], re: /\bneural[-_\s]?forge\b/i, category: 'AI / ML' },
  { name: 'Nevi', aliases: ['nevi'], re: /(?:zenoska[\\/]nevi|\bnevi\s+(?:os|app|ai|repo|project|agent|assistant)\b)/i, category: 'OSKA Sibling' },
  { name: 'Stubvi', aliases: ['stubvi'], re: /\bstubvi\b/i, category: 'OSKA Sibling' },
  { name: 'Voi-Oska', aliases: ['voi-oska', 'voioska'], re: /\bvoi[-_]?oska\b/i, category: 'OSKA Candidate' },
  { name: 'Linguist', aliases: ['linguist'], re: /(?:zenoska[\\/]linguist|\blinquist\b|\blinguist\s+(?:repo|app|project|tool|cli)\b)/i, category: 'OSKA Sibling' },
  { name: 'eOs', aliases: ['eos'], re: /(?:extras[\\/]eos\b|\beos\s+(?:project|repo|os|desktop|app)\b)/i, category: 'OS / System' },
  { name: 'Pseudo-OS', aliases: ['pseudo-os', 'web-dev-2-capstone_Pseudo-OS'], re: /\bpseudo[-_\s]?os\b/i, category: 'Academic / OS' },
  { name: 'PARADIGM_SHIFT', aliases: ['paradigm_shift', 'paradigm shift'], re: /\bparadigm[-_\s]shift\b/i, category: 'Research / Concept' },
  { name: 'Quantum', aliases: ['quantum'], re: /(?:extras[\\/]quantum\b|\bquantum\s+(?:project|repo|app|os|simulator)\b)/i, category: 'Research / System' },
  { name: 'AgentScan', aliases: ['agentscan', 'unveil/identity'], re: /\bagentscan\b/i, category: 'OSS / Tooling' },
  { name: 'Origin_AI', aliases: ['origin_ai', 'origin ai'], re: /\borigin[-_\s]ai\b/i, category: 'AI / Prototype' },
  { name: 'Origami', aliases: ['origami'], re: /(?:pending-projects[\\/]origami|\borigami\s+(?:repo|app|project|ui)\b)/i, category: 'App / Prototype' },
  { name: 'Amicare', aliases: ['amicare'], re: /\bamicare\b/i, category: 'Health / App' },
  { name: 'Awaaz', aliases: ['awaaz'], re: /\bawaaz\b/i, category: 'Voice / App' },
  { name: 'EventSphere', aliases: ['eventsphere'], re: /\beventsphere\b/i, category: 'Web / App' },
  { name: 'DevTrackr', aliases: ['devtrackr'], re: /\bdevtrackr\b/i, category: 'DevTools' },
  { name: 'GitWatcher', aliases: ['gitwatcher'], re: /\bgitwatcher\b/i, category: 'DevTools' },
  { name: 'Kendra', aliases: ['kendra'], re: /(?:pending-projects[\\/]kendra|\bkendra\s+(?:repo|app|project|hub)\b)/i, category: 'Platform' },
  { name: 'TBRLS', aliases: ['tbrls'], re: /\btbrls\b/i, category: 'Research / Tool' },
  { name: 'Attendix', aliases: ['attendix'], re: /\battendix\b/i, category: 'Web / App' },
  { name: 'SocialTrace', aliases: ['socialtrace'], re: /\bsocialtrace\b/i, category: 'OSINT / Tool' },
  { name: 'VectorSpace', aliases: ['vectorspace'], re: /(?:project-study[\\/]vectorspace|\bvectorspace\s+(?:repo|app|project)\b)/i, category: 'AI / Tool' },
  { name: 'DevDigest', aliases: ['devdigest'], re: /\bdevdigest\b/i, category: 'Web / Content' },
  { name: 'Component-Hub', aliases: ['component-hub'], re: /\bcomponent[-_]hub\b/i, category: 'UI / Tool' },
  { name: 'IbyuO', aliases: ['ibyuo'], re: /\bibyuo\b/i, category: 'eOzkull / App' },
  { name: 'Mindspace', aliases: ['mindspace'], re: /\bmindspace\b/i, category: 'eOzkull / App' },
  { name: 'AvenzaAesthetics', aliases: ['avenzaaesthetics'], re: /\bavenzaaesthetics\b/i, category: 'Client Web' },
  { name: 'VaastuInfraBuild', aliases: ['vaastuinfrabuild'], re: /\bvaastuinfrabuild\b/i, category: 'Client Web' },
  { name: 'KRMU-Works', aliases: ['krmu-works'], re: /\bkrmu[-_]works\b/i, category: 'Academic' },
  { name: 'Oracle-Server', aliases: ['oracle-server'], re: /\boracle[-_]server\b/i, category: 'Infra / Homelab' },
  { name: 'ZenOska-Browser-Blueprint', aliases: ['zenoska-browser-blueprint'], re: /\bzenoska[-_]browser[-_]blueprint\b/i, category: 'OSKA Blueprint' },
  { name: 'ZenOska-Web-Blueprint', aliases: ['zenoska-web-blueprint'], re: /\bzenoska[-_]web[-_]blueprint\b/i, category: 'OSKA Blueprint' },
  { name: 'Resume-and-Thread', aliases: ['resume-and-thread'], re: /\bresume-and-thread\b/i, category: 'Web / Tool' },
  { name: 'Imposter-Game', aliases: ['imposter-game'], re: /\bimposter[-_]game\b/i, category: 'Game / Web' },
  { name: 'LeetLogger / GFGLogger / CFLogger', aliases: ['leetlogger', 'gfglogger', 'codeforceslogger', 'leethub'], re: /\b(?:leetlogger|gfglogger|codeforceslogger|leethub[-_]?2\.?0?)\b/i, category: 'DevTools / Ext' },
  { name: 'Flashcard_Quiz_App', aliases: ['flashcard_quiz_app'], re: /\bflashcard[-_]quiz[-_]app\b/i, category: 'Web / App' },
  { name: 'eOzka-Documentations', aliases: ['eozka-documentations', 'eozka-docs'], re: /\beozka[-_](?:documentations|docs)\b/i, category: 'eOzkahq Docs' },
  { name: 'Automation-Description', aliases: ['automation-description'], re: /\bautomation[-_]description\b/i, category: 'Docs / Automation' },
  { name: 'devbuildz (excluded catalog)', aliases: ['inkesk-dozing/devbuildz'], re: /inkesk-dozing\/devbuildz|extras[\\/]devbuildz\b/i, category: 'EXCLUDED (collision)' },
  { name: 'DeepLense / DeepLense-Sim', aliases: ['deeplense', 'ml4sci'], re: /\bdeeplense\b/i, category: 'OSS / GSoC' },
  { name: 'Ghost-Node / Tailscale Infra', aliases: ['ghost-node'], re: /\bghost[-_]node\b/i, category: 'Infra / Compute' },
  { name: 'eOzka-Essentials / Hub', aliases: ['eozka-essentials', 'community.eozka.com'], re: /\b(?:eozka[-_]essentials|community\.eozka\.com)\b/i, category: 'eOzkahq Web' },
];

const TECH_RE = /\b(TypeScript|JavaScript|Python|Rust|Go|Golang|C\+\+|Next\.js|React|Astro|Starlight|Vue|Svelte|FastAPI|Flask|Django|Express|Node\.js|ZeroMQ|ZMQ|SQLite|PostgreSQL|Postgres|Redis|MongoDB|Prisma|Drizzle|Docker|Kubernetes|Tailscale|Ansible|OpenTofu|Terraform|Prometheus|Grafana|Caddy|Traefik|Nginx|PyTorch|LoRA|BPE|CUDA|GGUF|Ollama|vLLM|Colab|Kaggle|MCP|Playwright|Vitest|Jest|Pytest|Ruff|Mypy|Tailwind|Cytoscape|Mermaid|DuckDB|PMTiles|WebRTC|WebSocket|Cloudflare|Vercel|Supabase|Firebase|GitHub Actions|OIDC|Authentik|Keycloak|Tauri|Electron|Flutter|Kotlin|Swift)\b/gi;

const DECISION_RE = /\b(decided to|decision:|we will use|switched to|migrated to|replaced .{3,40} with|chosen|selected|adopted|standardized on|frozen|deprecated|excluded|normalized|architecture choice|ADR-?\d+|trade-?off|instead of)\b/i;
const MILESTONE_RE = /\b(merged|released|deployed|shipped|completed|passed \d+|\d+ passed|\d+\/\d+ pass|0 violations|0 leaks|0 errors|verified|build succeeded|pushed|PR\s*#\d+|issue\s*#\d+|Milestone|Wave [A-Z])\b/i;
const BUG_RE = /\b(bug|fixed|fix:|root cause|regression|crash|error:|exception|traceback|failed|oom|429|403|404|500|timeout|leak|looping|loops on|blocked by|blocker|rotated?|disconnect(?:ed)?)\b/i;
const TODO_RE = /\b(TODO|FIXME|next step|still left|remaining|pending|not yet|needs verification|stopped at|paused|unfinished|follow-up|to be done|0% trained|queued|staged)\b/i;
const REF_RE = /\b(?:PR|Issue|fix|closes|refs)?\s*#(\d{1,5})\b/gi;
const ORG_REPO_RE = /\b(ZenOska|eOzkahq|Inkesk-Dozing)\/([A-Za-z0-9._-]{2,48})\b/g;

function normalizeTech(t) {
  const k = String(t || '').toLowerCase();
  const map = {
    typescript: 'TypeScript', javascript: 'JavaScript', python: 'Python', rust: 'Rust',
    go: 'Go', golang: 'Go', 'c++': 'C++', 'next.js': 'Next.js', react: 'React',
    astro: 'Astro', starlight: 'Starlight', vue: 'Vue', svelte: 'Svelte',
    fastapi: 'FastAPI', flask: 'Flask', django: 'Django', express: 'Express',
    'node.js': 'Node.js', zeromq: 'ZeroMQ', zmq: 'ZeroMQ', sqlite: 'SQLite',
    postgresql: 'PostgreSQL', postgres: 'PostgreSQL', redis: 'Redis', mongodb: 'MongoDB',
    prisma: 'Prisma', drizzle: 'Drizzle', docker: 'Docker', kubernetes: 'Kubernetes',
    tailscale: 'Tailscale', ansible: 'Ansible', opentofu: 'OpenTofu', terraform: 'Terraform',
    prometheus: 'Prometheus', grafana: 'Grafana', caddy: 'Caddy', traefik: 'Traefik',
    nginx: 'Nginx', pytorch: 'PyTorch', lora: 'LoRA', bpe: 'BPE', cuda: 'CUDA',
    gguf: 'GGUF', ollama: 'Ollama', vllm: 'vLLM', colab: 'Colab', kaggle: 'Kaggle',
    mcp: 'MCP', playwright: 'Playwright', vitest: 'Vitest', jest: 'Jest',
    pytest: 'Pytest', ruff: 'Ruff', mypy: 'Mypy', tailwind: 'Tailwind',
    cytoscape: 'Cytoscape', mermaid: 'Mermaid', duckdb: 'DuckDB', pmtiles: 'PMTiles',
    webrtc: 'WebRTC', websocket: 'WebSocket', cloudflare: 'Cloudflare', vercel: 'Vercel',
    supabase: 'Supabase', firebase: 'Firebase', 'github actions': 'GitHub Actions',
    oidc: 'OIDC', authentik: 'Authentik', keycloak: 'Keycloak', tauri: 'Tauri',
    electron: 'Electron', flutter: 'Flutter', kotlin: 'Kotlin', swift: 'Swift',
  };
  return map[k] || t;
}

// Load SQLite titles/previews (read-only)
const summaryMeta = new Map();
const ftsRowsByConv = new Map();
let dbCount = 0;
let ftsFallbackConvs = 0;
try {
  const db = new DatabaseSync(SUMMARIES_DB, { readOnly: true });
  // Exclude any subagents whose parent is the current session
  try {
    const childRows = db.prepare('SELECT conversation_id FROM conversation_parents WHERE parent_id = ?').all(CURRENT_CONV);
    for (const c of childRows) EXCLUDED_CONVS.add(c.conversation_id);
  } catch {}
  const rows = db.prepare('SELECT conversation_id, title, preview, step_count, CAST(last_modified_time AS TEXT) AS last_modified_time, workspace_uris FROM conversation_summaries').all();
  dbCount = rows.length;
  for (const r of rows) {
    if (EXCLUDED_CONVS.has(r.conversation_id)) continue;
    summaryMeta.set(r.conversation_id, {
      title: (r.preview || r.title || '').trim(),
      steps: Number(r.step_count || 0),
      lastMod: String(r.last_modified_time || ''),
      workspace: r.workspace_uris || '',
    });
  }
  const ftsRows = db.prepare('SELECT conversation_id, chunk_index, CAST(last_step_created_at AS TEXT) AS last_step_created_at, title, workspace, project, user_body, agent_body FROM conversations_fts ORDER BY conversation_id, chunk_index').all();
  for (const r of ftsRows) {
    if (EXCLUDED_CONVS.has(r.conversation_id)) continue;
    if (!ftsRowsByConv.has(r.conversation_id)) ftsRowsByConv.set(r.conversation_id, []);
    ftsRowsByConv.get(r.conversation_id).push(r);
  }
  db.close();
} catch (err) {
  console.error('[WARN] SQLite summaries DB read failed:', err.message);
}

// Discover all unique conversations + best transcript path + all unique *.md files
const convMap = new Map(); // id -> { id, source, transcriptPath, mdFiles: [{path, relName, size, source}] }
const mdSeenHashes = new Set();

for (const root of ARCHIVE_ROOTS) {
  if (!fs.existsSync(root.dir)) continue;
  let dirs = [];
  try { dirs = fs.readdirSync(root.dir, { withFileTypes: true }); } catch { continue; }
  for (const d of dirs) {
    if (!d.isDirectory() || EXCLUDED_CONVS.has(d.name)) continue;
    const convDir = path.join(root.dir, d.name);
    if (!convMap.has(d.name)) {
      convMap.set(d.name, { id: d.name, sources: new Set(), transcriptPath: null, transcriptKind: null, mdFiles: [] });
    }
    const entry = convMap.get(d.name);
    entry.sources.add(root.label);

    if (!entry.transcriptPath || entry.transcriptKind === 'compact') {
      const fullP = path.join(convDir, '.system_generated', 'logs', 'transcript_full.jsonl');
      const compP = path.join(convDir, '.system_generated', 'logs', 'transcript.jsonl');
      try {
        if (fs.existsSync(fullP) && fs.statSync(fullP).size > 0) {
          entry.transcriptPath = fullP;
          entry.transcriptKind = 'full';
        } else if (!entry.transcriptPath && fs.existsSync(compP) && fs.statSync(compP).size > 0) {
          entry.transcriptPath = compP;
          entry.transcriptKind = 'compact';
        }
      } catch {}
    }

    // Collect top-level *.md + safe nested *.md (issues/, artifacts/, scratch/)
    const collectMd = (dirPath, prefix = '') => {
      let files = [];
      try { files = fs.readdirSync(dirPath, { withFileTypes: true }); } catch { return; }
      for (const f of files) {
        if (f.isFile() && f.name.endsWith('.md')) {
          const full = path.join(dirPath, f.name);
          try {
            const st = fs.statSync(full);
            if (st.size === 0 || st.size > 1_500_000) continue;
            const key = `${d.name}:${prefix}${f.name}:${st.size}`;
            if (mdSeenHashes.has(key)) continue;
            mdSeenHashes.add(key);
            entry.mdFiles.push({ path: full, relName: `${prefix}${f.name}`, size: st.size, source: root.label });
          } catch {}
        }
      }
    };
    collectMd(convDir, '');
    for (const sub of ['issues', 'artifacts', 'scratch']) {
      const subP = path.join(convDir, sub);
      if (fs.existsSync(subP)) collectMd(subP, `${sub}/`);
    }
  }
}

// Add FTS-only conversations (present in SQLite FTS, missing from brain folders or missing transcripts)
for (const cid of ftsRowsByConv.keys()) {
  if (!convMap.has(cid)) {
    convMap.set(cid, { id: cid, sources: new Set(['fts-only']), transcriptPath: null, transcriptKind: null, mdFiles: [] });
  }
}

// Per-project accumulators
const projAcc = new Map();
for (const mp of MAPPED_PATTERNS) {
  projAcc.set(mp.id, {
    id: mp.id,
    sessions: new Map(), // cid -> session obj
    artifacts: [],
    techs: new Map(),
    refs: new Map(),
    decisions: [],
    milestones: [],
    bugs: [],
    todos: [],
    userMentions: 0,
    assistantMentions: 0,
    earliestDate: '',
    latestDate: '',
    seenTexts: new Set(),
  });
}

const candAcc = new Map();
for (const c of KNOWN_CANDIDATES) {
  candAcc.set(c.name, {
    name: c.name,
    aliases: c.aliases,
    likelyCategory: c.category,
    repo: '',
    sessions: new Set(),
    userHits: 0,
    assistantHits: 0,
    earliestDate: '',
    latestDate: '',
    sample: '',
  });
}
const dynamicRepos = new Map(); // org/repo -> { sessions: Set, hits, earliest, latest }

const audit = {
  scannedAt: new Date().toISOString(),
  uniqueConversationIds: convMap.size,
  summariesDbRows: dbCount,
  ftsDistinctConvs: ftsRowsByConv.size,
  transcriptFullScanned: 0,
  transcriptCompactScanned: 0,
  ftsFallbackScanned: 0,
  noTextAccessible: 0,
  readErrors: 0,
  totalBytesRead: 0,
  totalLinesParsed: 0,
  userMessagesParsed: 0,
  assistantMessagesParsed: 0,
  mdArtifactsScanned: 0,
  mdArtifactsBytes: 0,
  recoveredMdScanned: false,
  recoveredMdBytes: 0,
  earliestDate: '',
  latestDate: '',
  excludedArchiveDirs: { currentConversation: CURRENT_CONV },
  sourceBreakdown: {},
};

function updateSpan(obj, dateStr) {
  if (!dateStr || dateStr.length < 10) return;
  const d = dateStr.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
  if (!obj.earliestDate || d < obj.earliestDate) obj.earliestDate = d;
  if (!obj.latestDate || d > obj.latestDate) obj.latestDate = d;
}

function pushUnique(arr, seen, item, max = 40) {
  if (arr.length >= max) return;
  const sig = item.text.toLowerCase().slice(0, 72);
  if (seen.has(sig) || item.text.length < 28) return;
  seen.add(sig);
  arr.push(item);
}

function extractSentences(text) {
  return String(text || '')
    .split(/(?:\r?\n+|(?<=[.!?])\s+)/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 28 && s.length <= 420 && !s.startsWith('http') && !s.startsWith('|---'));
}

function processTextBlock({ cid, sourceLabel, isUser, dateStr, text, title }) {
  if (!text || text.length < 4) return;
  updateSpan(audit, dateStr);
  const d10 = (dateStr || '').slice(0, 10);

  // Discover org/repo references dynamically
  let rm;
  ORG_REPO_RE.lastIndex = 0;
  while ((rm = ORG_REPO_RE.exec(text)) !== null) {
    const full = `${rm[1]}/${rm[2]}`;
    const lower = rm[2].toLowerCase().replace(/\.git$/, '');
    if (['info-website', 'nous-oska', 'karion-oska', 'karionoska-ce', 'monad-oska', 'elysian-oska', 'lucent-oska', 'eunoia-oska', 'ethos-oska', 'kratos-oska', 'vibhu-oska', 'homelab-skill', 'autodeploy', 'lens', 'decipher', 'edge', 'kelvin', 'devbuildz', 'codeatlas', 'alisa', 'ai-trial', 'network-parallel', 'dike', 'entab-d', 'doss', 'beam', 'vibhu-pilot', 'xyrun'].includes(lower) && full.toLowerCase() !== 'inkesk-dozing/devbuildz') {
      continue;
    }
    if (!dynamicRepos.has(full)) dynamicRepos.set(full, { repo: full, sessions: new Set(), hits: 0, earliestDate: '', latestDate: '' });
    const dr = dynamicRepos.get(full);
    dr.sessions.add(cid);
    dr.hits++;
    updateSpan(dr, d10);
  }

  // Known candidate matching
  for (const c of KNOWN_CANDIDATES) {
    if (c.re.test(text)) {
      const acc = candAcc.get(c.name);
      acc.sessions.add(cid);
      if (isUser) acc.userHits++; else acc.assistantHits++;
      updateSpan(acc, d10);
      if (!acc.sample && isUser) acc.sample = cleanSnippet(text, 180);
    }
  }

  // Mapped project matching
  const matchedIds = [];
  for (const mp of MAPPED_PATTERNS) {
    if (mp.re.test(text)) matchedIds.push(mp.id);
  }
  if (matchedIds.length === 0) return;

  // Extract techs & PR/issue refs once
  const techsFound = [];
  let tm;
  TECH_RE.lastIndex = 0;
  while ((tm = TECH_RE.exec(text)) !== null) techsFound.push(tm[1]);

  const refsFound = [];
  REF_RE.lastIndex = 0;
  while ((rm = REF_RE.exec(text)) !== null) refsFound.push(`#${rm[1]}`);

  const sentences = matchedIds.length <= 4 ? extractSentences(text) : [];

  for (const pid of matchedIds) {
    const acc = projAcc.get(pid);
    if (isUser) acc.userMentions++; else acc.assistantMentions++;
    updateSpan(acc, d10);

    let sess = acc.sessions.get(cid);
    if (!sess) {
      sess = {
        id: cid.slice(0, 8),
        fullId: cid,
        source: sourceLabel,
        title: title || '',
        date: d10 || '',
        earliestDate: d10 || '',
        hitUser: false,
        msgCount: 0,
        userHits: 0,
        assistantHits: 0,
        topic: '',
        lastState: '',
        refs: new Set(),
      };
      acc.sessions.set(cid, sess);
    }
    sess.msgCount++;
    if (isUser) { sess.hitUser = true; sess.userHits++; } else { sess.assistantHits++; }
    if (d10 && (!sess.date || d10 > sess.date)) sess.date = d10;
    if (d10 && (!sess.earliestDate || d10 < sess.earliestDate)) sess.earliestDate = d10;
    if (isUser && !sess.topic && text.trim().length > 12) sess.topic = cleanSnippet(text, 200);
    if (!isUser && text.trim().length > 35) sess.lastState = cleanSnippet(text, 260);
    for (const r of refsFound.slice(0, 8)) {
      sess.refs.add(r);
      acc.refs.set(r, (acc.refs.get(r) || 0) + 1);
    }
    for (const t of techsFound) {
      const k = normalizeTech(t);
      acc.techs.set(k, (acc.techs.get(k) || 0) + 1);
    }

    // Only mine structured bullets when the block is cleanly focused on THIS project (no cross-repo chatter)
    if (matchedIds.length === 1 && !BOILERPLATE_RE.test(text.slice(0, 600))) {
      for (const s of sentences) {
        if (BOILERPLATE_RE.test(s)) continue;
        const clean = cleanSnippet(s, 280);
        if (DECISION_RE.test(s)) pushUnique(acc.decisions, acc.seenTexts, { date: d10, conversationId: cid.slice(0, 8), text: clean }, 35);
        if (MILESTONE_RE.test(s)) pushUnique(acc.milestones, acc.seenTexts, { date: d10, conversationId: cid.slice(0, 8), text: clean }, 35);
        if (BUG_RE.test(s)) pushUnique(acc.bugs, acc.seenTexts, { date: d10, conversationId: cid.slice(0, 8), text: clean }, 30);
        if (TODO_RE.test(s)) pushUnique(acc.todos, acc.seenTexts, { date: d10, conversationId: cid.slice(0, 8), text: clean }, 35);
      }
    }
  }
}

async function scanTranscript(entry, title) {
  const srcLabel = entry.sources.has('antigravity') ? 'antigravity' : 'antigravity-ide';
  audit.sourceBreakdown[srcLabel] = (audit.sourceBreakdown[srcLabel] || 0) + 1;
  if (entry.transcriptKind === 'full') audit.transcriptFullScanned++;
  else audit.transcriptCompactScanned++;

  const st = fs.statSync(entry.transcriptPath);
  audit.totalBytesRead += st.size;

  const rl = readline.createInterface({
    input: fs.createReadStream(entry.transcriptPath, { encoding: 'utf8' }),
    crlfDelay: Infinity,
  });

  for await (const line of rl) {
    if (!line.trim()) continue;
    audit.totalLinesParsed++;
    let obj;
    try { obj = JSON.parse(line); } catch { continue; }
    const type = obj.type || '';
    const dateStr = obj.created_at || '';
    if (type === 'USER_INPUT') {
      audit.userMessagesParsed++;
      processTextBlock({ cid: entry.id, sourceLabel: srcLabel, isUser: true, dateStr, text: obj.content || '', title });
    } else if (type === 'PLANNER_RESPONSE') {
      if (obj.content) {
        audit.assistantMessagesParsed++;
        processTextBlock({ cid: entry.id, sourceLabel: srcLabel, isUser: false, dateStr, text: obj.content, title });
      }
      // Also check tool_call arguments solely to detect repo names/paths (no giant output bloat)
      if (Array.isArray(obj.tool_calls)) {
        const tcText = obj.tool_calls.map((tc) => JSON.stringify(tc.arguments || tc.args || '')).join(' ');
        if (tcText.length > 0 && tcText.length < 20000) {
          for (const mp of MAPPED_PATTERNS) {
            if (mp.strong && mp.re.test(tcText)) {
              const acc = projAcc.get(mp.id);
              const d10 = (dateStr || '').slice(0, 10);
              if (!acc.sessions.has(entry.id)) {
                acc.sessions.set(entry.id, {
                  id: entry.id.slice(0, 8), fullId: entry.id, source: srcLabel, title: title || '',
                  date: d10, earliestDate: d10, hitUser: false, msgCount: 0, userHits: 0, assistantHits: 0,
                  topic: title ? cleanSnippet(title, 180) : '', lastState: '', refs: new Set(),
                });
              }
              updateSpan(acc, d10);
            }
          }
        }
      }
    }
  }
}

function scanFtsFallback(entry, title) {
  const rows = ftsRowsByConv.get(entry.id);
  if (!rows || rows.length === 0) {
    audit.noTextAccessible++;
    return;
  }
  ftsFallbackConvs++;
  audit.ftsFallbackScanned++;
  audit.sourceBreakdown['fts-only'] = (audit.sourceBreakdown['fts-only'] || 0) + 1;
  const sm = summaryMeta.get(entry.id);
  const tsToIso = (raw) => {
    const digits = String(raw || '').trim();
    if (!/^\d{10,19}$/.test(digits)) return digits;
    const ms = digits.length >= 16 ? Math.floor(Number(BigInt(digits) / 1000000n)) : digits.length === 13 ? Number(digits) : Number(digits) * 1000;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? '' : d.toISOString();
  };
  const fallbackDate = tsToIso(sm?.lastMod).slice(0, 10);
  for (const r of rows) {
    const dStr = tsToIso(r.last_step_created_at) || fallbackDate;
    if (r.user_body) {
      audit.totalBytesRead += Buffer.byteLength(r.user_body, 'utf8');
      audit.userMessagesParsed++;
      processTextBlock({ cid: entry.id, sourceLabel: 'fts-only', isUser: true, dateStr: dStr, text: r.user_body, title });
    }
    if (r.agent_body) {
      audit.totalBytesRead += Buffer.byteLength(r.agent_body, 'utf8');
      audit.assistantMessagesParsed++;
      processTextBlock({ cid: entry.id, sourceLabel: 'fts-only', isUser: false, dateStr: dStr, text: r.agent_body, title });
    }
  }
}

function scanMdArtifact(cid, md, title) {
  let content = '';
  try { content = fs.readFileSync(md.path, 'utf8'); } catch { audit.readErrors++; return; }
  audit.mdArtifactsScanned++;
  audit.mdArtifactsBytes += md.size;
  const headingMatch = /^#\s+(.+)$/m.exec(content);
  const docTitle = headingMatch ? cleanSnippet(headingMatch[1], 140) : md.relName;
  const summary = cleanSnippet(content.replace(/^#.*$/gm, '').trim(), 280);
  const dateStr = summaryMeta.get(cid)?.lastMod ? '' : '';
  processTextBlock({ cid, sourceLabel: md.source, isUser: false, dateStr, text: content, title: title || docTitle });

  // Attach artifact record to matched projects
  const probe = `${md.relName}\n${content.slice(0, 3000)}`;
  for (const mp of MAPPED_PATTERNS) {
    if (mp.re.test(probe)) {
      const acc = projAcc.get(mp.id);
      if (acc.artifacts.length < 60 && !acc.artifacts.some((a) => a.conversationId === cid.slice(0, 8) && a.file === md.relName)) {
        const headings = [];
        for (const h of content.matchAll(/^#{1,3}\s+(.+)$/gm)) {
          const ht = cleanSnippet(h[1], 90);
          if (ht && headings.length < 8) headings.push(ht);
        }
        acc.artifacts.push({
          conversationId: cid.slice(0, 8),
          source: md.source,
          file: md.relName,
          title: docTitle,
          size: md.size,
          headings,
          summary,
        });
      }
    }
  }
}

console.log(`[INFO] Scanning ${convMap.size} unique conversations across all accessible Gemini archives...`);
let processed = 0;
for (const entry of convMap.values()) {
  const title = summaryMeta.get(entry.id)?.title || '';
  if (entry.transcriptPath) {
    try { await scanTranscript(entry, title); }
    catch (err) { audit.readErrors++; console.error(`[WARN] ${entry.id}: ${err.message}`); }
  } else {
    scanFtsFallback(entry, title);
  }
  for (const md of entry.mdFiles) {
    scanMdArtifact(entry.id, md, title);
  }
  processed++;
  if (processed % 100 === 0) console.log(`[INFO] Progress: ${processed}/${convMap.size} conversations`);
}

// Scan recovered_chat_history.md (70b6cbb4-cfe1-4d0c-a479-d886106fa0e6)
if (fs.existsSync(RECOVERED_MD)) {
  const recContent = fs.readFileSync(RECOVERED_MD, 'utf8');
  audit.recoveredMdScanned = true;
  audit.recoveredMdBytes = Buffer.byteLength(recContent, 'utf8');
  audit.totalBytesRead += audit.recoveredMdBytes;
  processTextBlock({
    cid: '70b6cbb4-cfe1-4d0c-a479-d886106fa0e6',
    sourceLabel: 'recovered-md',
    isUser: false,
    dateStr: '2026-06-06',
    text: recContent,
    title: 'Recovered Vibhu-Oska Session (70b6cbb4)',
  });
}

// Build final structured output
const projects = {};
for (const [pid, acc] of projAcc.entries()) {
  const sessions = Array.from(acc.sessions.values())
    .map((s) => ({
      id: s.id,
      source: s.source,
      title: s.title,
      date: s.date,
      earliestDate: s.earliestDate,
      hitUser: s.hitUser,
      msgCount: s.msgCount,
      userHits: s.userHits,
      assistantHits: s.assistantHits,
      topic: s.topic || s.title,
      lastState: s.lastState,
      refs: Array.from(s.refs).slice(0, 12),
    }))
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.msgCount - a.msgCount);

  const topTechs = Array.from(acc.techs.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 16)
    .map(([name, count]) => ({ name, count }));

  const topRefs = Array.from(acc.refs.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20)
    .map(([ref, count]) => ({ ref, count }));

  const sortByDate = (arr) => [...arr].sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  projects[pid] = {
    conversationCount: sessions.length,
    directUserMentions: acc.userMentions,
    assistantMentions: acc.assistantMentions,
    artifactCount: acc.artifacts.length,
    earliestDate: acc.earliestDate,
    latestDate: acc.latestDate,
    topTechs,
    topRefs,
    decisions: sortByDate(acc.decisions).slice(0, 25),
    milestones: sortByDate(acc.milestones).slice(0, 25),
    bugs: sortByDate(acc.bugs).slice(0, 20),
    todos: sortByDate(acc.todos).slice(0, 25),
    sessions: sessions.slice(0, 45),
    artifacts: acc.artifacts.sort((a, b) => b.size - a.size).slice(0, 30),
  };
}

const candidates = Array.from(candAcc.values())
  .filter((c) => c.sessions.size > 0)
  .map((c) => ({
    name: c.name,
    aliases: c.aliases,
    likelyCategory: c.likelyCategory,
    repo: c.repo || 'Discovered in chat logs',
    conversationCount: c.sessions.size,
    directUserMentions: c.userHits,
    assistantMentions: c.assistantHits,
    earliestDate: c.earliestDate,
    latestDate: c.latestDate,
    sample: c.sample,
  }))
  .sort((a, b) => b.conversationCount - a.conversationCount);

const discoveredOrgRepos = Array.from(dynamicRepos.values())
  .map((d) => ({
    repo: d.repo,
    conversationCount: d.sessions.size,
    hits: d.hits,
    earliestDate: d.earliestDate,
    latestDate: d.latestDate,
  }))
  .sort((a, b) => b.conversationCount - a.conversationCount || b.hits - a.hits)
  .slice(0, 60);

const payload = { audit, projects, candidates, discoveredOrgRepos };
fs.writeFileSync(path.join(OUT_DIR, 'full-archive-intelligence.json'), JSON.stringify(payload, null, 2) + '\n', 'utf8');
fs.writeFileSync(path.join(OUT_DIR, 'full-archive-audit.json'), JSON.stringify(audit, null, 2) + '\n', 'utf8');

console.log('[OK] Full archive scan complete!');
console.log(JSON.stringify({
  uniqueConversationIds: audit.uniqueConversationIds,
  transcriptFullScanned: audit.transcriptFullScanned,
  transcriptCompactScanned: audit.transcriptCompactScanned,
  ftsFallbackScanned: audit.ftsFallbackScanned,
  noTextAccessible: audit.noTextAccessible,
  totalMBRead: (audit.totalBytesRead / 1048576).toFixed(2),
  totalLinesParsed: audit.totalLinesParsed,
  userMessagesParsed: audit.userMessagesParsed,
  assistantMessagesParsed: audit.assistantMessagesParsed,
  mdArtifactsScanned: audit.mdArtifactsScanned,
  mdArtifactsMB: (audit.mdArtifactsBytes / 1048576).toFixed(2),
  recoveredMdScanned: audit.recoveredMdScanned,
  dateSpan: `${audit.earliestDate} -> ${audit.latestDate}`,
  candidatesFound: candidates.length,
  discoveredOrgRepos: discoveredOrgRepos.length,
}, null, 2));
console.log('\n=== PER-PROJECT COUNTS (chats / userHits / artifacts / decisions / milestones / bugs / todos) ===');
for (const [pid, p] of Object.entries(projects).sort((a, b) => b[1].conversationCount - a[1].conversationCount)) {
  console.log(`${pid.padEnd(18)} | chats=${String(p.conversationCount).padStart(3)} | user=${String(p.directUserMentions).padStart(4)} | art=${String(p.artifactCount).padStart(2)} | dec=${String(p.decisions.length).padStart(2)} | ms=${String(p.milestones.length).padStart(2)} | bug=${String(p.bugs.length).padStart(2)} | todo=${String(p.todos.length).padStart(2)} | ${p.earliestDate}..${p.latestDate}`);
}

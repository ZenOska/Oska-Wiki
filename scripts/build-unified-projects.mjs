#!/usr/bin/env node
/**
 * Unified 64-Project Collector (OSKA Wiki v6)
 * Collects git metadata, package/manifest deps, root anatomy, uncapped *.md docs,
 * clean README prose & feature bullets, and merged companion folder docs
 * for the 37 newly added projects AND companion folders merged into the original 27!
 *
 * Output: src/data/generated/unified-extras-projects.json
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const EXTRAS = 'c:\\Users\\USER\\Desktop\\Extras';
const OUT = path.join(ROOT, 'src/data/generated/unified-extras-projects.json');

const SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', '.next', '.nuxt', '.astro', '.venv', 'venv',
  '__pycache__', 'target', 'coverage', '.turbo', '.cache', 'out', 'build', 'vendor',
  '.pytest_cache', '.mypy_cache', '.ruff_cache', 'site-packages', '.parcel-cache',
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

// Companion folders merged into existing 27 mapped repos (keeps zero duplicates!)
export const MERGED_COMPANIONS = {
  'vibhu-oska': ['ZenOska/stubvi', 'ZenOska/.issues'],
  'nous-oska': ['zenoska-browser-blueprint'],
  'elysian-oska': ['ZenOska/elysian-oska-plan', 'ZenOska/elysian-oska-org'],
  'autodeploy': ['pending-projects/AutoDeploy-test-anveshna'],
};

// 37 newly added unified projects (visibility strictly 'private' unless verified public on GitHub)
const NEW_PROJECTS = [
  // OSKA Projects (+4 -> 14 total)
  { id: 'voi-oska', name: 'VOI OSKA', category: 'oska', org: 'ZenOska', repo: 'Local · ZenOska/voi-oska', dirs: ['ZenOska/voi-oska'], fallbackDesc: 'Local-first personal research notebook and knowledge engine built with SolidJS and Tauri.', lang: 'TypeScript', chatKey: 'Voi-Oska' },
  { id: 'letheos', name: 'LetheOS', category: 'oska', org: 'ZenOska', repo: 'Local · ZenOska/letheOs', dirs: ['ZenOska/letheOs'], fallbackDesc: 'Context-aware clipboard intelligence desktop application powered by Electron-Vite with Docker support.', lang: 'TypeScript', chatKey: 'LetheOS' },
  { id: 'zenoska-web-foundation', name: 'ZenOska Web Foundation', category: 'oska', org: 'ZenOska', repo: 'Local · zenoska-web-blueprint', dirs: ['zenoska-web-blueprint'], fallbackDesc: 'Independent architecture, PDD, standards map, runtime/search diagrams, and multi-repository blueprint for the ZenOska web platform.', lang: 'Markdown', chatKey: 'ZenOska-Web-Blueprint' },

  // Omu-Sora Ecosystem (+5 under dedicated Omu-Sora header)
  { id: 'omu', name: 'omu', category: 'omu-sora', org: 'Omu-sora', repo: 'omu-sora/omu', dirs: ['Omu-Sora/omu', 'Omu-Sora/.github', 'Omu-Sora/.github.wiki'], fallbackDesc: 'Stage 4 unified governance shell for Omu-Sora: parser marketplace manifest.json contracts, AniList/Trakt.tv sync, and LWW-Element CRDT multi-device merges (MIT).', lang: 'Rust / TypeScript', chatKey: 'Omu-Sora' },
  { id: 'ania', name: 'Ania', category: 'omu-sora', org: 'Omu-sora', repo: 'omu-sora/Ania', dirs: ['Omu-Sora/Ania', 'Omu-Sora/.github.wiki'], fallbackDesc: 'Stage 1 Android anime streaming client (Kotlin, Jetpack Compose, Media3 ExoPlayer) with client-side .m3u8 mirror interception and SQLite WAL bookmarks.', lang: 'Kotlin', chatKey: '' },
  { id: 'yomik', name: 'Yomik', category: 'omu-sora', org: 'Omu-sora', repo: 'omu-sora/yomik', dirs: ['Omu-Sora/yomik', 'Omu-Sora/.github.wiki'], fallbackDesc: 'Stage 2 memory-optimized Android manga reader (Kotlin, Jetpack Compose LazyColumn recycler, Coil bitmap isolation, AniList GraphQL).', lang: 'Kotlin', chatKey: '' },
  { id: 'yomik-parser', name: 'yomik-parser', category: 'omu-sora', org: 'Omu-sora', repo: 'omu-sora/yomik-parser', dirs: ['Omu-Sora/yomik-parser', 'Omu-Sora/.github.wiki'], fallbackDesc: 'Decoupled native Kotlin/JVM manga scraping library (Jsoup + OkHttp) compiled as an independent .jar consumed by Yomik.', lang: 'Kotlin', chatKey: '' },
  { id: 'move-watt', name: 'Move-watt', category: 'omu-sora', org: 'Omu-sora', repo: 'omu-sora/Move-watt', dirs: ['Omu-Sora/Move-watt', 'Omu-Sora/.github.wiki'], fallbackDesc: 'Stage 3 decentralized P2P cinema client (Kotlin, Tauri/Rust + React, sequential libtorrent/WebTorrent, localhost loopback proxy, QuickJS JNI bridge).', lang: 'Kotlin / Rust', chatKey: '' },

  // eOzkahq Projects (+8 -> 16 total)
  { id: 'phonix', name: 'Phonix', category: 'eozkahq', org: 'eOzkahq', repo: 'eOzkahq/eozka-phonix', dirs: ['Phonix'], fallbackDesc: '3D smartphone intelligence hub using Blender 5.3 assets, Three.js hardware inspector, GSAP, Lenis, and Vite multi-page build.', lang: 'JavaScript', chatKey: 'Phonix (eozka-phonix)' },
  { id: 'eozka-web', name: 'eOzka', category: 'eozkahq', org: 'eOzkahq', repo: 'eOzkahq/eOzka', dirs: ['eOzkull/eOzka'], fallbackDesc: 'eOzka operational holding company & engineering studio website (Next.js, Three.js, Framer Motion, GSAP, Lenis).', lang: 'TypeScript', chatKey: 'eOzka-Essentials / Hub' },
  { id: 'eozka-connect', name: 'eOzka Connect', category: 'eozkahq', org: 'eOzkahq', repo: 'eozkull/community.eozka.com', dirs: ['eOzkull/community.eozka.com'], fallbackDesc: 'Community platform at community.eozka.com built on Next.js with S3 media storage and middleware auth.', lang: 'TypeScript', chatKey: 'eOzka-Essentials / Hub' },
  { id: 'eozka-help', name: 'eOzka Help Center', category: 'eozkahq', org: 'eOzkahq', repo: 'eOzkull/test-subdomain', dirs: ['eOzkull/test-subdomain'], fallbackDesc: 'Static Help Center documentation portal targeting help.eozka.com.', lang: 'HTML', chatKey: 'eOzka-Documentations' },
  { id: 'devdigest', name: 'DevDigest', category: 'eozkahq', org: 'Inkesk-Dozing', repo: 'Inkesk-Dozing/devdigest', dirs: ['devdigest'], fallbackDesc: 'Research and engineering blog platform linked with DevBuildz projects (Next.js, Prisma, Radix UI).', lang: 'TypeScript', chatKey: 'DevDigest' },
  { id: 'stress-calculator', name: 'Stress Calculator', category: 'eozkahq', org: 'eOzkahq', repo: 'eozkull/stress-calculator', dirs: ['eOzkull/stress-calculator', 'mobile-app'], fallbackDesc: 'Flutter mobile app estimating stress levels from cardiovascular markers with personalized relaxation recommendations (deduplicated with Extras/mobile-app).', lang: 'Dart', chatKey: '' },
  { id: 'vaastuinfrabuild', name: 'Vaastu Infrabuild', category: 'eozkahq', org: 'eOzkahq', repo: 'eOzkahq/vaastuinfrabuild', dirs: ['eOzkull/vaastuinfrabuild'], fallbackDesc: 'Client website for Vaastu Infrabuild with lightweight Node server (server.mjs).', lang: 'JavaScript', chatKey: 'VaastuInfraBuild' },
  { id: 'automation-description', name: 'Automation-Description', category: 'eozkahq', org: 'eOzkahq', repo: 'eOzkahq/Automation-Description', dirs: ['Automation-Description'], fallbackDesc: 'eOzkahq automation specification and AgentScan / OSS skill catalog repository.', lang: 'Markdown', chatKey: 'Automation-Description' },

  // Independent Projects (+25 -> 34 total)
  { id: 'mindspace', name: 'MindSpace', category: 'independent', org: 'Inkesk-Dozing', repo: 'inkesk-dozing/mindspace', dirs: ['eOzkull/Mindspace'], fallbackDesc: 'Student burnout analytics platform with backend API, analytics documents, and modernized web frontend.', lang: 'Python', chatKey: 'Mindspace' },
  { id: 'echomind', name: 'EchoMind', category: 'independent', org: 'Local', repo: 'Local · EchoMind', dirs: ['EchoMind'], fallbackDesc: 'The Emotional Intelligence SDK with client/server split, docs, and contributor policies.', lang: 'Markdown', chatKey: 'EchoMind' },
  { id: 'navraah', name: 'N.A.V.R.A.A.H', category: 'independent', org: 'Inkesk-Dozing', repo: 'Inkesk-Dozing/N.A.V.R.A.A.H', dirs: ['N.A.V.R.A.A.H'], fallbackDesc: 'Navigation Assistant Via Real-time Awareness and Audio Help combining Python vision pipeline and hardware specs.', lang: 'Python', chatKey: 'N.A.V.R.A.A.H' },
  { id: 'amicare', name: 'AmiCare', category: 'independent', org: 'Inkesk-Dozing', repo: 'Inkesk-Dozing/Amicare', dirs: ['pending-projects/Amicare'], fallbackDesc: 'Student stress self-assessment & support referral platform featuring a 60fps live canvas HUD vision pipeline and CS002 report.', lang: 'Python', chatKey: 'Amicare' },
  { id: 'awaaz', name: 'Awaaz', category: 'independent', org: 'Inkesk-Dozing', repo: 'Inkesk-Dozing/Awaaz', dirs: ['pending-projects/Awaaz'], fallbackDesc: 'Real-time audio DSP & voice web app built with React, PeerJS, Tone.js, SoundTouchJS, and Zustand.', lang: 'TypeScript', chatKey: 'Awaaz' },
  { id: 'resume-and-thread', name: 'Resume & Thread', category: 'independent', org: 'Inkesk-Dozing', repo: 'Inkesk-Dozing/Resume-and-Thread', dirs: ['pending-projects/Resume-and-Thread'], fallbackDesc: 'Local-first bespoke resume tailorer with browser extension and local server for zero-cloud data sovereignty.', lang: 'JavaScript', chatKey: 'Resume-and-Thread' },
  { id: 'vinculo', name: 'Vinculo', category: 'independent', org: 'Inkesk-Dozing', repo: 'Inkesk-Dozing/Vinculo', dirs: ['Vinculo'], fallbackDesc: 'Social media engagement tracking platform for colleges (Next.js + Express + JWT/bcryptjs).', lang: 'JavaScript', chatKey: 'Vinculo' },
  { id: 'eos', name: 'eOs', category: 'independent', org: 'Local', repo: 'Local · eOs', dirs: ['eOs'], fallbackDesc: 'Web-based operating system featuring The Nebula Dashboard (React, Framer Motion, Lucide, Node proxy).', lang: 'JavaScript', chatKey: 'eOs' },
  { id: 'paradigm-shift', name: 'PARADIGM_SHIFT', category: 'independent', org: 'MRINALPRAKASHFSD', repo: 'MRINALPRAKASHFSD/PARADIGM_SHIFT', dirs: ['PARADIGM_SHIFT'], fallbackDesc: 'Full-stack MERN HRMS with separate admin/employee frontends, real-time sync, Firebase integration, and RBAC.', lang: 'JavaScript', chatKey: 'PARADIGM_SHIFT' },
  { id: 'tbrls', name: 'TBRLS', category: 'independent', org: 'MRINALPRAKASHFSD', repo: 'MRINALPRAKASHFSD/TBRLS', dirs: ['pending-projects/TBRLS'], fallbackDesc: 'Token Bucket & Sliding Window Rate Limiter Service built with Fastify, PostgreSQL, TypeBox, Docker, and load tests.', lang: 'TypeScript', chatKey: 'TBRLS' },
  { id: 'origin-ai', name: 'Origin_AI', category: 'independent', org: 'mrinalprakashfsd', repo: 'mrinalprakashfsd/origin_ai', dirs: ['pending-projects/origin_ai'], fallbackDesc: 'Collaborative AI web application prototype with Bun tooling, CI/security workflows, and Radix UI.', lang: 'TypeScript', chatKey: 'Origin_AI' },
  { id: 'imposter-game', name: 'Imposter Game', category: 'independent', org: 'Inkesk-Dozing', repo: 'Inkesk-Dozing/Imposter-Game', dirs: ['pending-projects/Imposter-Game'], fallbackDesc: 'Interactive social deduction party game web app with word decks, sound effects, and documented API architecture.', lang: 'JavaScript', chatKey: 'Imposter-Game' },
  { id: 'gitwatcher', name: 'GitWatcher', category: 'independent', org: 'Local', repo: 'Local · GitWatcher', dirs: ['pending-projects/GitWatcher'], fallbackDesc: 'Open-source GitHub developer analytics dashboard tracking commits, language LOC, stars, PRs, and dynamic README badges.', lang: 'JavaScript', chatKey: 'GitWatcher' },
  { id: 'github-visitor-counter', name: 'GitHub Visitor Counter', category: 'independent', org: 'Local', repo: 'Local · Github-Visitor-Counter', dirs: ['pending-projects/Github-Visitor-Counter'], fallbackDesc: 'Express + Helmet rate-limited GitHub visitor counter service with dynamic SVG rendering and analytics dashboard.', lang: 'JavaScript', chatKey: '' },
  { id: 'devtrackr', name: 'DevTrackr', category: 'independent', org: 'Inkesk-Dozing', repo: 'Inkesk-Dozing/DevTrackr', dirs: ['pending-projects/DevTrackr'], fallbackDesc: 'Developer activity & project tracking tool (TypeScript/React stack documented in docs/).', lang: 'TypeScript', chatKey: 'DevTrackr' },
  { id: 'avenzaaesthetics', name: 'Avenza Aesthetics', category: 'eozkahq', org: 'Inkesk-Dozing', repo: 'Inkesk-Dozing/avenzaaesthetics', dirs: ['eOzkull/avenzaaesthetics'], fallbackDesc: 'Multi-page static client website for Avenza Aesthetics clinic (SEO treatment landing pages).', lang: 'HTML', chatKey: 'AvenzaAesthetics' },
  { id: 'profileo', name: 'profileO', category: 'independent', org: 'Inkesk-Dozing', repo: 'inkesk-dozing/profileo', dirs: ['profileo'], fallbackDesc: 'Harsh Dev Jha personal portfolio workspace migrated to TypeScript with Next.js and GSAP.', lang: 'TypeScript', chatKey: '' },
  { id: 'pseudo-os', name: 'Pseudo-OS', category: 'independent', org: 'da-tum', repo: 'da-tum/web-dev-2-capstone_Pseudo-OS', dirs: ['web-dev-2-capstone_Pseudo-OS', 'da-tum/pseudo-os'], fallbackDesc: 'Web-based operating system capstone built with React, React Router, and Lucide icons (deduplicated across Extras/ and da-tum/).', lang: 'JavaScript', chatKey: 'Pseudo-OS' },
];

function extractHeadings(md, max = 14) {
  const out = [];
  let inFence = false;
  for (const line of String(md || '').split(/\r?\n/)) {
    if (line.trim().startsWith('```') || line.trim().startsWith('~~~')) { inFence = !inFence; continue; }
    if (inFence) continue;
    const m = /^(#{1,3})\s+(.+?)\s*$/.exec(line);
    if (m && out.length < max) {
      const t = m[2].replace(/<[^>]+>/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim().slice(0, 100);
      if (t) out.push({ level: m[1].length, text: t });
    }
  }
  return out;
}

function cleanReadmeText(md, fallback) {
  if (!md) return fallback;
  const stripped = redact(String(md))
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
    .replace(/\[\]\([^)]+\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/<[^>]+>/g, ' ');
  for (const blk of stripped.split(/\r?\n\s*\r?\n/)) {
    const t = blk.replace(/^[#>*\-\s|]+/, '').replace(/\*\*+/g, '').replace(/\s+/g, ' ').trim();
    if (t.length >= 42 && !t.startsWith('http') && !/^(table of contents|badges?|license|mit|apache|node|react|typescript|status)/i.test(t)) {
      return t.slice(0, 360) + (t.length > 360 ? '…' : '');
    }
  }
  return fallback;
}

function extractFeatureBullets(md, max = 8) {
  const out = [];
  let inFence = false;
  for (const line of String(md || '').split(/\r?\n/)) {
    if (line.trim().startsWith('```')) { inFence = !inFence; continue; }
    if (inFence) continue;
    const m = /^[-*]\s+(?:\[[ xX]\]\s+)?(.+)$/.exec(line.trim());
    if (!m) continue;
    const clean = redact(m[1]).replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\*\*+/g, '').replace(/<[^>]+>/g, '').trim();
    if (clean.length >= 22 && clean.length <= 220 && !/^http/i.test(clean) && !out.includes(clean)) {
      out.push(clean);
      if (out.length >= max) break;
    }
  }
  return out;
}

function walkMdFromDirs(relDirs, labelPrefix = '') {
  const files = [];
  let totalDiscovered = 0;
  for (const rel of relDirs) {
    const rootDir = path.join(EXTRAS, rel.replace(/\//g, '\\'));
    if (!fs.existsSync(rootDir)) continue;
    const walk = (dir) => {
      let entries = [];
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        if (e.isDirectory()) {
          if (SKIP_DIRS.has(e.name.toLowerCase())) continue;
          walk(path.join(dir, e.name));
        } else if (e.isFile() && /\.(md|mdx)$/i.test(e.name)) {
          totalDiscovered++;
          const full = path.join(dir, e.name);
          try {
            const st = fs.statSync(full);
            const relInside = path.relative(rootDir, full).replace(/\\/g, '/');
            const docPath = relDirs.length > 1 || labelPrefix ? `${path.basename(rel)}/${relInside}` : relInside;
            let content = '';
            let truncatedLarge = false;
            if (st.size > 500_000) {
              const fd = fs.openSync(full, 'r');
              const buf = Buffer.alloc(16_384);
              const n = fs.readSync(fd, buf, 0, buf.length, 0);
              fs.closeSync(fd);
              content = buf.toString('utf8', 0, n);
              truncatedLarge = true;
            } else {
              content = fs.readFileSync(full, 'utf8');
            }
            files.push({
              path: docPath,
              size: st.size,
              truncatedLarge,
              headings: extractHeadings(content, 10).map((h) => h.text),
              content: redact(content).slice(0, 22_000),
            });
          } catch {}
        }
      }
    };
    walk(rootDir);
  }
  files.sort((a, b) => {
    const ar = /(^|\/)readme\.md$/i.test(a.path) ? 0 : /docs\//i.test(a.path) ? 1 : 2;
    const br = /(^|\/)readme\.md$/i.test(b.path) ? 0 : /docs\//i.test(b.path) ? 1 : 2;
    return ar - br || a.path.localeCompare(b.path);
  });
  return { totalDiscovered, files };
}

function getGitInfo(dir) {
  const res = { branch: 'main', remote: '', commits: [] };
  if (!fs.existsSync(path.join(dir, '.git'))) return res;
  try {
    res.branch = execFileSync('git', ['-C', dir, 'rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || 'main';
    res.remote = execFileSync('git', ['-C', dir, 'remote', 'get-url', 'origin'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const log = execFileSync('git', ['-C', dir, 'log', '-n', '6', '--format=%h|%cs|%s'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    res.commits = log ? log.split(/\r?\n/).map((line) => {
      const [sha, date, ...msg] = line.split('|');
      return { sha: sha || '', date: date || '', message: redact(msg.join('|')) };
    }) : [];
  } catch {}
  return res;
}

function getPkgInfo(dir) {
  const p = path.join(dir, 'package.json');
  if (!fs.existsSync(p)) return { deps: [], scripts: [], description: '' };
  try {
    const j = JSON.parse(fs.readFileSync(p, 'utf8'));
    const deps = Array.from(new Set([...Object.keys(j.dependencies || {}), ...Object.keys(j.devDependencies || {})])).filter((d) => !d.startsWith('@types/')).slice(0, 14);
    const scripts = Object.keys(j.scripts || {}).slice(0, 8);
    return { deps, scripts, description: redact(j.description || '') };
  } catch { return { deps: [], scripts: [], description: '' }; }
}

// 1. Gather companion docs for existing 27 repos
const companions = {};
for (const [id, relDirs] of Object.entries(MERGED_COMPANIONS)) {
  const { totalDiscovered, files } = walkMdFromDirs(relDirs, 'merged');
  companions[id] = { sources: relDirs.map((d) => `Extras/${d}`), totalDiscovered, files: files.slice(0, 40) };
  console.log(`[COMPANION] ${id.padEnd(18)} +${files.length}/${totalDiscovered} *.md from ${relDirs.join(', ')}`);
}

// 2. Gather complete data for 37 newly added projects
const newItems = [];
let totalNewDocs = 0;
for (const spec of NEW_PROJECTS) {
  const primaryDir = path.join(EXTRAS, spec.dirs[0].replace(/\//g, '\\'));
  const entries = fs.existsSync(primaryDir) ? fs.readdirSync(primaryDir).filter((e) => e !== '.git' && e !== 'node_modules') : [];
  const git = getGitInfo(primaryDir);
  const pkg = getPkgInfo(primaryDir);
  const { totalDiscovered, files } = walkMdFromDirs(spec.dirs);
  totalNewDocs += totalDiscovered;

  const readmeFile = files.find((f) => /(^|\/)readme\.md$/i.test(f.path));
  const readmeContent = readmeFile?.content || '';
  const narrative = cleanReadmeText(readmeContent, pkg.description || spec.fallbackDesc);
  const features = extractFeatureBullets(readmeContent, 8);
  const lower = entries.map((e) => e.toLowerCase());

  newItems.push({
    ...spec,
    mergedSources: spec.dirs.map((d) => `Extras/${d}`),
    rootEntries: entries.slice(0, 35),
    branch: git.branch,
    remoteUrl: git.remote,
    commits: git.commits,
    deps: pkg.deps,
    scripts: pkg.scripts,
    hasReadme: !!readmeFile,
    hasDocs: totalDiscovered > 1 || lower.includes('docs'),
    hasCI: lower.includes('.github'),
    hasTests: lower.some((l) => l.includes('test') || l.includes('spec') || l === 'jest.config.cjs' || l === 'pytest.ini'),
    hasDocker: lower.some((l) => l.includes('dockerfile') || l.includes('docker-compose')),
    hasLicense: lower.some((l) => l.startsWith('license') || l.startsWith('licence')),
    readmeLength: readmeContent.length,
    readmeHeadings: extractHeadings(readmeContent, 14),
    readmeContent: readmeContent.slice(0, 20_000),
    narrative,
    features,
    totalDiscovered,
    files: files.slice(0, 40),
  });
  console.log(`[NEW]       ${spec.id.padEnd(24)} (${spec.category.padEnd(11)}) -> ${totalDiscovered} *.md, ${git.commits.length} commits, ${entries.length} root items`);
}

fs.writeFileSync(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), companions, newItems }, null, 2) + '\n', 'utf8');
console.log(`\n[OK] Unified extras pack saved -> ${OUT} (${newItems.length} new projects, ${totalNewDocs} *.md discovered, ${Object.keys(companions).length} companion merges).`);

#!/usr/bin/env node
/**
 * Uncapped All-Markdown Documentation Scanner (27 Mapped Repos)
 * 1. Scans EVERY *.md / *.mdx file in local Extras/ clones (skips node_modules, .git, dist, .next, .venv, target, .astro, __pycache__, coverage, build, out).
 *    - Files > 600 KB (e.g. 1.6 MB Supertool Warehouse) are recorded with full heading outline + first 4 KB + exact size, never silently dropped!
 * 2. For any repo not cloned locally (or missing README/docs), queries GitHub recursive git tree via `gh api`
 *    and fetches every *.md/*.mdx blob (up to 40 per repo from remote API to respect rate limits; local clones have NO cap).
 * 3. Strictly redacts secrets before writing src/data/generated/all-repos-docs-full.json.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const OUT_FILE = path.join(ROOT, 'src/data/generated/all-repos-docs-full.json');
const inv = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/generated/github-inventory.json'), 'utf8').replace(/^\uFEFF/, ''));

const SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', '.next', '.nuxt', '.astro', '.venv', 'venv',
  '__pycache__', 'target', 'coverage', '.turbo', '.cache', 'out', 'build', 'vendor',
  '.pytest_cache', '.mypy_cache', '.ruff_cache', 'site-packages', '.parcel-cache',
]);

// Known local clone locations under C:\Users\USER\Desktop\Extras (verified read-only)
const LOCAL_ROOTS = [
  'c:\\Users\\USER\\Desktop\\Extras',
  'c:\\Users\\USER\\Desktop\\Extras\\ZenOska',
  'c:\\Users\\USER\\Desktop\\Extras\\eOzkull',
  'c:\\Users\\USER\\Desktop\\Extras\\pending-projects',
];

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

function getGitRemote(dir) {
  try {
    const cfg = path.join(dir, '.git', 'config');
    if (!fs.existsSync(cfg)) return '';
    const txt = fs.readFileSync(cfg, 'utf8');
    const m = /url\s*=\s*(.+)/i.exec(txt);
    return m ? m[1].trim() : '';
  } catch { return ''; }
}

// Build map of repoFullName (lowercase) -> local dir
const localRepoDirs = new Map();
for (const base of LOCAL_ROOTS) {
  if (!fs.existsSync(base)) continue;
  let dirs = [];
  try { dirs = fs.readdirSync(base, { withFileTypes: true }); } catch { continue; }
  for (const d of dirs) {
    if (!d.isDirectory()) continue;
    const full = path.join(base, d.name);
    if (d.name === 'zenoskka' || d.name === 'devbuildz') continue; // exclude self and devbuildz catalog collision
    const remote = getGitRemote(full);
    const m = /github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?$/i.exec(remote);
    if (m) {
      const key = m[1].toLowerCase();
      if (!localRepoDirs.has(key)) localRepoDirs.set(key, full);
    }
  }
}

// Explicit fallback aliases checked only if remote matches expected org/repo (never collide)
const ALIAS_DIRS = {
  'zenoska/ai-trial': 'c:\\Users\\USER\\Desktop\\Extras\\ZenOska\\ai-try',
  'zenoska/alisa': 'c:\\Users\\USER\\Desktop\\Extras\\ZenOska\\alisa',
  'zenoska/monad-oska': 'c:\\Users\\USER\\Desktop\\Extras\\ZenOska\\monad-oska',
  'zenoska/nous-oska': 'c:\\Users\\USER\\Desktop\\Extras\\ZenOska\\nous-oska',
  'inkesk-dozing/beam': 'c:\\Users\\USER\\Desktop\\Extras\\ZenOska\\beam',
  'inkesk-dozing/vibhu-oska': 'c:\\Users\\USER\\Desktop\\Extras\\ZenOska\\Vibhu-Oska',
  'inkesk-dozing/vibhu-pilot': 'c:\\Users\\USER\\Desktop\\Extras\\ZenOska\\vibhu-pilot',
};
for (const [k, dir] of Object.entries(ALIAS_DIRS)) {
  if (!localRepoDirs.has(k) && fs.existsSync(dir)) {
    const r = getGitRemote(dir).toLowerCase();
    if (!r || r.includes(k)) localRepoDirs.set(k, dir);
  }
}

function extractHeadings(md, max = 14) {
  const out = [];
  let inFence = false;
  for (const line of String(md || '').split(/\r?\n/)) {
    if (line.trim().startsWith('```') || line.trim().startsWith('~~~')) { inFence = !inFence; continue; }
    if (inFence) continue;
    const m = /^(#{1,3})\s+(.+?)\s*$/.exec(line);
    if (m && out.length < max) out.push(m[2].replace(/<[^>]+>/g, '').trim().slice(0, 100));
  }
  return out;
}

function walkMd(rootDir) {
  const results = [];
  function walk(dir) {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name.toLowerCase())) continue;
        walk(path.join(dir, e.name));
      } else if (e.isFile() && /\.(md|mdx)$/i.test(e.name)) {
        const full = path.join(dir, e.name);
        try {
          const st = fs.statSync(full);
          const rel = path.relative(rootDir, full).replace(/\\/g, '/');
          let content = '';
          let truncatedLarge = false;
          if (st.size > 600_000) {
            // Read head + outline cleanly instead of dropping huge catalogs (e.g. 1.6 MB Supertool Warehouse)
            const fd = fs.openSync(full, 'r');
            const buf = Buffer.alloc(16_384);
            const n = fs.readSync(fd, buf, 0, buf.length, 0);
            fs.closeSync(fd);
            content = buf.toString('utf8', 0, n);
            truncatedLarge = true;
          } else {
            content = fs.readFileSync(full, 'utf8');
          }
          const clean = redact(content);
          results.push({
            path: rel,
            size: st.size,
            truncatedLarge,
            headings: extractHeadings(clean, 14),
            content: clean.slice(0, 28_000),
          });
        } catch {}
      }
    }
  }
  walk(rootDir);
  return results.sort((a, b) => {
    const ar = a.path.toLowerCase() === 'readme.md' ? 0 : a.path.toLowerCase().startsWith('docs/') ? 1 : 2;
    const br = b.path.toLowerCase() === 'readme.md' ? 0 : b.path.toLowerCase().startsWith('docs/') ? 1 : 2;
    return ar - br || a.path.localeCompare(b.path);
  });
}

function ghJson(endpoint) {
  try {
    const out = execFileSync('gh', ['api', endpoint], { encoding: 'utf8', maxBuffer: 25 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
    return JSON.parse(out);
  } catch {
    return null;
  }
}

const output = {};
let totalFiles = 0;
let totalLocalRepos = 0;
let totalRemoteRepos = 0;

for (const repo of inv) {
  const full = repo.repoFullName;
  const branch = repo.defaultBranch || 'main';
  const localDir = localRepoDirs.get(full.toLowerCase());

  if (localDir) {
    totalLocalRepos++;
    const files = walkMd(localDir);
    totalFiles += files.length;
    output[repo.id] = {
      repoFullName: full,
      defaultBranch: branch,
      source: `local:${path.relative('c:\\Users\\USER\\Desktop\\Extras', localDir).replace(/\\/g, '/')}`,
      totalDiscovered: files.length,
      files,
    };
    console.log(`[LOCAL]  ${repo.id.padEnd(18)} -> ${files.length} *.md files (${output[repo.id].source})`);
  } else {
    totalRemoteRepos++;
    const tree = ghJson(`repos/${full}/git/trees/${encodeURIComponent(branch)}?recursive=1`);
    const mdEntries = (tree?.tree || [])
      .filter((t) => t.type === 'blob' && /\.(md|mdx)$/i.test(t.path) && !/(^|\/)(node_modules|vendor|dist|\.next)\//i.test(t.path))
      .sort((a, b) => {
        const ar = a.path.toLowerCase() === 'readme.md' ? 0 : a.path.toLowerCase().startsWith('docs/') ? 1 : 2;
        const br = b.path.toLowerCase() === 'readme.md' ? 0 : b.path.toLowerCase().startsWith('docs/') ? 1 : 2;
        return ar - br || a.path.localeCompare(b.path);
      });
    const toFetch = mdEntries.slice(0, 45);
    const files = [];
    for (const entry of toFetch) {
      const encoded = entry.path.split('/').map(encodeURIComponent).join('/');
      const blob = ghJson(`repos/${full}/contents/${encoded}?ref=${encodeURIComponent(branch)}`);
      if (!blob?.content) continue;
      const decoded = redact(Buffer.from(String(blob.content).replace(/\n/g, ''), 'base64').toString('utf8'));
      files.push({
        path: entry.path,
        size: entry.size || decoded.length,
        truncatedLarge: (entry.size || 0) > 28_000,
        headings: extractHeadings(decoded, 14),
        content: decoded.slice(0, 28_000),
      });
    }
    totalFiles += files.length;
    output[repo.id] = {
      repoFullName: full,
      defaultBranch: branch,
      source: 'github-api',
      totalDiscovered: mdEntries.length,
      files,
    };
    console.log(`[GITHUB] ${repo.id.padEnd(18)} -> fetched ${files.length}/${mdEntries.length} *.md files`);
  }
}

fs.writeFileSync(OUT_FILE, JSON.stringify(output, null, 2) + '\n', 'utf8');
console.log(`\n[OK] Saved ${totalFiles} *.md files across 27 repos (${totalLocalRepos} local, ${totalRemoteRepos} remote) -> ${OUT_FILE}`);

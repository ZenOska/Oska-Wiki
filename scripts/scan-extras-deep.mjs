#!/usr/bin/env node
/**
 * Deep 2-Level Extras/ Folder Inventory (read-only)
 * Scans C:\Users\USER\Desktop\Extras and key container directories
 * (ZenOska, eOzkull, pending-projects, da-tum, .project-study, .ai-use)
 * to classify real projects vs. docs/notes/study folders vs. mapped repos vs. excluded collisions.
 */
import fs from 'node:fs';
import path from 'node:path';

const EXTRAS = 'c:\\Users\\USER\\Desktop\\Extras';
const OUT = path.join(process.cwd(), 'src/data/generated/extras-deep-inventory.json');
const inv = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'src/data/generated/github-inventory.json'), 'utf8').replace(/^\uFEFF/, ''));
const mappedRepos = new Set(inv.map((r) => r.repoFullName.toLowerCase()));
const mappedNames = new Set(inv.map((r) => r.name.toLowerCase()));

const CONTAINERS = ['ZenOska', 'eOzkull', 'pending-projects', 'da-tum', '.project-study'];

function getRemote(dir) {
  try {
    const cfg = path.join(dir, '.git', 'config');
    if (!fs.existsSync(cfg)) return '';
    const m = /url\s*=\s*(.+)/i.exec(fs.readFileSync(cfg, 'utf8'));
    return m ? m[1].trim() : '';
  } catch { return ''; }
}

function detectStack(entries) {
  const s = new Set(entries.map((e) => e.toLowerCase()));
  const out = [];
  if (s.has('package.json')) out.push('Node/JS/TS');
  if (s.has('pyproject.toml') || s.has('requirements.txt')) out.push('Python');
  if (s.has('go.mod')) out.push('Go');
  if (s.has('cargo.toml')) out.push('Rust');
  if (s.has('pom.xml') || s.has('build.gradle')) out.push('Java');
  if (s.has('pubspec.yaml')) out.push('Flutter/Dart');
  if (s.has('dockerfile') || s.has('docker-compose.yml')) out.push('Docker');
  if (out.length === 0 && entries.some((e) => e.toLowerCase().endsWith('.md'))) out.push('Docs/Markdown');
  return out.join(', ') || 'Unknown';
}

function readReadmeSummary(dir, entries) {
  const name = entries.find((e) => /^readme\.md$/i.test(e));
  if (!name) return '';
  try {
    const txt = fs.readFileSync(path.join(dir, name), 'utf8').slice(0, 1500);
    const stripped = txt.replace(/<!--[\s\S]*?-->/g, '').replace(/```[\s\S]*?```/g, '').replace(/!\[[^\]]*\]\([^)]+\)/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
    for (const block of stripped.split(/\r?\n\s*\r?\n/)) {
      const clean = block.replace(/^[#>*\-\s]+/, '').replace(/\s+/g, ' ').trim();
      if (clean.length >= 30 && !clean.startsWith('http')) return clean.slice(0, 180);
    }
  } catch {}
  return '';
}

function inspectDir(dir, relLocation) {
  let entries = [];
  try { entries = fs.readdirSync(dir); } catch (e) {
    return { name: path.basename(dir), location: relLocation, readable: false, error: e.code || 'EPERM', classification: 'unreadable' };
  }
  const remote = getRemote(dir);
  const ghMatch = /github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?$/i.exec(remote);
  const repoSlug = ghMatch ? ghMatch[1] : '';
  const lowerBase = path.basename(dir).toLowerCase();

  let classification = 'unlisted-candidate';
  if (lowerBase === 'zenoskka') classification = 'self-wiki';
  else if (lowerBase === 'devbuildz' || repoSlug.toLowerCase() === 'inkesk-dozing/devbuildz') classification = 'excluded-collision';
  else if ((repoSlug && mappedRepos.has(repoSlug.toLowerCase())) || (['ai-try'].includes(lowerBase) && relLocation.startsWith('ZenOska/'))) classification = 'mapped';
  else if (CONTAINERS.includes(path.basename(dir)) && !relLocation.includes('/')) classification = 'container';
  else if (['new folder', 'backup', 'ppt', 'important_documents', 'college-notes', 'leetcode-sums', 'tests', 'to-think', 'external'].includes(lowerBase)) classification = 'notes-or-misc';

  const hasGit = entries.includes('.git');
  const hasReadme = entries.some((e) => /^readme\.md$/i.test(e));
  const stack = detectStack(entries);
  const summary = readReadmeSummary(dir, entries);
  const kind = hasGit || (stack !== 'Unknown' && stack !== 'Docs/Markdown') ? 'project' : 'folder/docs';

  return {
    name: path.basename(dir),
    location: relLocation,
    readable: true,
    classification,
    kind,
    hasGit,
    hasReadme,
    entryCount: entries.length,
    stack,
    remote: repoSlug || (remote ? remote.slice(0, 80) : 'Local only'),
    summary,
  };
}

const top = [];
const nested = [];
const unreadable = [];

for (const d of fs.readdirSync(EXTRAS, { withFileTypes: true })) {
  if (!d.isDirectory()) continue;
  const full = path.join(EXTRAS, d.name);
  const rec = inspectDir(full, `Extras/${d.name}`);
  top.push(rec);
  if (!rec.readable) unreadable.push(rec.location);

  if (CONTAINERS.includes(d.name) && rec.readable) {
    let subs = [];
    try { subs = fs.readdirSync(full, { withFileTypes: true }); } catch { continue; }
    for (const s of subs) {
      if (!s.isDirectory()) continue;
      const sRec = inspectDir(path.join(full, s.name), `Extras/${d.name}/${s.name}`);
      nested.push(sRec);
      if (!sRec.readable) unreadable.push(sRec.location);
    }
  }
}

const summary = {
  scannedAt: new Date().toISOString(),
  topLevelTotal: top.length,
  nestedTotal: nested.length,
  unlistedTopLevel: top.filter((x) => x.readable && x.classification === 'unlisted-candidate').length,
  unlistedNested: nested.filter((x) => x.readable && x.classification === 'unlisted-candidate').length,
  mappedLocal: [...top, ...nested].filter((x) => x.classification === 'mapped').length,
  excludedCollisions: [...top, ...nested].filter((x) => x.classification === 'excluded-collision').length,
  unreadableCount: unreadable.length,
  unreadablePaths: unreadable,
};

fs.writeFileSync(OUT, JSON.stringify({ summary, top, nested }, null, 2) + '\n', 'utf8');
console.log('[OK] Deep Extras scan complete:', JSON.stringify(summary, null, 2));

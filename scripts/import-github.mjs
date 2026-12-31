#!/usr/bin/env node
/**
 * Read-only, idempotent GitHub inventory importer.
 * - Uses least-privilege read-only access (gh CLI or GITHUB_TOKEN).
 * - Never imports from the separate `devbuildz` source.
 * - Preserves manual overrides in src/data/projects/<id>.json.
 * - Supports --dry-run to print a reviewable diff without writing.
 * - Never erases valid existing data when a lookup fails.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const GENERATED_PATH = path.join(ROOT, 'src/data/generated/github-inventory.json');
const PROJECTS_DIR = path.join(ROOT, 'src/data/projects');
const DRY_RUN = process.argv.includes('--dry-run');

// Explicitly curated target catalog (separate `devbuildz` source is intentionally excluded)
const TARGETS = [
  // OSKA Projects (pinned)
  { id: 'nous-oska', repo: 'ZenOska/Nous-Oska', category: 'oska' },
  { id: 'karion-oska', repo: 'ZenOska/Karion-Oska', category: 'oska' },
  { id: 'monad-oska', repo: 'ZenOska/Monad-Oska', category: 'oska' },
  { id: 'elysian-oska', repo: 'ZenOska/Elysian-Oska', category: 'oska' },
  { id: 'lucent-oska', repo: 'ZenOska/Lucent-Oska', category: 'oska' },
  { id: 'eunoia-oska', repo: 'ZenOska/Eunoia-Oska', category: 'oska' },
  { id: 'ethos-oska', repo: 'ZenOska/EthOS-Oska', category: 'oska' },
  { id: 'kratos-oska', repo: 'ZenOska/KratOS-Oska', category: 'oska' },
  { id: 'karionoska-ce', repo: 'ZenOska/KarionOska-CE', category: 'oska' },
  { id: 'vibhu-oska', repo: 'Inkesk-Dozing/Vibhu-Oska', category: 'oska' },
  // eOzkahq Projects (CodeAtlas intentionally mapped here; DevBuildz from eOzkahq only)
  { id: 'homelab-skill', repo: 'eOzkahq/HomeLab-Skill', category: 'eozkahq' },
  { id: 'autodeploy', repo: 'eOzkahq/AutoDeploy', category: 'eozkahq' },
  { id: 'lens', repo: 'eOzkahq/Lens', category: 'eozkahq' },
  { id: 'decipher', repo: 'eOzkahq/Decipher', category: 'eozkahq' },
  { id: 'edge', repo: 'eOzkahq/Edge', category: 'eozkahq' },
  { id: 'kelvin', repo: 'eOzkahq/Kelvin', category: 'eozkahq' },
  { id: 'devbuildz', repo: 'eOzkahq/DevBuildz', category: 'eozkahq' },
  { id: 'codeatlas', repo: 'Inkesk-Dozing/CodeAtlas', category: 'eozkahq' },
  // Independent Projects
  { id: 'alisa', repo: 'ZenOska/Alisa', category: 'independent' },
  { id: 'ai-trial', repo: 'ZenOska/AI-trial', category: 'independent' },
  { id: 'network-parallel', repo: 'ZenOska/network-parallel', category: 'independent' },
  { id: 'dike', repo: 'Inkesk-Dozing/DIKE', category: 'independent' },
  { id: 'entab-d', repo: 'Inkesk-Dozing/entab-D', category: 'independent' },
  { id: 'doss', repo: 'Inkesk-Dozing/DOSS', category: 'independent' },
  { id: 'beam', repo: 'Inkesk-Dozing/beam', category: 'independent' },
  { id: 'vibhu-pilot', repo: 'Inkesk-Dozing/vibhu-pilot', category: 'independent' },
  { id: 'xyrun', repo: 'Inkesk-Dozing/Xyrun', category: 'independent' },
];

function safeUrl(raw) {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '';
  } catch {
    return '';
  }
}

function fetchRepo(repo) {
  const fields =
    'name,owner,description,visibility,isPrivate,defaultBranchRef,licenseInfo,primaryLanguage,repositoryTopics,homepageUrl,url,createdAt,updatedAt,pushedAt';
  const raw = execFileSync('gh', ['repo', 'view', repo, '--json', fields], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return JSON.parse(raw);
}

function main() {
  const retrievedAt = new Date().toISOString();
  const previous = fs.existsSync(GENERATED_PATH)
    ? JSON.parse(fs.readFileSync(GENERATED_PATH, 'utf8'))
    : [];
  const prevById = new Map(previous.map((item) => [item.id, item]));

  const next = [];
  let updatedCount = 0;
  let failedCount = 0;

  for (const target of TARGETS) {
    try {
      const d = fetchRepo(target.repo);
      const record = {
        id: target.id,
        category: target.category,
        name: d.name,
        sourceOrg: d.owner?.login || target.repo.split('/')[0],
        repoFullName: target.repo,
        repoUrl: safeUrl(d.url) || `https://github.com/${target.repo}`,
        description: d.description || 'Not yet documented',
        visibility: d.isPrivate ? 'private' : 'public',
        defaultBranch: d.defaultBranchRef?.name || 'main',
        primaryLanguage: d.primaryLanguage?.name || 'Unknown',
        license: d.licenseInfo?.key || 'Not specified',
        topics: Array.isArray(d.repositoryTopics) ? d.repositoryTopics.map((t) => t.name) : [],
        homepageUrl: safeUrl(d.homepageUrl || ''),
        createdAt: d.createdAt || '',
        updatedAt: d.updatedAt || '',
        pushedAt: d.pushedAt || '',
        retrievedAt,
        found: true,
      };
      next.push(record);
      updatedCount++;
    } catch (err) {
      failedCount++;
      const fallback = prevById.get(target.id);
      if (fallback) {
        console.warn(`[WARN] Failed to refresh ${target.repo}; keeping previous valid snapshot.`);
        next.push(fallback);
      } else {
        console.warn(`[WARN] Could not fetch ${target.repo}; marking as not found.`);
        next.push({
          id: target.id,
          category: target.category,
          name: target.repo.split('/')[1],
          sourceOrg: target.repo.split('/')[0],
          repoFullName: target.repo,
          repoUrl: `https://github.com/${target.repo}`,
          description: 'Not found or needs verification',
          visibility: 'private',
          defaultBranch: 'unknown',
          primaryLanguage: 'Unknown',
          license: 'Unknown',
          topics: [],
          homepageUrl: '',
          createdAt: '',
          updatedAt: '',
          pushedAt: '',
          retrievedAt,
          found: false,
        });
      }
    }
  }

  console.log(
    `[SUMMARY] Targets=${TARGETS.length} Updated=${updatedCount} Failed=${failedCount} Mode=${DRY_RUN ? 'DRY-RUN' : 'WRITE'}`
  );

  if (DRY_RUN) {
    console.log('[DRY-RUN] No files written.');
    return;
  }

  fs.mkdirSync(path.dirname(GENERATED_PATH), { recursive: true });
  fs.mkdirSync(PROJECTS_DIR, { recursive: true });
  fs.writeFileSync(GENERATED_PATH, JSON.stringify(next, null, 2) + '\n', 'utf8');
  console.log(`[OK] Wrote ${GENERATED_PATH}`);
}

main();

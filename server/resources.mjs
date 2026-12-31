/**
 * OSKA Wiki Advanced Resources Library Store (zero external deps, Node 22)
 * Supports editable Categories (Skills, Research Papers & Refs, Tools & Repos,
 * Specs & Guides, Datasets & Media, + custom), sub-Groups, paper citation metadata
 * (authors/year/venue), copyable usage notes, and cross-connections to OSKA Projects,
 * Pages/Notes, and other Resources.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ALLOWED_ICONS = new Set(['star', 'layers', 'folder', 'play', 'box', 'flask', 'shield', 'bookmark']);
const ALLOWED_COLORS = new Set(['blue', 'purple', 'green', 'amber', 'red', 'gray']);
const ALLOWED_KINDS = new Set(['skill', 'repo', 'spec', 'paper', 'design', 'dataset', 'demo', 'link']);

export const DEFAULT_RESOURCE_CATEGORIES = [
  { id: 'skills', name: 'Skills', description: 'Agent skills, UI/UX craft, security workflows, and prompts.', icon: 'star', color: 'purple' },
  { id: 'papers', name: 'Research Papers & Refs', description: 'Academic papers, arXiv preprints, technical reports, and citations.', icon: 'flask', color: 'amber' },
  { id: 'repos', name: 'Tools & Repos', description: 'Open-source repositories, SDKs, libraries, and utilities.', icon: 'box', color: 'blue' },
  { id: 'specs', name: 'Specs & Guides', description: 'Official documentation, standards, RFCs, and governance guides.', icon: 'bookmark', color: 'green' },
  { id: 'datasets', name: 'Datasets & Media', description: 'Benchmarks, evaluation datasets, demos, and visual assets.', icon: 'layers', color: 'gray' },
];

function inferCategoryId(kind, groupId = '') {
  if (kind === 'skill') return 'skills';
  if (kind === 'paper') return 'papers';
  if (kind === 'spec') return 'specs';
  if (kind === 'dataset' || kind === 'demo' || kind === 'design') return 'datasets';
  if (groupId.includes('paper')) return 'papers';
  if (groupId.includes('skill') || groupId.includes('anti-slop')) return 'skills';
  if (groupId.includes('spec')) return 'specs';
  return 'repos';
}

function safeSlug(raw, fallback = 'group') {
  const s = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return /^[a-z0-9][a-z0-9_-]{0,47}$/.test(s) ? s : fallback;
}

function safeUrl(raw) {
  try {
    const u = new URL(String(raw || '').trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch {
    return null;
  }
}

export function sanitizeResources(input, validProjectIds = null) {
  if (!input || typeof input !== 'object') {
    const err = new Error('Resources payload must be a JSON object.');
    err.statusCode = 400;
    throw err;
  }

  // 1. Categories
  const rawCats = Array.isArray(input.categories) && input.categories.length > 0
    ? input.categories
    : DEFAULT_RESOURCE_CATEGORIES;
  if (rawCats.length > 24) {
    const err = new Error('Maximum of 24 resource categories allowed.');
    err.statusCode = 400;
    throw err;
  }
  const seenCatIds = new Set();
  const categories = [];
  for (const c of rawCats) {
    if (!c || typeof c !== 'object') continue;
    const name = String(c.name || '').trim().slice(0, 60);
    if (!name) continue;
    let id = safeSlug(c.id || name, `cat-${categories.length + 1}`);
    let unique = id;
    let n = 2;
    while (seenCatIds.has(unique)) unique = `${id.slice(0, 42)}-${n++}`;
    seenCatIds.add(unique);
    categories.push({
      id: unique,
      name,
      description: String(c.description || '').trim().slice(0, 220),
      icon: ALLOWED_ICONS.has(c.icon) ? c.icon : 'bookmark',
      color: ALLOWED_COLORS.has(c.color) ? c.color : 'blue',
    });
  }
  if (categories.length === 0) {
    categories.push(...DEFAULT_RESOURCE_CATEGORIES);
    categories.forEach((c) => seenCatIds.add(c.id));
  }
  const fallbackCatId = categories[0].id;

  // 2. Groups (sub-collections, each optionally tied to a Category)
  const rawGroups = Array.isArray(input.groups) ? input.groups : [];
  if (rawGroups.length === 0) {
    const err = new Error('At least one resource group is required.');
    err.statusCode = 400;
    throw err;
  }
  if (rawGroups.length > 40) {
    const err = new Error('Maximum of 40 resource groups allowed.');
    err.statusCode = 400;
    throw err;
  }

  const seenGroupIds = new Set();
  const groups = [];
  for (const g of rawGroups) {
    if (!g || typeof g !== 'object') continue;
    const name = String(g.name || '').trim().slice(0, 60);
    if (!name) continue;
    let id = safeSlug(g.id || name, `rgrp-${groups.length + 1}`);
    let unique = id;
    let n = 2;
    while (seenGroupIds.has(unique)) unique = `${id.slice(0, 42)}-${n++}`;
    seenGroupIds.add(unique);
    const inferredCat = inferCategoryId('', unique);
    const categoryId = seenCatIds.has(g.categoryId) ? g.categoryId : (seenCatIds.has(inferredCat) ? inferredCat : fallbackCatId);
    groups.push({
      id: unique,
      name,
      categoryId,
      description: String(g.description || '').trim().slice(0, 220),
      icon: ALLOWED_ICONS.has(g.icon) ? g.icon : 'bookmark',
      color: ALLOWED_COLORS.has(g.color) ? g.color : 'blue',
    });
  }
  if (groups.length === 0) {
    const err = new Error('At least one valid resource group is required.');
    err.statusCode = 400;
    throw err;
  }

  const groupById = new Map(groups.map((g) => [g.id, g]));
  const fallbackGroupId = groups[0].id;
  const rawItems = Array.isArray(input.items) ? input.items : [];
  if (rawItems.length > 500) {
    const err = new Error('Maximum of 500 resources allowed.');
    err.statusCode = 400;
    throw err;
  }

  // 3. Items
  const seenItemIds = new Set();
  const items = [];
  for (const it of rawItems) {
    if (!it || typeof it !== 'object') continue;
    const title = String(it.title || '').trim().slice(0, 160);
    const url = safeUrl(it.url);
    if (!title || !url) continue;
    let id = safeSlug(it.id || title, `res-${items.length + 1}`);
    let unique = id;
    let n = 2;
    while (seenItemIds.has(unique)) unique = `${id.slice(0, 42)}-${n++}`;
    seenItemIds.add(unique);

    const kind = ALLOWED_KINDS.has(it.kind) ? it.kind : 'link';
    const groupId = groupById.has(it.groupId) ? it.groupId : fallbackGroupId;
    const grpCat = groupById.get(groupId)?.categoryId;
    const inferredCat = inferCategoryId(kind, groupId);
    const categoryId = seenCatIds.has(it.categoryId)
      ? it.categoryId
      : (seenCatIds.has(inferredCat) ? inferredCat : (grpCat && seenCatIds.has(grpCat) ? grpCat : fallbackCatId));

    const tags = Array.from(
      new Set(
        (Array.isArray(it.tags) ? it.tags : String(it.tags || '').split(','))
          .map((t) => String(t || '').trim().toLowerCase().replace(/^#/, '').slice(0, 32))
          .filter(Boolean),
      ),
    ).slice(0, 16);

    const linkedProjectIds = Array.from(
      new Set(
        (Array.isArray(it.linkedProjectIds) ? it.linkedProjectIds : [])
          .map((pid) => String(pid || '').trim().toLowerCase())
          .filter((pid) => pid && (!validProjectIds || validProjectIds.size === 0 || validProjectIds.has(pid))),
      ),
    ).slice(0, 24);

    const linkedPageIds = Array.from(
      new Set(
        (Array.isArray(it.linkedPageIds) ? it.linkedPageIds : [])
          .map((pid) => safeSlug(pid, ''))
          .filter(Boolean),
      ),
    ).slice(0, 24);

    const relatedResourceIds = Array.from(
      new Set(
        (Array.isArray(it.relatedResourceIds) ? it.relatedResourceIds : [])
          .map((rid) => safeSlug(rid, ''))
          .filter((rid) => rid && rid !== unique),
      ),
    ).slice(0, 24);

    items.push({
      id: unique,
      title,
      url,
      kind,
      categoryId,
      groupId,
      description: String(it.description || '').trim().slice(0, 420),
      usageNote: String(it.usageNote || '').trim().slice(0, 260),
      authors: String(it.authors || '').trim().slice(0, 180) || undefined,
      year: String(it.year || '').trim().slice(0, 16) || undefined,
      venue: String(it.venue || '').trim().slice(0, 140) || undefined,
      tags,
      linkedProjectIds,
      linkedPageIds,
      relatedResourceIds,
      starred: Boolean(it.starred),
      starsCount: Number.isFinite(Number(it.starsCount)) && Number(it.starsCount) > 0 ? Math.round(Number(it.starsCount)) : undefined,
      addedAt: /^\d{4}-\d{2}-\d{2}$/.test(String(it.addedAt || '')) ? String(it.addedAt) : new Date().toISOString().slice(0, 10),
    });
  }

  return {
    version: 2,
    categories,
    groups,
    items,
    updatedAt: new Date().toISOString(),
  };
}

let starsCache = { fetchedAt: 0, items: [] };

export function createResourcesStore({ resourcesPath }) {
  function readRaw() {
    if (!fs.existsSync(resourcesPath)) return null;
    try {
      return JSON.parse(fs.readFileSync(resourcesPath, 'utf8'));
    } catch {
      return null;
    }
  }

  function write(nextData) {
    fs.mkdirSync(path.dirname(resourcesPath), { recursive: true });
    const serialized = JSON.stringify(nextData, null, 2) + '\n';
    const tmpPath = `${resourcesPath}.tmp-${process.pid}-${Date.now()}`;
    try {
      fs.writeFileSync(tmpPath, serialized, 'utf8');
      fs.renameSync(tmpPath, resourcesPath);
    } catch (err) {
      try { fs.unlinkSync(tmpPath); } catch {}
      if (err && (err.code === 'EXDEV' || err.code === 'EBUSY' || err.code === 'EPERM')) {
        fs.writeFileSync(resourcesPath, serialized, 'utf8');
      } else {
        throw err;
      }
    }
    return nextData;
  }

  async function fetchGitHubStars({ token = '', username = 'Inkesk-Dozing', force = false } = {}) {
    if (!force && starsCache.items.length > 0 && Date.now() - starsCache.fetchedAt < 5 * 60_000) {
      return starsCache.items;
    }
    let raw = [];
    if (token) {
      const r = await fetch(`https://api.github.com/users/${encodeURIComponent(username)}/starred?per_page=100`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'oska-wiki-stars' },
      });
      if (r.ok) raw = await r.json();
    } else {
      try {
        const out = execFileSync('gh', ['api', `users/${username}/starred?per_page=100`], {
          encoding: 'utf8',
          timeout: 12_000,
          maxBuffer: 8 * 1024 * 1024,
          stdio: ['ignore', 'pipe', 'ignore'],
        });
        raw = JSON.parse(out);
      } catch {
        raw = [];
      }
    }
    if (!Array.isArray(raw)) raw = [];
    const mapped = raw.map((repo) => {
      const topics = Array.isArray(repo.topics) ? repo.topics.slice(0, 8) : [];
      const text = `${repo.full_name} ${repo.description || ''} ${topics.join(' ')}`.toLowerCase();
      const isSkill = /skill|anti-slop|prompt|agent-skill|claude-skill/.test(text);
      return {
        fullName: String(repo.full_name || ''),
        url: String(repo.html_url || ''),
        description: String(repo.description || '').slice(0, 260),
        language: String(repo.language || ''),
        starsCount: Number(repo.stargazers_count || 0),
        topics,
        suggestedKind: isSkill ? 'skill' : 'repo',
      };
    }).filter((x) => x.fullName && x.url);

    if (mapped.length > 0) {
      starsCache = { fetchedAt: Date.now(), items: mapped };
    }
    return mapped;
  }

  return {
    read(allowedProjectIds = null) {
      const raw = readRaw();
      if (!raw) return null;
      const normalized = sanitizeResources(raw, allowedProjectIds);
      normalized.updatedAt = raw.updatedAt || normalized.updatedAt;
      normalized.updatedBy = raw.updatedBy || null;
      return normalized;
    },
    save(input, validProjectIds = null, updatedBy = 'local') {
      const clean = sanitizeResources(input, validProjectIds);
      clean.updatedBy = updatedBy;
      return write(clean);
    },
    fetchGitHubStars,
  };
}

/**
 * OSKA Wiki Dynamic Sidebar Taxonomy Store (zero external deps, Node 22)
 * Persists user-editable sidebar groups/headers, project membership & order,
 * hidden/removed project IDs (non-destructive), and optional display name overrides
 * in src/data/taxonomy.json (or TAXONOMY_PATH env).
 */
import fs from 'node:fs';
import path from 'node:path';

const ALLOWED_ICONS = new Set(['star', 'layers', 'folder', 'play', 'box', 'flask', 'shield', 'bookmark']);
const MAX_GROUPS = 40;
const MAX_LABEL_LEN = 60;
const MAX_BRAND_LEN = 24;
const MAX_DESC_LEN = 280;

export function safeGroupId(raw) {
  const slug = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return /^[a-z0-9][a-z0-9_-]{0,47}$/.test(slug) ? slug : null;
}

export function safeProjectId(raw) {
  const id = String(raw || '').trim().toLowerCase();
  return /^[a-z0-9][a-z0-9_-]{0,63}$/.test(id) ? id : null;
}

export function sanitizeTaxonomy(input, validProjectIds = null) {
  if (!input || typeof input !== 'object') {
    const err = new Error('Taxonomy payload must be a JSON object.');
    err.statusCode = 400;
    throw err;
  }
  const rawGroups = Array.isArray(input.groups) ? input.groups : [];
  if (rawGroups.length === 0) {
    const err = new Error('At least one sidebar group is required.');
    err.statusCode = 400;
    throw err;
  }
  if (rawGroups.length > MAX_GROUPS) {
    const err = new Error(`Maximum of ${MAX_GROUPS} sidebar groups allowed.`);
    err.statusCode = 400;
    throw err;
  }

  const seenGroupIds = new Set();
  const seenProjectIds = new Set();
  const groups = [];

  for (const g of rawGroups) {
    if (!g || typeof g !== 'object') continue;
    const label = String(g.label || '').trim().slice(0, MAX_LABEL_LEN);
    if (!label) {
      const err = new Error('Every sidebar group must have a non-empty name.');
      err.statusCode = 400;
      throw err;
    }
    let id = safeGroupId(g.id || label);
    if (!id) id = `grp-${groups.length + 1}`;
    let uniqueId = id;
    let suffix = 2;
    while (seenGroupIds.has(uniqueId)) {
      uniqueId = `${id.slice(0, 42)}-${suffix++}`;
    }
    seenGroupIds.add(uniqueId);

    const brand = String(g.brand || '').trim().slice(0, MAX_BRAND_LEN);
    const description = String(g.description || '').trim().slice(0, MAX_DESC_LEN);
    const icon = ALLOWED_ICONS.has(g.icon) ? g.icon : 'folder';
    const pinned = Boolean(g.pinned);
    const collapsedByDefault = Boolean(g.collapsedByDefault);

    const projectIds = [];
    for (const rawPid of Array.isArray(g.projectIds) ? g.projectIds : []) {
      const pid = safeProjectId(rawPid);
      if (!pid || seenProjectIds.has(pid)) continue;
      if (validProjectIds && validProjectIds.size > 0 && !validProjectIds.has(pid)) continue;
      seenProjectIds.add(pid);
      projectIds.push(pid);
    }

    groups.push({
      id: uniqueId,
      label,
      brand,
      description,
      icon,
      pinned,
      collapsedByDefault,
      projectIds,
    });
  }

  const pinnedProjectIds = [];
  const seenPinned = new Set();
  for (const rawPid of Array.isArray(input.pinnedProjectIds) ? input.pinnedProjectIds : []) {
    const pid = safeProjectId(rawPid);
    if (!pid || seenPinned.has(pid)) continue;
    if (validProjectIds && validProjectIds.size > 0 && !validProjectIds.has(pid)) continue;
    seenPinned.add(pid);
    pinnedProjectIds.push(pid);
  }

  const hiddenProjectIds = [];
  const seenHidden = new Set();
  for (const rawPid of Array.isArray(input.hiddenProjectIds) ? input.hiddenProjectIds : []) {
    const pid = safeProjectId(rawPid);
    if (!pid || seenProjectIds.has(pid) || seenHidden.has(pid)) continue;
    if (validProjectIds && validProjectIds.size > 0 && !validProjectIds.has(pid)) continue;
    seenHidden.add(pid);
    hiddenProjectIds.push(pid);
  }

  const projectRenames = {};
  if (input.projectRenames && typeof input.projectRenames === 'object' && !Array.isArray(input.projectRenames)) {
    for (const [k, v] of Object.entries(input.projectRenames)) {
      const pid = safeProjectId(k);
      const val = String(v || '').trim().slice(0, 80);
      if (!pid || !val) continue;
      if (validProjectIds && validProjectIds.size > 0 && !validProjectIds.has(pid)) continue;
      projectRenames[pid] = val;
    }
  }

  return {
    version: 1,
    groups,
    pinnedProjectIds,
    hiddenProjectIds,
    projectRenames,
    updatedAt: new Date().toISOString(),
  };
}

export function createTaxonomyStore({ taxonomyPath }) {
  function readRaw() {
    if (!fs.existsSync(taxonomyPath)) return null;
    try {
      return JSON.parse(fs.readFileSync(taxonomyPath, 'utf8'));
    } catch {
      return null;
    }
  }

  function write(nextTaxonomy) {
    fs.mkdirSync(path.dirname(taxonomyPath), { recursive: true });
    const serialized = JSON.stringify(nextTaxonomy, null, 2) + '\n';
    const tmpPath = `${taxonomyPath}.tmp-${process.pid}-${Date.now()}`;
    try {
      fs.writeFileSync(tmpPath, serialized, 'utf8');
      fs.renameSync(tmpPath, taxonomyPath);
    } catch (err) {
      try { fs.unlinkSync(tmpPath); } catch {}
      if (err && (err.code === 'EXDEV' || err.code === 'EBUSY' || err.code === 'EPERM')) {
        fs.writeFileSync(taxonomyPath, serialized, 'utf8');
      } else {
        throw err;
      }
    }
    return nextTaxonomy;
  }

  return {
    read(allowedProjectIds = null) {
      const raw = readRaw();
      if (!raw) return null;
      if (!allowedProjectIds) return raw;
      // Filter returned IDs when caller only has access to public subset
      return {
        ...raw,
        groups: (raw.groups || []).map((g) => ({
          ...g,
          projectIds: (g.projectIds || []).filter((id) => allowedProjectIds.has(id)),
        })),
        pinnedProjectIds: (raw.pinnedProjectIds || []).filter((id) => allowedProjectIds.has(id)),
        hiddenProjectIds: (raw.hiddenProjectIds || []).filter((id) => allowedProjectIds.has(id)),
        projectRenames: Object.fromEntries(
          Object.entries(raw.projectRenames || {}).filter(([id]) => allowedProjectIds.has(id)),
        ),
      };
    },
    save(input, validProjectIds = null, updatedBy = 'local') {
      const clean = sanitizeTaxonomy(input, validProjectIds);
      clean.updatedBy = updatedBy;
      return write(clean);
    },
  };
}

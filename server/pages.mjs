/**
 * OSKA Wiki Notion/Syna-Style Pages / Notes Store (zero external deps, Node 22)
 * Stores metadata in src/data/pages/index.json and each page body as a clean,
 * Git-friendly Markdown file at src/data/pages/<id>.md.
 * Supports custom Groups/Folders, Topics, Multi-Project links, Resource/Paper links,
 * Page-to-Page links (with automatic backlinks), and Syna-style read-only Lock.
 */
import fs from 'node:fs';
import path from 'node:path';

const ALLOWED_VISIBILITY = new Set(['team', 'public']);

function redactSecrets(text) {
  return String(text || '')
    .replace(/\b(ghp_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{20,}|tskey-[A-Za-z0-9_-]{12,}|sk-[A-Za-z0-9]{20,})\b/g, '[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]{16,}/gi, '$1[REDACTED]');
}

export function safePageId(raw) {
  const s = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return /^[a-z0-9][a-z0-9_-]{0,63}$/.test(s) ? s : null;
}

function cleanStringList(input, maxItems = 16, maxLen = 40, slugify = false) {
  const arr = Array.isArray(input) ? input : String(input || '').split(',');
  return Array.from(
    new Set(
      arr
        .map((v) => {
          const s = String(v || '').trim().toLowerCase().replace(/^#/, '');
          return slugify ? (safePageId(s) || '') : s.slice(0, maxLen);
        })
        .filter(Boolean)
    )
  ).slice(0, maxItems);
}

function summarizeMarkdown(md) {
  const lines = String(md || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && !l.startsWith('```') && !l.startsWith('---') && !l.startsWith('|'));
  const first = (lines[0] || '').replace(/[*_`[\]()>#]/g, '').trim();
  return first.slice(0, 180);
}

function normalizeMeta(raw, validProjectIds = null) {
  const topics = cleanStringList(raw.topics ?? raw.tags ?? [], 16, 36);
  const rawLinkedProjs = Array.isArray(raw.linkedProjectIds)
    ? raw.linkedProjectIds
    : (raw.projectId ? [raw.projectId] : []);
  const linkedProjectIds = Array.from(
    new Set(
      rawLinkedProjs
        .map((p) => String(p || '').trim().toLowerCase())
        .filter((p) => p && (!validProjectIds || validProjectIds.size === 0 || validProjectIds.has(p)))
    )
  ).slice(0, 16);

  return {
    id: raw.id,
    title: String(raw.title || 'Untitled Note').trim().slice(0, 140),
    icon: String(raw.icon || 'doc').trim().slice(0, 24),
    group: String(raw.group || 'General').trim().slice(0, 48) || 'General',
    summary: String(raw.summary || '').trim().slice(0, 200),
    projectId: linkedProjectIds[0] || '',
    linkedProjectIds,
    topics,
    tags: topics, // keep legacy alias synced
    linkedResourceIds: cleanStringList(raw.linkedResourceIds || [], 24, 56, true),
    linkedPageIds: cleanStringList(raw.linkedPageIds || [], 24, 64, true).filter((id) => id !== raw.id),
    pinned: Boolean(raw.pinned),
    locked: Boolean(raw.locked),
    visibility: ALLOWED_VISIBILITY.has(raw.visibility) ? raw.visibility : 'team',
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || new Date().toISOString(),
    updatedBy: String(raw.updatedBy || 'team'),
  };
}

export function createPagesStore({ pagesDir }) {
  const indexPath = path.join(pagesDir, 'index.json');

  function readIndex() {
    if (!fs.existsSync(indexPath)) return [];
    try {
      const parsed = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
      return Array.isArray(parsed.pages) ? parsed.pages.map((p) => normalizeMeta(p)) : [];
    } catch {
      return [];
    }
  }

  function writeIndex(pages) {
    fs.mkdirSync(pagesDir, { recursive: true });
    const tmp = `${indexPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ version: 2, pages }, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, indexPath);
  }

  function mdFilePath(pageId) {
    const safe = safePageId(pageId);
    if (!safe) return null;
    const resolved = path.resolve(pagesDir, `${safe}.md`);
    if (!resolved.startsWith(path.resolve(pagesDir) + path.sep)) return null;
    return resolved;
  }

  function listPages({ publicOnly = false } = {}) {
    const all = readIndex();
    return publicOnly ? all.filter((p) => p.visibility === 'public') : all;
  }

  function getPage(pageId, { publicOnly = false } = {}) {
    const safe = safePageId(pageId);
    if (!safe) return null;
    const pages = readIndex();
    const meta = pages.find((p) => p.id === safe);
    if (!meta) return null;
    if (publicOnly && meta.visibility !== 'public') return null;
    const fp = mdFilePath(safe);
    const markdown = fp && fs.existsSync(fp) ? fs.readFileSync(fp, 'utf8') : '';
    return { page: meta, markdown };
  }

  function createPage(body, validProjectIds = null, actor = 'local') {
    const title = redactSecrets(String(body?.title || '').trim()).slice(0, 140) || 'Untitled Note';
    const pages = readIndex();
    const existingIds = new Set(pages.map((p) => p.id));
    const baseId = safePageId(body?.id || title) || `note-${Date.now().toString(36)}`;
    let id = baseId;
    let n = 2;
    while (existingIds.has(id)) id = `${baseId.slice(0, 56)}-${n++}`;

    const markdown = redactSecrets(
      typeof body?.markdown === 'string' && body.markdown.trim()
        ? body.markdown
        : `# ${title}\n\nStart writing with \`/\` slash commands, checklists, tables, or code blocks…\n`
    ).slice(0, 200_000);

    const now = new Date().toISOString();
    const meta = normalizeMeta({
      id,
      title,
      icon: body?.icon || 'doc',
      group: body?.group || 'General',
      summary: redactSecrets(String(body?.summary || '').trim()) || summarizeMarkdown(markdown),
      projectId: body?.projectId || '',
      linkedProjectIds: body?.linkedProjectIds ?? (body?.projectId ? [body.projectId] : []),
      topics: body?.topics ?? body?.tags ?? [],
      linkedResourceIds: body?.linkedResourceIds || [],
      linkedPageIds: body?.linkedPageIds || [],
      pinned: Boolean(body?.pinned),
      locked: Boolean(body?.locked),
      visibility: body?.visibility || 'team',
      createdAt: now,
      updatedAt: now,
      updatedBy: actor,
    }, validProjectIds);

    const fp = mdFilePath(id);
    fs.mkdirSync(pagesDir, { recursive: true });
    fs.writeFileSync(fp, markdown.endsWith('\n') ? markdown : `${markdown}\n`, 'utf8');
    pages.unshift(meta);
    writeIndex(pages);
    return { page: meta, markdown };
  }

  function updatePage(pageId, body, validProjectIds = null, actor = 'local') {
    const safe = safePageId(pageId);
    if (!safe) return null;
    const pages = readIndex();
    const idx = pages.findIndex((p) => p.id === safe);
    if (idx < 0) return null;

    const current = pages[idx];
    const fp = mdFilePath(safe);
    let markdown = fp && fs.existsSync(fp) ? fs.readFileSync(fp, 'utf8') : '';

    if (typeof body?.markdown === 'string') {
      markdown = redactSecrets(body.markdown).slice(0, 200_000);
      fs.mkdirSync(pagesDir, { recursive: true });
      const tmp = `${fp}.tmp`;
      fs.writeFileSync(tmp, markdown.endsWith('\n') ? markdown : `${markdown}\n`, 'utf8');
      fs.renameSync(tmp, fp);
    }

    const nextLinkedProjs = body?.linkedProjectIds !== undefined
      ? body.linkedProjectIds
      : (typeof body?.projectId === 'string'
        ? (body.projectId ? [body.projectId] : [])
        : current.linkedProjectIds);

    const updated = normalizeMeta({
      ...current,
      title: typeof body?.title === 'string' && body.title.trim() ? redactSecrets(body.title.trim()) : current.title,
      icon: typeof body?.icon === 'string' ? body.icon : current.icon,
      group: typeof body?.group === 'string' && body.group.trim() ? body.group.trim() : current.group,
      summary: typeof body?.summary === 'string' && body.summary.trim()
        ? redactSecrets(body.summary.trim())
        : summarizeMarkdown(markdown) || current.summary,
      linkedProjectIds: nextLinkedProjs,
      topics: body?.topics !== undefined ? body.topics : (body?.tags !== undefined ? body.tags : current.topics),
      linkedResourceIds: body?.linkedResourceIds !== undefined ? body.linkedResourceIds : current.linkedResourceIds,
      linkedPageIds: body?.linkedPageIds !== undefined ? body.linkedPageIds : current.linkedPageIds,
      pinned: typeof body?.pinned === 'boolean' ? body.pinned : current.pinned,
      locked: typeof body?.locked === 'boolean' ? body.locked : current.locked,
      visibility: body?.visibility !== undefined ? body.visibility : current.visibility,
      updatedAt: new Date().toISOString(),
      updatedBy: actor,
    }, validProjectIds);

    pages[idx] = updated;
    writeIndex(pages);
    return { page: updated, markdown };
  }

  function deletePage(pageId) {
    const safe = safePageId(pageId);
    if (!safe) return false;
    const pages = readIndex();
    const idx = pages.findIndex((p) => p.id === safe);
    if (idx < 0) return false;
    pages.splice(idx, 1);
    writeIndex(pages);
    const fp = mdFilePath(safe);
    if (fp && fs.existsSync(fp)) fs.unlinkSync(fp);
    return true;
  }

  return { listPages, getPage, createPage, updatePage, deletePage };
}

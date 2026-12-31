/**
 * OSKA Wiki Google-Tasks-Style Task Store (zero external deps, Node 22)
 * Persists Task Lists, Tasks, 1-level Subtasks, due dates, stars, assignees,
 * and bi-directional OSKA Project links in src/data/tasks.json (or TASKS_PATH env).
 */
import fs from 'node:fs';
import path from 'node:path';

const ALLOWED_COLORS = new Set(['blue', 'purple', 'green', 'amber', 'red', 'gray']);
const ALLOWED_PRIORITIES = new Set(['high', 'medium', 'low', 'none']);
const ALLOWED_VISIBILITY = new Set(['team', 'personal']);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function redactSecrets(text) {
  return String(text || '')
    .replace(/\b(ghp_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{20,}|tskey-[A-Za-z0-9_-]{12,}|sk-[A-Za-z0-9]{20,})\b/g, '[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]{16,}/gi, '$1[REDACTED]');
}

function safeSlug(raw, fallback = 'item') {
  const s = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return /^[a-z0-9][a-z0-9_-]{0,47}$/.test(s) ? s : fallback;
}

export function sanitizeTasksState(input, validProjectIds = null) {
  if (!input || typeof input !== 'object') {
    const err = new Error('Tasks payload must be a JSON object.');
    err.statusCode = 400;
    throw err;
  }

  const rawLists = Array.isArray(input.lists) ? input.lists : [];
  if (rawLists.length === 0) {
    const err = new Error('At least one task list is required.');
    err.statusCode = 400;
    throw err;
  }
  if (rawLists.length > 30) {
    const err = new Error('Maximum of 30 task lists allowed.');
    err.statusCode = 400;
    throw err;
  }

  const seenLists = new Set();
  const lists = [];
  for (const l of rawLists) {
    if (!l || typeof l !== 'object') continue;
    const name = String(l.name || '').trim().slice(0, 60);
    if (!name) continue;
    let id = safeSlug(l.id || name, `list-${lists.length + 1}`);
    let unique = id;
    let n = 2;
    while (seenLists.has(unique)) unique = `${id.slice(0, 42)}-${n++}`;
    seenLists.add(unique);
    lists.push({
      id: unique,
      name,
      color: ALLOWED_COLORS.has(l.color) ? l.color : 'blue',
      visibility: ALLOWED_VISIBILITY.has(l.visibility) ? l.visibility : 'team',
    });
  }
  if (lists.length === 0) {
    const err = new Error('At least one valid task list is required.');
    err.statusCode = 400;
    throw err;
  }

  const listIds = new Set(lists.map((l) => l.id));
  const fallbackListId = lists[0].id;
  const rawItems = Array.isArray(input.items) ? input.items : [];
  if (rawItems.length > 1000) {
    const err = new Error('Maximum of 1,000 tasks allowed.');
    err.statusCode = 400;
    throw err;
  }

  const seenItems = new Set();
  const items = [];
  const today = new Date().toISOString();

  for (let i = 0; i < rawItems.length; i++) {
    const it = rawItems[i];
    if (!it || typeof it !== 'object') continue;
    const title = redactSecrets(String(it.title || '').trim()).slice(0, 220);
    if (!title) continue;
    let id = safeSlug(it.id || `task-${i + 1}`, `task-${i + 1}`);
    let unique = id;
    let n = 2;
    while (seenItems.has(unique)) unique = `${id.slice(0, 42)}-${n++}`;
    seenItems.add(unique);

    const dueRaw = String(it.dueDate || '').trim().slice(0, 10);
    const dueDate = DATE_RE.test(dueRaw) ? dueRaw : '';

    const projRaw = String(it.projectId || '').trim().toLowerCase();
    const projectId = projRaw && (!validProjectIds || validProjectIds.size === 0 || validProjectIds.has(projRaw)) ? projRaw : '';

    const rawSubs = Array.isArray(it.subtasks) ? it.subtasks : [];
    const seenSubs = new Set();
    const subtasks = [];
    for (let j = 0; j < rawSubs.length && subtasks.length < 30; j++) {
      const sub = rawSubs[j];
      if (!sub || typeof sub !== 'object') continue;
      const stitle = redactSecrets(String(sub.title || '').trim()).slice(0, 180);
      if (!stitle) continue;
      let sid = safeSlug(sub.id || `sub-${j + 1}`, `sub-${j + 1}`);
      while (seenSubs.has(sid)) sid = `${sid.slice(0, 40)}-${j + 2}`;
      seenSubs.add(sid);
      subtasks.push({ id: sid, title: stitle, completed: Boolean(sub.completed) });
    }

    const completed = Boolean(it.completed);
    items.push({
      id: unique,
      listId: listIds.has(it.listId) ? it.listId : fallbackListId,
      title,
      notes: redactSecrets(String(it.notes || '').trim()).slice(0, 2000),
      completed,
      completedAt: completed ? String(it.completedAt || today).slice(0, 32) : '',
      starred: Boolean(it.starred),
      dueDate,
      priority: ALLOWED_PRIORITIES.has(it.priority) ? it.priority : 'none',
      assignee: String(it.assignee || '').trim().toLowerCase().slice(0, 40),
      projectId,
      subtasks,
      order: typeof it.order === 'number' && Number.isFinite(it.order) ? Math.floor(it.order) : i,
      createdAt: String(it.createdAt || today).slice(0, 32),
      updatedAt: String(it.updatedAt || today).slice(0, 32),
    });
  }

  return {
    version: 1,
    lists,
    items,
  };
}

export function createTasksStore({ tasksPath }) {
  function read(validProjectIds = null) {
    if (!fs.existsSync(tasksPath)) {
      return {
        version: 1,
        lists: [
          { id: 'my-tasks', name: 'My Tasks', color: 'blue', visibility: 'team' },
          { id: 'oska-sprint', name: 'OSKA Sprint', color: 'purple', visibility: 'team' },
          { id: 'research-ops', name: 'Research & Infra', color: 'green', visibility: 'team' },
        ],
        items: [],
      };
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(tasksPath, 'utf8'));
      const sanitized = sanitizeTasksState(parsed, validProjectIds);
      return {
        ...sanitized,
        updatedAt: parsed.updatedAt || null,
        updatedBy: parsed.updatedBy || null,
      };
    } catch {
      return {
        version: 1,
        lists: [{ id: 'my-tasks', name: 'My Tasks', color: 'blue', visibility: 'team' }],
        items: [],
      };
    }
  }

  function save(payload, validProjectIds = null, actor = 'local') {
    const clean = sanitizeTasksState(payload, validProjectIds);
    const out = {
      ...clean,
      updatedAt: new Date().toISOString(),
      updatedBy: actor,
    };
    fs.mkdirSync(path.dirname(tasksPath), { recursive: true });
    const tmp = `${tasksPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(out, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, tasksPath);
    return out;
  }

  return { read, save };
}

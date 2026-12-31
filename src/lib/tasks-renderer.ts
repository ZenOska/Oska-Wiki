import { ICONS } from './ide-icons';
import { esc } from './ide-renderers';
import type {
  IdePrincipal,
  IdeProject,
  TaskItem,
  TaskList,
  TaskPriority,
  TasksState,
} from './ide-types';

export interface TasksUiState {
  activeView: string; // '__all__' | '__starred__' | '__today__' | listId
  projectFilter: string; // '' | projectId
  assigneeFilter: string; // '' | userId
  search: string;
  sortBy: 'order' | 'due' | 'starred' | 'priority';
  viewMode: 'list' | 'board';
  expandedTaskIds: Set<string>;
  showCompleted: boolean;
}

export function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function tomorrowIso(): string {
  const d = new Date(Date.now() + 86400000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function dueBadge(dueDate: string, completed: boolean): string {
  if (!dueDate) return '';
  const today = todayIso();
  const tmr = tomorrowIso();
  let cls = 'task-due';
  let label = dueDate;
  if (!completed && dueDate < today) {
    cls += ' task-due--overdue';
    label = `Overdue · ${dueDate}`;
  } else if (dueDate === today) {
    cls += ' task-due--today';
    label = 'Today';
  } else if (dueDate === tmr) {
    label = 'Tomorrow';
  }
  return `<span class="${cls}">${ICONS.calendar} ${esc(label)}</span>`;
}

function priorityRank(p: TaskPriority): number {
  if (p === 'high') return 3;
  if (p === 'medium') return 2;
  if (p === 'low') return 1;
  return 0;
}

function priorityBadge(p: TaskPriority): string {
  if (!p || p === 'none') return '';
  const tone = p === 'high' ? 'warn' : p === 'medium' ? 'accent' : 'muted';
  return `<span class="feed-pill feed-pill--${tone}">${esc(p.charAt(0).toUpperCase() + p.slice(1))}</span>`;
}

function sortTasks(items: TaskItem[], sortBy: TasksUiState['sortBy']): TaskItem[] {
  return [...items].sort((a, b) => {
    if (sortBy === 'due') {
      if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
      if (a.dueDate && !b.dueDate) return -1;
      if (!a.dueDate && b.dueDate) return 1;
    } else if (sortBy === 'starred') {
      if (a.starred !== b.starred) return a.starred ? -1 : 1;
    } else if (sortBy === 'priority') {
      const diff = priorityRank(b.priority) - priorityRank(a.priority);
      if (diff !== 0) return diff;
    }
    if (a.order !== b.order) return a.order - b.order;
    return b.createdAt.localeCompare(a.createdAt);
  });
}

function renderTaskRow(
  t: TaskItem,
  projById: Map<string, IdeProject>,
  listById: Map<string, TaskList>,
  expanded: boolean,
  opts: { showProjectChip?: boolean; showListChip?: boolean; draggable?: boolean } = {}
): string {
  const proj = t.projectId ? projById.get(t.projectId) : null;
  const list = listById.get(t.listId);
  const subs = t.subtasks || [];
  const subsDone = subs.filter((s) => s.completed).length;

  return `<div class="task-row ${t.completed ? 'is-completed' : ''} ${expanded ? 'is-expanded' : ''}" data-task-row="${esc(t.id)}" ${opts.draggable ? `draggable="true" data-task-drag="${esc(t.id)}"` : ''}>
    <div class="task-row__main">
      ${opts.draggable ? `<span class="task-row__grip" aria-hidden="true">${ICONS.grip}</span>` : ''}
      <button type="button" class="task-check ${t.completed ? 'is-checked' : ''}" data-task-toggle="${esc(t.id)}" aria-label="${t.completed ? 'Mark incomplete' : 'Mark complete'}: ${esc(t.title)}">
        ${t.completed ? ICONS.check : ''}
      </button>
      <div class="task-row__content" data-task-expand="${esc(t.id)}" role="button" tabindex="0" aria-expanded="${expanded ? 'true' : 'false'}">
        <div class="task-row__title">${esc(t.title)}</div>
        ${!expanded && t.notes ? `<div class="task-row__notes-preview">${esc(t.notes)}</div>` : ''}
        <div class="task-row__meta">
          ${dueBadge(t.dueDate, t.completed)}
          ${priorityBadge(t.priority)}
          ${subs.length ? `<span class="task-sub-count mono">${ICONS.checkSquare} ${subsDone}/${subs.length}</span>` : ''}
          ${t.assignee ? `<span class="task-assignee mono">@${esc(t.assignee)}</span>` : ''}
          ${opts.showListChip && list ? `<span class="task-list-chip"><span class="res-color-dot" style="background:var(--grp-${esc(list.color)});"></span>${esc(list.name)}</span>` : ''}
          ${opts.showProjectChip && proj ? `<button type="button" class="res-proj-chip" data-open-project-tab="${esc(proj.id)}" data-target-section="tasks" data-stop-prop="1" title="Open ${esc(proj.name)} Tasks"><span class="status-dot status-dot--${esc(proj.health)}"></span><span>${esc(proj.name)}</span><span class="res-proj-chip__arrow">↗</span></button>` : ''}
        </div>
      </div>
      <div class="task-row__actions">
        <button type="button" class="res-star-btn ${t.starred ? 'is-starred' : ''}" data-task-star="${esc(t.id)}" title="${t.starred ? 'Remove star' : 'Star task'}" aria-label="${t.starred ? 'Unstar' : 'Star'} ${esc(t.title)}">${t.starred ? ICONS.starFilled : ICONS.star}</button>
        <button type="button" class="ide-btn ide-btn--icon" data-task-to-issue="${esc(t.id)}" title="Promote task to GitHub Issue (OSS Triage format)">${ICONS.gitPr}</button>
        <button type="button" class="ide-btn ide-btn--icon" data-task-edit="${esc(t.id)}" title="Edit task details">${ICONS.edit}</button>
        <button type="button" class="ide-btn ide-btn--icon ide-btn--danger" data-task-del="${esc(t.id)}" title="Delete task">${ICONS.trash}</button>
      </div>
    </div>

    ${expanded ? `<div class="task-row__drawer">
      ${t.notes ? `<p class="task-row__notes-full">${esc(t.notes)}</p>` : ''}
      <div class="task-subtasks">
        ${subs.map((s) => `<div class="task-subrow ${s.completed ? 'is-completed' : ''}">
          <span class="task-subrow__branch" aria-hidden="true">${ICONS.cornerDownRight}</span>
          <button type="button" class="task-check task-check--sm ${s.completed ? 'is-checked' : ''}" data-subtask-toggle="${esc(t.id)}:${esc(s.id)}" aria-label="Toggle subtask ${esc(s.title)}">${s.completed ? ICONS.check : ''}</button>
          <span class="task-subrow__title">${esc(s.title)}</span>
          <button type="button" class="ide-btn ide-btn--icon ide-btn--danger" data-subtask-del="${esc(t.id)}:${esc(s.id)}" title="Remove subtask">${ICONS.close}</button>
        </div>`).join('')}
        <form class="task-sub-add" data-subtask-add-form="${esc(t.id)}">
          <span class="task-subrow__branch" aria-hidden="true">${ICONS.plus}</span>
          <input type="text" name="subTitle" class="task-sub-add__input" placeholder="Add subtask and press Enter…" maxlength="180" />
        </form>
      </div>
    </div>` : ''}
  </div>`;
}

/** Pinned right at the top of every project's Overview section! */
export function renderProjectPinnedTasksCard(project: IdeProject, tasksState: TasksState): string {
  const projTasks = tasksState.items.filter((t) => t.projectId === project.id);
  const openTasks = sortTasks(
    projTasks.filter((t) => !t.completed),
    'starred'
  );
  const completedCount = projTasks.length - openTasks.length;
  const starredCount = openTasks.filter((t) => t.starred).length;

  return `<section class="proj-tasks-pin" aria-label="Pinned tasks for ${esc(project.name)}">
    <div class="proj-tasks-pin__head">
      <div class="proj-tasks-pin__title-row">
        <span class="proj-tasks-pin__icon">${ICONS.checkSquare}</span>
        <h2>Project Tasks</h2>
        <span class="count-pill">${openTasks.length} open</span>
        ${starredCount ? `<span class="feed-pill feed-pill--amber">${ICONS.starFilled} ${starredCount} starred</span>` : ''}
        ${completedCount ? `<span class="mono" style="font-size:11.5px;color:var(--text-muted);">${completedCount} done</span>` : ''}
      </div>
      <div class="proj-tasks-pin__actions">
        <button type="button" class="ide-btn ide-btn--bordered" data-project-section="tasks">Open Tasks Page →</button>
      </div>
    </div>

    <form class="task-quick-add" data-quick-add-task data-default-project="${esc(project.id)}">
      <span class="task-quick-add__plus" aria-hidden="true">${ICONS.plus}</span>
      <input type="text" name="title" class="task-quick-add__input" placeholder="Add a task for ${esc(project.name)} and press Enter…" maxlength="220" required />
      <button type="button" class="task-quick-chip" data-quick-due="today" title="Due today">Today</button>
      <button type="button" class="task-quick-chip" data-quick-star title="Star task">${ICONS.star}</button>
      <button type="submit" class="ide-btn ide-btn--primary" style="height:28px;padding:0 10px;font-size:12px;">Add</button>
    </form>

    ${openTasks.length > 0
      ? `<div class="proj-tasks-pin__list">
          ${openTasks.slice(0, 5).map((t) => {
            const subs = t.subtasks || [];
            const subsDone = subs.filter((s) => s.completed).length;
            return `<div class="proj-pin-row">
              <button type="button" class="task-check task-check--sm" data-task-toggle="${esc(t.id)}" aria-label="Complete ${esc(t.title)}"></button>
              <button type="button" class="proj-pin-row__title" data-project-section="tasks">${esc(t.title)}</button>
              <div class="proj-pin-row__meta">
                ${subs.length ? `<span class="task-sub-count mono">${subsDone}/${subs.length}</span>` : ''}
                ${dueBadge(t.dueDate, false)}
                ${t.assignee ? `<span class="task-assignee mono">@${esc(t.assignee)}</span>` : ''}
                <button type="button" class="res-star-btn ${t.starred ? 'is-starred' : ''}" data-task-star="${esc(t.id)}" aria-label="Toggle star">${t.starred ? ICONS.starFilled : ICONS.star}</button>
              </div>
            </div>`;
          }).join('')}
          ${openTasks.length > 5 ? `<div class="proj-tasks-pin__more"><button type="button" class="link-btn" data-project-section="tasks">View all ${openTasks.length} open tasks for ${esc(project.name)} →</button></div>` : ''}
        </div>`
      : `<div class="proj-tasks-pin__empty">No active tasks for ${esc(project.name)} yet — type the next concrete step above.</div>`}
  </section>`;
}

/** Dedicated Google-Tasks-style Project Tasks Page (/projects/<id>/tasks/) */
export function renderProjectTasksSection(
  project: IdeProject,
  tasksState: TasksState,
  projects: IdeProject[],
  principals: IdePrincipal[],
  ui: TasksUiState
): string {
  const projById = new Map(projects.map((p) => [p.id, p]));
  const listById = new Map(tasksState.lists.map((l) => [l.id, l]));
  const q = ui.search.trim().toLowerCase();

  const scoped = tasksState.items.filter((t) => {
    if (t.projectId !== project.id) return false;
    if (q && !`${t.title} ${t.notes} ${t.assignee} ${(t.subtasks || []).map((s) => s.title).join(' ')}`.toLowerCase().includes(q)) return false;
    return true;
  });

  const openItems = sortTasks(scoped.filter((t) => !t.completed), ui.sortBy);
  const doneItems = scoped.filter((t) => t.completed).sort((a, b) => (b.completedAt || '').localeCompare(a.completedAt || ''));

  return `
    <div class="task-composer-card">
      <form class="task-composer-form" data-full-add-task data-locked-project="${esc(project.id)}">
        <div class="task-composer-top">
          <span class="task-quick-add__plus" aria-hidden="true">${ICONS.plus}</span>
          <input type="text" name="title" class="task-quick-add__input" placeholder="Add a task for ${esc(project.name)}… (press Enter)" maxlength="220" required />
          <button type="submit" class="ide-btn ide-btn--primary">Add Task</button>
        </div>
        <div class="task-composer-fields">
          <select class="ide-select" name="listId" aria-label="Task list">
            ${tasksState.lists.map((l) => `<option value="${esc(l.id)}">${esc(l.name)}</option>`).join('')}
          </select>
          <input type="date" name="dueDate" class="ide-input" style="height:30px;width:146px;" aria-label="Due date" />
          <select class="ide-select" name="priority" aria-label="Priority">
            <option value="none">No priority</option>
            <option value="high">High priority</option>
            <option value="medium">Medium priority</option>
            <option value="low">Low priority</option>
          </select>
          <select class="ide-select" name="assignee" aria-label="Assignee">
            <option value="">Unassigned</option>
            ${principals.map((u) => `<option value="${esc(u.id)}">@${esc(u.id)}</option>`).join('')}
          </select>
          <label class="ide-check" style="margin-left:auto;"><input type="checkbox" name="starred" /><span>Starred</span></label>
        </div>
      </form>
    </div>

    <div class="res-toolbar" style="margin-bottom:14px;">
      <input type="search" class="ide-input" style="flex:1;min-width:180px;height:32px;" data-task-search placeholder="Filter ${esc(project.name)} tasks…" value="${esc(ui.search)}" />
      <select class="ide-select" data-task-sort aria-label="Sort tasks">
        <option value="order" ${ui.sortBy === 'order' ? 'selected' : ''}>Manual order</option>
        <option value="starred" ${ui.sortBy === 'starred' ? 'selected' : ''}>Starred first</option>
        <option value="due" ${ui.sortBy === 'due' ? 'selected' : ''}>Due date</option>
        <option value="priority" ${ui.sortBy === 'priority' ? 'selected' : ''}>Priority</option>
      </select>
      <button type="button" class="ide-btn ide-btn--bordered" data-open-tasks-for="${esc(project.id)}">Open in /tasks →</button>
    </div>

    <div class="task-list">
      ${openItems.length
        ? openItems.map((t) => renderTaskRow(t, projById, listById, ui.expandedTaskIds.has(t.id), { showProjectChip: false, showListChip: true, draggable: true })).join('')
        : `<div class="notice-bar notice-bar--info">All clear for <strong>${esc(project.name)}</strong>! Add a task above or promote work from Handoff.</div>`}
    </div>

    ${doneItems.length ? `<div class="task-completed-section">
      <button type="button" class="task-completed-toggle" data-task-toggle-completed>
        ${ui.showCompleted ? ICONS.chevronDown : ICONS.chevronRight}
        <span>Completed (${doneItems.length})</span>
      </button>
      ${ui.showCompleted ? `<div class="task-list" style="margin-top:8px;">
        ${doneItems.map((t) => renderTaskRow(t, projById, listById, ui.expandedTaskIds.has(t.id), { showProjectChip: false, showListChip: true, draggable: false })).join('')}
      </div>` : ''}
    </div>` : ''}
  `;
}

/** Global Google Tasks + Notion Board Hub (/tasks/) */
export function renderTasksHubView(
  tasksState: TasksState,
  projects: IdeProject[],
  principals: IdePrincipal[],
  ui: TasksUiState
): string {
  const projById = new Map(projects.map((p) => [p.id, p]));
  const listById = new Map(tasksState.lists.map((l) => [l.id, l]));
  const today = todayIso();

  const openAll = tasksState.items.filter((t) => !t.completed);
  const starredCount = openAll.filter((t) => t.starred).length;
  const dueSoonCount = openAll.filter((t) => t.dueDate && t.dueDate <= today).length;

  // Projects with open tasks ranked by count
  const projCounts = new Map<string, number>();
  for (const t of openAll) {
    if (t.projectId && projById.has(t.projectId)) {
      projCounts.set(t.projectId, (projCounts.get(t.projectId) || 0) + 1);
    }
  }
  const linkedProjects = Array.from(projCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([pid, count]) => ({ proj: projById.get(pid)!, count }));

  const q = ui.search.trim().toLowerCase();
  const filtered = tasksState.items.filter((t) => {
    if (ui.activeView === '__starred__' && !t.starred) return false;
    if (ui.activeView === '__today__' && (!t.dueDate || t.dueDate > today)) return false;
    if (!ui.activeView.startsWith('__') && t.listId !== ui.activeView) return false;
    if (ui.projectFilter && t.projectId !== ui.projectFilter) return false;
    if (ui.assigneeFilter && t.assignee !== ui.assigneeFilter) return false;
    if (q) {
      const pName = t.projectId ? projById.get(t.projectId)?.name || '' : '';
      const hay = `${t.title} ${t.notes} ${t.assignee} ${pName} ${(t.subtasks || []).map((s) => s.title).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const openItems = sortTasks(filtered.filter((t) => !t.completed), ui.sortBy);
  const doneItems = filtered.filter((t) => t.completed).sort((a, b) => (b.completedAt || '').localeCompare(a.completedAt || ''));
  const defaultListId = !ui.activeView.startsWith('__') ? ui.activeView : tasksState.lists[0]?.id || 'my-tasks';

  return `
  <div class="doc-container doc-container--wide">
    <div class="scope-crumb"><button type="button" data-open-kind="feed">Global</button><span>/</span><span>Tasks</span></div>
    <header class="page-header">
      <div class="page-header__copy">
        <h1 class="page-title">Tasks</h1>
        <p class="page-subtitle">Google Tasks-speed checklists with subtasks, due dates, stars, Kanban board mode, and direct OSKA Wiki project connectors.</p>
      </div>
      <div class="page-actions">
        <div class="segmented-tabs" role="group" aria-label="Tasks view mode">
          <button type="button" class="${ui.viewMode === 'list' ? 'is-active' : ''}" data-task-view-mode="list" title="Google Tasks List">${ICONS.list} List</button>
          <button type="button" class="${ui.viewMode === 'board' ? 'is-active' : ''}" data-task-view-mode="board" title="Notion-style Kanban Board">${ICONS.columns} Board</button>
        </div>
        <button type="button" class="ide-btn ide-btn--bordered" data-task-new-list>${ICONS.plus} New List</button>
      </div>
    </header>

    <div class="res-layout">
      <!-- Left Lists & Project Filter Rail -->
      <aside class="res-rail" aria-label="Task lists and project filters">
        <div class="res-rail__section">
          <div class="res-rail__title">Focus</div>
          <button type="button" class="res-rail__btn ${ui.activeView === '__all__' && !ui.projectFilter ? 'is-active' : ''}" data-task-view="__all__">
            <span class="res-rail__main">${ICONS.checkSquare}<span>All Open</span></span>
            <span class="res-rail__count mono">${openAll.length}</span>
          </button>
          <button type="button" class="res-rail__btn ${ui.activeView === '__starred__' ? 'is-active' : ''}" data-task-view="__starred__">
            <span class="res-rail__main">${ICONS.starFilled}<span>Starred</span></span>
            <span class="res-rail__count mono">${starredCount}</span>
          </button>
          <button type="button" class="res-rail__btn ${ui.activeView === '__today__' ? 'is-active' : ''}" data-task-view="__today__">
            <span class="res-rail__main">${ICONS.calendar}<span>Today &amp; Overdue</span></span>
            <span class="res-rail__count mono">${dueSoonCount}</span>
          </button>
        </div>

        <div class="res-rail__section">
          <div class="res-rail__title">
            <span>Lists (${tasksState.lists.length})</span>
            <button type="button" class="res-rail__add" data-task-new-list title="Create new list">${ICONS.plus}</button>
          </div>
          ${tasksState.lists.map((l) => {
            const count = openAll.filter((t) => t.listId === l.id).length;
            return `<div class="res-rail__row">
              <button type="button" class="res-rail__btn ${ui.activeView === l.id ? 'is-active' : ''}" data-task-view="${esc(l.id)}">
                <span class="res-rail__main">
                  <span class="res-color-dot" style="background:var(--grp-${esc(l.color)});"></span>
                  <span class="res-rail__label">${esc(l.name)}</span>
                </span>
                <span class="res-rail__count mono">${count}</span>
              </button>
              <button type="button" class="res-rail__edit" data-task-edit-list="${esc(l.id)}" title="Edit ${esc(l.name)}">${ICONS.edit}</button>
            </div>`;
          }).join('')}
        </div>

        ${linkedProjects.length ? `<div class="res-rail__section">
          <div class="res-rail__title">
            <span>By Project</span>
            ${ui.projectFilter ? `<button type="button" class="link-btn" style="font-size:11px;" data-task-project="">Clear</button>` : ''}
          </div>
          ${linkedProjects.map(({ proj, count }) => `<button type="button" class="res-rail__btn ${ui.projectFilter === proj.id ? 'is-active' : ''}" data-task-project="${esc(proj.id)}">
            <span class="res-rail__main">
              <span class="status-dot status-dot--${esc(proj.health)}"></span>
              <span class="res-rail__label">${esc(proj.name)}</span>
            </span>
            <span class="res-rail__count mono">${count}</span>
          </button>`).join('')}
        </div>` : ''}
      </aside>

      <!-- Main Tasks Column -->
      <div class="res-main">
        ${ui.projectFilter && projById.has(ui.projectFilter) ? `<div class="res-banner">
          <div class="res-banner__main">
            <span class="status-dot status-dot--${esc(projById.get(ui.projectFilter)!.health)}"></span>
            <strong>Tasks for ${esc(projById.get(ui.projectFilter)!.name)}</strong>
          </div>
          <div style="display:flex;gap:8px;">
            <button type="button" class="ide-btn ide-btn--bordered" data-open-project-tab="${esc(ui.projectFilter)}" data-target-section="tasks">Open Project Tasks Tab →</button>
            <button type="button" class="ide-btn ide-btn--ghost" data-task-project="">Clear</button>
          </div>
        </div>` : ''}

        <!-- Fast Inline Composer -->
        <div class="task-composer-card">
          <form class="task-composer-form" data-full-add-task>
            <div class="task-composer-top">
              <span class="task-quick-add__plus" aria-hidden="true">${ICONS.plus}</span>
              <input type="text" name="title" class="task-quick-add__input" placeholder="Add a task… (Enter to save)" maxlength="220" required />
              <button type="submit" class="ide-btn ide-btn--primary">Add Task</button>
            </div>
            <div class="task-composer-fields">
              <select class="ide-select" name="listId" aria-label="List">
                ${tasksState.lists.map((l) => `<option value="${esc(l.id)}" ${l.id === defaultListId ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}
              </select>
              <select class="ide-select" name="projectId" aria-label="Link project">
                <option value="">No project link</option>
                ${projects.map((p) => `<option value="${esc(p.id)}" ${ui.projectFilter === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
              </select>
              <input type="date" name="dueDate" class="ide-input" style="height:30px;width:146px;" aria-label="Due date" />
              <select class="ide-select" name="priority" aria-label="Priority">
                <option value="none">No priority</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
              <select class="ide-select" name="assignee" aria-label="Assignee">
                <option value="">Unassigned</option>
                ${principals.map((u) => `<option value="${esc(u.id)}">@${esc(u.id)}</option>`).join('')}
              </select>
              <label class="ide-check" style="margin-left:auto;"><input type="checkbox" name="starred" ${ui.activeView === '__starred__' ? 'checked' : ''} /><span>Star</span></label>
            </div>
          </form>
        </div>

        <div class="res-toolbar">
          <input type="search" class="ide-input" style="flex:1;min-width:190px;height:32px;" data-task-search placeholder="Search tasks, subtasks, notes, or projects…" value="${esc(ui.search)}" />
          <select class="ide-select" data-task-assignee aria-label="Filter by assignee">
            <option value="">All members</option>
            ${principals.map((u) => `<option value="${esc(u.id)}" ${ui.assigneeFilter === u.id ? 'selected' : ''}>@${esc(u.id)}</option>`).join('')}
          </select>
          <select class="ide-select" data-task-sort aria-label="Sort tasks">
            <option value="order" ${ui.sortBy === 'order' ? 'selected' : ''}>Manual order</option>
            <option value="starred" ${ui.sortBy === 'starred' ? 'selected' : ''}>Starred first</option>
            <option value="due" ${ui.sortBy === 'due' ? 'selected' : ''}>Due date</option>
            <option value="priority" ${ui.sortBy === 'priority' ? 'selected' : ''}>Priority</option>
          </select>
        </div>

        ${ui.viewMode === 'board'
          ? `<div class="task-board">
              ${tasksState.lists.map((l) => {
                const colTasks = openItems.filter((t) => t.listId === l.id);
                return `<div class="task-board-col" data-board-drop-list="${esc(l.id)}">
                  <div class="task-board-col__head">
                    <span style="display:inline-flex;align-items:center;gap:7px;">
                      <span class="res-color-dot" style="background:var(--grp-${esc(l.color)});"></span>
                      <strong>${esc(l.name)}</strong>
                    </span>
                    <span class="count-pill">${colTasks.length}</span>
                  </div>
                  <div class="task-board-col__cards">
                    ${colTasks.length
                      ? colTasks.map((t) => {
                        const proj = t.projectId ? projById.get(t.projectId) : null;
                        const subs = t.subtasks || [];
                        const subsDone = subs.filter((s) => s.completed).length;
                        return `<article class="task-board-card" draggable="true" data-task-drag="${esc(t.id)}">
                          <div class="task-board-card__top">
                            <button type="button" class="task-check task-check--sm" data-task-toggle="${esc(t.id)}" aria-label="Complete ${esc(t.title)}"></button>
                            <span class="task-board-card__title">${esc(t.title)}</span>
                            <button type="button" class="res-star-btn ${t.starred ? 'is-starred' : ''}" data-task-star="${esc(t.id)}">${t.starred ? ICONS.starFilled : ICONS.star}</button>
                          </div>
                          ${t.notes ? `<p class="task-board-card__notes">${esc(t.notes)}</p>` : ''}
                          <div class="task-row__meta">
                            ${dueBadge(t.dueDate, false)}
                            ${priorityBadge(t.priority)}
                            ${subs.length ? `<span class="task-sub-count mono">${subsDone}/${subs.length}</span>` : ''}
                            ${t.assignee ? `<span class="task-assignee mono">@${esc(t.assignee)}</span>` : ''}
                            ${proj ? `<button type="button" class="res-proj-chip" data-open-project-tab="${esc(proj.id)}" data-target-section="tasks"><span>${esc(proj.name)}</span><span class="res-proj-chip__arrow">↗</span></button>` : ''}
                          </div>
                        </article>`;
                      }).join('')
                      : `<div class="task-board-col__empty">Drop task here</div>`}
                  </div>
                </div>`;
              }).join('')}
            </div>`
          : `<div class="task-list">
              ${openItems.length
                ? openItems.map((t) => renderTaskRow(t, projById, listById, ui.expandedTaskIds.has(t.id), { showProjectChip: true, showListChip: ui.activeView.startsWith('__'), draggable: true })).join('')
                : `<div class="notice-bar notice-bar--info">No open tasks match this filter. Add one above!</div>`}
            </div>`}

        ${doneItems.length ? `<div class="task-completed-section">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <button type="button" class="task-completed-toggle" data-task-toggle-completed>
              ${ui.showCompleted ? ICONS.chevronDown : ICONS.chevronRight}
              <span>Completed (${doneItems.length})</span>
            </button>
            <button type="button" class="link-btn" style="font-size:12px;" data-task-clear-completed>Clear completed</button>
          </div>
          ${ui.showCompleted ? `<div class="task-list" style="margin-top:8px;">
            ${doneItems.map((t) => renderTaskRow(t, projById, listById, ui.expandedTaskIds.has(t.id), { showProjectChip: true, showListChip: true, draggable: false })).join('')}
          </div>` : ''}
        </div>` : ''}
      </div>
    </div>
  </div>`;
}

/** Gmail/Calendar-style Top-Bar Quick Tasks Popover Drawer */
export function renderQuickTasksDrawerHtml(
  tasksState: TasksState,
  projects: IdeProject[],
  activeProject: IdeProject | null,
  scope: 'project' | 'all'
): string {
  const projById = new Map(projects.map((p) => [p.id, p]));
  const effectiveScope = activeProject && scope === 'project' ? 'project' : 'all';
  const items = sortTasks(
    tasksState.items.filter((t) => !t.completed && (effectiveScope === 'project' ? t.projectId === activeProject!.id : true)),
    'starred'
  );

  return `
    <div class="qt-head">
      <div style="display:flex;align-items:center;gap:8px;">
        <strong>Quick Tasks</strong>
        <span class="count-pill">${items.length}</span>
      </div>
      <div style="display:flex;align-items:center;gap:4px;">
        <button type="button" class="link-btn" style="font-size:12px;" data-qt-open-full>Open /tasks →</button>
        <button type="button" class="ide-btn ide-btn--icon" data-qt-close aria-label="Close Quick Tasks">${ICONS.close}</button>
      </div>
    </div>
    ${activeProject ? `<div class="qt-tabs">
      <button type="button" class="${effectiveScope === 'project' ? 'is-active' : ''}" data-qt-scope="project">${esc(activeProject.name)}</button>
      <button type="button" class="${effectiveScope === 'all' ? 'is-active' : ''}" data-qt-scope="all">All Tasks</button>
    </div>` : ''}
    <form class="qt-add" data-quick-add-task data-default-project="${effectiveScope === 'project' && activeProject ? esc(activeProject.id) : ''}">
      <input type="text" name="title" class="ide-input" style="flex:1;height:30px;font-size:12.5px;" placeholder="${effectiveScope === 'project' && activeProject ? `Add task for ${esc(activeProject.name)}…` : 'Add quick task…'}" required maxlength="220" />
      <button type="submit" class="ide-btn ide-btn--primary" style="height:30px;padding:0 10px;">Add</button>
    </form>
    <div class="qt-list">
      ${items.length ? items.slice(0, 12).map((t) => {
        const p = t.projectId ? projById.get(t.projectId) : null;
        return `<div class="qt-item">
          <button type="button" class="task-check task-check--sm" data-task-toggle="${esc(t.id)}" aria-label="Complete ${esc(t.title)}"></button>
          <div class="qt-item__body">
            <div class="qt-item__title">${esc(t.title)}</div>
            <div class="qt-item__meta">
              ${dueBadge(t.dueDate, false)}
              ${effectiveScope === 'all' && p ? `<button type="button" class="link-btn" style="font-size:11px;" data-open-project-tab="${esc(p.id)}" data-target-section="tasks">${esc(p.name)}</button>` : ''}
            </div>
          </div>
          <button type="button" class="res-star-btn ${t.starred ? 'is-starred' : ''}" data-task-star="${esc(t.id)}">${t.starred ? ICONS.starFilled : ICONS.star}</button>
        </div>`;
      }).join('') : '<div style="padding:18px;text-align:center;color:var(--text-muted);font-size:12.5px;">No open tasks here.</div>'}
    </div>
  `;
}

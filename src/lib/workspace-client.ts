import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { buildWikiExportMarkdown, redactSecrets, renderSafeMarkdown } from './workspace-markdown';
import {
  NOTE_LINK_LABELS,
  TAB_ICONS,
  WORKSPACE_PROFILES,
  type HubProjectRef,
  type NoteLinkType,
  type WorkspaceState,
  type WorkspaceTab,
  type WorkspaceTabKind,
} from './workspace-types';

const STORAGE_PREFIX = 'zenoska-ws-v2:';
const ACTIVE_PROFILE_KEY = 'zenoska-ws-active-profile';
const MAX_REVISIONS = 10;

const BLOCKED_SHELL_CMDS = new Set([
  'bash', 'sh', 'zsh', 'fish', 'cmd', 'powershell', 'pwsh', 'ssh', 'scp', 'curl',
  'wget', 'rm', 'mv', 'cp', 'cat', 'chmod', 'chown', 'sudo', 'su', 'docker', 'podman',
  'git', 'python', 'python3', 'node', 'npm', 'pnpm', 'pip', 'apt', 'apk', 'kill', 'ps',
]);

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function nowIso(): string {
  return new Date().toISOString().slice(0, 19).replace('T', ' ') + 'Z';
}

function detectPageProject(projects: HubProjectRef[]): string {
  const m = /^\/projects\/([^/]+)\//.exec(window.location.pathname);
  if (!m) return 'global';
  const slug = m[1];
  return projects.some((p) => p.id === slug) ? slug : 'global';
}

function defaultState(profileId: string): WorkspaceState {
  return {
    version: 2,
    profileId,
    restoreOnLoad: true,
    open: false,
    splitPane: false,
    splitRatio: 52,
    dockHeight: 390,
    activeTabId: null,
    activeSecondaryTabId: null,
    tabs: [],
    commandLog: [],
  };
}

function loadState(profileId: string): WorkspaceState {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + profileId);
    if (!raw) return defaultState(profileId);
    const parsed = JSON.parse(raw) as Partial<WorkspaceState>;
    const tabs = Array.isArray(parsed.tabs) ? parsed.tabs : [];
    return {
      ...defaultState(profileId),
      ...parsed,
      profileId,
      tabs: parsed.restoreOnLoad === false ? [] : tabs,
      activeTabId: parsed.restoreOnLoad === false ? null : parsed.activeTabId || tabs[0]?.id || null,
      activeSecondaryTabId: parsed.restoreOnLoad === false ? null : parsed.activeSecondaryTabId || null,
      commandLog: Array.isArray(parsed.commandLog) ? parsed.commandLog.slice(-100) : [],
    };
  } catch {
    return defaultState(profileId);
  }
}

function saveState(state: WorkspaceState) {
  try {
    localStorage.setItem(STORAGE_PREFIX + state.profileId, JSON.stringify(state));
  } catch {
    // quota or private browsing
  }
}

interface TermRuntime {
  term: Terminal;
  fit: FitAddon;
  hostEl: HTMLDivElement;
  opened: boolean;
  inputBuf: string;
  history: string[];
  historyIdx: number;
  transcript: string[];
}

export function initWorkspace(projects: HubProjectRef[]) {
  const root = document.getElementById('ws-root');
  if (!root || root.dataset.initialized === '1') return;
  root.dataset.initialized = '1';
  // Portal outside <main> stacking context so Starlight sidebars/TOC never occlude the docked Workspace
  document.body.appendChild(root);

  let initialProfile = 'inkesk';
  try {
    const saved = localStorage.getItem(ACTIVE_PROFILE_KEY);
    if (saved && (WORKSPACE_PROFILES as readonly string[]).includes(saved)) {
      initialProfile = saved;
    }
  } catch {}

  let state = loadState(initialProfile);
  const terms = new Map<string, TermRuntime>();
  let autosaveTimer: number | null = null;
  let draggedTabId: string | null = null;
  const searchCursor = new Map<string, number>();

  const elDockToggle = document.getElementById('ws-open-btn');
  const elBadgeCount = document.getElementById('ws-tab-count');
  const elPanel = document.getElementById('ws-panel');
  const elResizeTop = document.getElementById('ws-resize-top');
  const elTabsBar = document.getElementById('ws-tabs-bar');
  const elProfileSel = document.getElementById('ws-profile-select') as HTMLSelectElement | null;
  const elRestoreChk = document.getElementById('ws-restore-chk') as HTMLInputElement | null;
  const elSplitBtn = document.getElementById('ws-split-btn');
  const elPanesWrap = document.getElementById('ws-panes');
  const elPrimaryPane = document.getElementById('ws-pane-primary');
  const elSecondaryPane = document.getElementById('ws-pane-secondary');
  const elSplitDivider = document.getElementById('ws-split-divider');
  const elCloseBtn = document.getElementById('ws-close-btn');
  const elCtxLabel = document.getElementById('ws-context-label');

  function getProjectLabel(id: string): string {
    if (id === 'global') return 'Global Hub';
    return projects.find((p) => p.id === id)?.name || id;
  }

  function makeTab(kind: WorkspaceTabKind, projectId?: string): WorkspaceTab {
    const resolvedProj = projectId || detectPageProject(projects);
    const projName = getProjectLabel(resolvedProj);
    const ts = nowIso();
    const titles: Record<WorkspaceTabKind, string> = {
      notepad: resolvedProj === 'global' ? 'Untitled Note' : `${projName} Note`,
      terminal: resolvedProj === 'global' ? 'Hub Terminal' : `${projName} Term`,
      research: resolvedProj === 'global' ? 'Research Note' : `${projName} Research`,
      history: resolvedProj === 'global' ? 'Command Log' : `${projName} Log`,
      demo: resolvedProj === 'global' ? 'Demo Workspace' : `${projName} Demo`,
    };
    const starterContent: Record<WorkspaceTabKind, string> = {
      notepad: `# ${projName} — Working Note\n\n- Captured: ${ts}\n- Author: \`${state.profileId}\`\n\n## Notes\n`,
      terminal: '',
      research: `# ${projName} — Research Scratchpad\n\n## Hypothesis / Question\n\n## Sources & Evidence\n\n## Follow-Up Actions\n- [ ] Verify against repository docs\n`,
      history: '',
      demo: `# ${projName} — Demonstration Workspace\n\n- **Goal:** \n- **Prerequisites:** \n- **Commands:**\n\n\`\`\`bash\n\n\`\`\`\n\n- **Expected output:** \n- **Known limitations:** \n- **Last tested:** ${ts.slice(0, 10)}\n`,
    };
    const linkType: NoteLinkType =
      kind === 'research' ? 'research-note' : kind === 'demo' ? 'demonstration-result' : 'handoff-note';
    const content = starterContent[kind];
    return {
      id: uid(kind),
      kind,
      title: titles[kind],
      projectId: resolvedProj,
      linkType,
      content,
      savedContent: content,
      dirty: false,
      author: state.profileId,
      updatedAt: ts,
      revisions: kind === 'terminal' || kind === 'history' ? [] : [{ savedAt: ts, author: state.profileId, content }],
      noteMode: kind === 'demo' || kind === 'research' ? 'split' : 'write',
      pane: state.splitPane && state.activeTabId ? 'secondary' : 'primary',
    };
  }

  function schedulePersist() {
    if (autosaveTimer !== null) window.clearTimeout(autosaveTimer);
    autosaveTimer = window.setTimeout(() => {
      saveState(state);
      autosaveTimer = null;
    }, 300);
  }

  function commitSave(tab: WorkspaceTab, addRevision = true) {
    const ts = nowIso();
    tab.content = tab.content;
    tab.savedContent = tab.content;
    tab.dirty = false;
    tab.author = state.profileId;
    tab.updatedAt = ts;
    if (addRevision && tab.kind !== 'terminal' && tab.kind !== 'history') {
      const last = tab.revisions[0];
      if (!last || last.content !== tab.content) {
        tab.revisions.unshift({ savedAt: ts, author: state.profileId, content: tab.content });
        if (tab.revisions.length > MAX_REVISIONS) tab.revisions = tab.revisions.slice(0, MAX_REVISIONS);
      }
    }
    saveState(state);
    renderTabs();
  }

  function openTab(kind: WorkspaceTabKind, projectId?: string, prefillContent?: string, customTitle?: string) {
    const tab = makeTab(kind, projectId);
    if (prefillContent) {
      tab.content = prefillContent;
      tab.savedContent = prefillContent;
      tab.revisions = [{ savedAt: tab.updatedAt, author: tab.author, content: prefillContent }];
    }
    if (customTitle) tab.title = customTitle;
    state.tabs.push(tab);
    state.open = true;
    if (state.splitPane && state.activeTabId) {
      state.activeSecondaryTabId = tab.id;
      tab.pane = 'secondary';
    } else {
      state.activeTabId = tab.id;
      tab.pane = 'primary';
    }
    saveState(state);
    renderAll();
  }

  function closeTab(tabId: string) {
    const tab = state.tabs.find((t) => t.id === tabId);
    if (!tab) return;
    if (tab.dirty && !window.confirm(`"${tab.title}" has unsaved changes. Close anyway?`)) return;
    const rt = terms.get(tabId);
    if (rt) {
      rt.term.dispose();
      terms.delete(tabId);
    }
    state.tabs = state.tabs.filter((t) => t.id !== tabId);
    if (state.activeTabId === tabId) state.activeTabId = state.tabs[0]?.id || null;
    if (state.activeSecondaryTabId === tabId) state.activeSecondaryTabId = state.tabs.find((t) => t.id !== state.activeTabId)?.id || null;
    saveState(state);
    renderAll();
  }

  function activateTab(tabId: string, pane: 'primary' | 'secondary' = 'primary') {
    const tab = state.tabs.find((t) => t.id === tabId);
    if (!tab) return;
    if (state.splitPane && pane === 'secondary') {
      state.activeSecondaryTabId = tabId;
    } else {
      state.activeTabId = tabId;
    }
    saveState(state);
    renderAll();
  }

  function reorderTab(srcId: string, targetId: string) {
    if (srcId === targetId) return;
    const fromIdx = state.tabs.findIndex((t) => t.id === srcId);
    const toIdx = state.tabs.findIndex((t) => t.id === targetId);
    if (fromIdx < 0 || toIdx < 0) return;
    const [moved] = state.tabs.splice(fromIdx, 1);
    state.tabs.splice(toIdx, 0, moved);
    saveState(state);
    renderTabs();
  }

  function renderTabs() {
    if (!elTabsBar) return;
    if (elBadgeCount) {
      const dirtyCount = state.tabs.filter((t) => t.dirty).length;
      elBadgeCount.textContent = state.tabs.length
        ? `${state.tabs.length}${dirtyCount ? ' ●' : ''}`
        : '';
    }
    elTabsBar.innerHTML = '';
    for (const tab of state.tabs) {
      const isPrimary = tab.id === state.activeTabId;
      const isSecondary = state.splitPane && tab.id === state.activeSecondaryTabId;
      const item = document.createElement('div');
      item.className = `ws-tab ${isPrimary || isSecondary ? 'is-active' : ''}`;
      item.setAttribute('role', 'tab');
      item.setAttribute('aria-selected', isPrimary || isSecondary ? 'true' : 'false');
      item.setAttribute('draggable', 'true');
      item.dataset.tabId = tab.id;
      item.title = `${tab.title} (${getProjectLabel(tab.projectId)}) — drag or Alt+←/→ to reorder`;

      item.addEventListener('dragstart', () => {
        draggedTabId = tab.id;
        item.classList.add('is-dragging');
      });
      item.addEventListener('dragend', () => {
        draggedTabId = null;
        item.classList.remove('is-dragging');
      });
      item.addEventListener('dragover', (e) => e.preventDefault());
      item.addEventListener('drop', (e) => {
        e.preventDefault();
        if (draggedTabId) reorderTab(draggedTabId, tab.id);
      });

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ws-tab__btn';
      btn.textContent = `${TAB_ICONS[tab.kind]} ${tab.title}${tab.dirty ? ' ●' : ''}`;
      btn.addEventListener('click', (e) => {
        activateTab(tab.id, e.shiftKey && state.splitPane ? 'secondary' : 'primary');
      });
      btn.addEventListener('keydown', (e) => {
        if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
          e.preventDefault();
          const idx = state.tabs.findIndex((t) => t.id === tab.id);
          const nextIdx = e.key === 'ArrowLeft' ? Math.max(0, idx - 1) : Math.min(state.tabs.length - 1, idx + 1);
          if (nextIdx !== idx) {
            reorderTab(tab.id, state.tabs[nextIdx].id);
            const focusEl = elTabsBar.querySelector<HTMLButtonElement>(`[data-tab-id="${tab.id}"] .ws-tab__btn`);
            focusEl?.focus();
          }
        }
      });

      const close = document.createElement('button');
      close.type = 'button';
      close.className = 'ws-tab__close';
      close.setAttribute('aria-label', `Close ${tab.title}`);
      close.textContent = '×';
      close.addEventListener('click', () => closeTab(tab.id));

      item.appendChild(btn);
      item.appendChild(close);
      elTabsBar.appendChild(item);
    }
  }

  function writePrompt(rt: TermRuntime, projId: string) {
    rt.term.write(`\r\n\x1b[36m${state.profileId}@${projId}\x1b[0m\x1b[90m [sandbox:off]\x1b[0m> `);
  }

  function executeSafeCommand(rt: TermRuntime, tab: WorkspaceTab, raw: string) {
    const line = raw.trim();
    if (!line) return;
    rt.history.push(line);
    rt.historyIdx = rt.history.length;
    rt.transcript.push(`$ ${line}`);

    const parts = line.split(/\s+/);
    const cmd = parts[0].toLowerCase();
    const arg = parts.slice(1).join(' ').toLowerCase();
    let summary = 'ok';

    const out = (msg: string, ansi = '') => {
      const safe = redactSecrets(msg);
      rt.transcript.push(safe);
      rt.term.writeln(`${ansi}${safe}${ansi ? '\x1b[0m' : ''}`);
    };

    if (BLOCKED_SHELL_CMDS.has(cmd)) {
      summary = 'blocked (no host shell)';
      out(`ERROR: "${cmd}" requires an isolated backend container sandbox.`, '\x1b[31m');
      out('Host OS shell access is intentionally disabled for security.', '\x1b[33m');
      out('See /operations/terminal-sandbox/ for the backend setup checklist.', '\x1b[90m');
    } else if (cmd === 'help') {
      out('Safe client-side Hub CLI (no host shell connected):', '\x1b[36m');
      out('  help | status | sandbox | whoami | date | stats | clear');
      out('  ls | oska | eozkahq | indep | search <term>');
      out('  info <id> | open <id> | left [id] | graph | candidates');
    } else if (cmd === 'status' || cmd === 'sandbox') {
      out('Backend Sandbox : DISCONNECTED (Not Configured)', '\x1b[33m');
      out('Execution Mode  : Client-side read-only Hub CLI');
      out(`Active Profile  : ${state.profileId} (local persistence scope)`);
      out(`Project Context : ${getProjectLabel(tab.projectId)} (${tab.projectId})`);
      out('Required Next   : OIDC + isolated container gateway (/operations/terminal-sandbox/)');
    } else if (cmd === 'whoami') {
      out(`${state.profileId} (local workspace profile; OIDC auth not yet enabled)`);
    } else if (cmd === 'date') {
      out(new Date().toISOString());
    } else if (cmd === 'clear') {
      rt.term.clear();
      rt.transcript = [];
      summary = 'cleared';
    } else if (cmd === 'stats') {
      const o = projects.filter((p) => p.category === 'oska').length;
      const e = projects.filter((p) => p.category === 'eozkahq').length;
      const i = projects.filter((p) => p.category === 'independent').length;
      out(`Projects: ${projects.length} total | OSKA: ${o} | eOzkahq: ${e} | Independent: ${i}`);
    } else if (cmd === 'ls' || cmd === 'projects') {
      projects.forEach((p) => out(`${p.id.padEnd(18)} [${p.category}] ${p.stage} (${p.pushed})`));
    } else if (cmd === 'oska' || cmd === 'eozkahq' || cmd === 'indep' || cmd === 'independent') {
      const key = cmd === 'indep' ? 'independent' : cmd;
      projects.filter((p) => p.category === key).forEach((p) => out(`${p.id.padEnd(18)} ${p.stage} · ${p.repoFullName}`));
    } else if (cmd === 'search') {
      if (!arg) out('Usage: search <term>', '\x1b[90m');
      else {
        const hits = projects.filter((p) => `${p.id} ${p.name} ${p.repoFullName} ${p.stage}`.toLowerCase().includes(arg));
        if (!hits.length) out(`No matches for "${arg}".`, '\x1b[90m');
        else hits.forEach((p) => out(`${p.id.padEnd(18)} ${p.name} (${p.category})`));
      }
    } else if (cmd === 'info') {
      const p = projects.find((x) => x.id === arg || x.name.toLowerCase() === arg);
      if (!p) out(`Not found: ${arg}. Run "ls" to see IDs.`, '\x1b[33m');
      else {
        out(`${p.name} — ${p.repoFullName}`, '\x1b[1m');
        out(`  Category   : ${p.category} | Visibility: ${p.visibility}`);
        out(`  Stage      : ${p.stage}`);
        out(`  Last Push  : ${p.pushed} | Verified: ${p.lastVerified}`);
      }
    } else if (cmd === 'open') {
      const p = projects.find((x) => x.id === arg || x.name.toLowerCase() === arg);
      if (!p) out(`Not found: ${arg}.`, '\x1b[33m');
      else window.location.href = `/projects/${p.id}/`;
    } else if (cmd === 'left') {
      if (!arg) window.location.href = '/whats-left/';
      else {
        const p = projects.find((x) => x.id === arg || x.name.toLowerCase() === arg);
        if (!p) out(`Not found: ${arg}.`, '\x1b[33m');
        else window.location.href = `/projects/${p.id}/whats-left/`;
      }
    } else if (cmd === 'graph') {
      window.location.href = '/graph/';
    } else if (cmd === 'candidates') {
      window.location.href = '/research/candidates/';
    } else {
      summary = 'unknown';
      out(`Unknown command "${cmd}". Type "help" for available Hub CLI commands.`, '\x1b[90m');
    }

    state.commandLog.push({ ts: nowIso(), projectId: tab.projectId, cmd: redactSecrets(line), summary });
    if (state.commandLog.length > 100) state.commandLog = state.commandLog.slice(-100);
    saveState(state);
  }

  function createOrAttachTerminal(host: HTMLElement, tab: WorkspaceTab) {
    let rt = terms.get(tab.id);
    if (!rt) {
      const term = new Terminal({
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
        fontSize: 13,
        cursorBlink: true,
        scrollback: 1000,
        theme: {
          background: '#0b1120',
          foreground: '#e2e8f0',
          cursor: '#38bdf8',
          selectionBackground: '#1e3a5f',
        },
      });
      const fit = new FitAddon();
      term.loadAddon(fit);
      const hostEl = document.createElement('div');
      hostEl.className = 'ws-xterm-inner';

      rt = {
        term,
        fit,
        hostEl,
        opened: false,
        inputBuf: '',
        history: [],
        historyIdx: 0,
        transcript: [],
      };

      term.writeln('\x1b[1;36mProject Knowledge Hub — Embedded xterm.js Terminal\x1b[0m');
      term.writeln('\x1b[33m● Backend Sandbox: DISCONNECTED (Not Configured)\x1b[0m');
      term.writeln('\x1b[90mNo host shell is attached. Safe client-side Hub CLI active. Type "help" or "sandbox".\x1b[0m');

      term.onData((data) => {
        if (!rt) return;
        if (data === '\r') {
          term.write('\r\n');
          const cmd = rt.inputBuf;
          rt.inputBuf = '';
          executeSafeCommand(rt, tab, cmd);
          writePrompt(rt, tab.projectId);
        } else if (data === '\u007F') {
          if (rt.inputBuf.length > 0) {
            rt.inputBuf = rt.inputBuf.slice(0, -1);
            term.write('\b \b');
          }
        } else if (data === '\u0003') {
          term.write('^C');
          rt.inputBuf = '';
          writePrompt(rt, tab.projectId);
        } else if (data === '\x1b[A') {
          if (rt.history.length > 0) {
            rt.historyIdx = Math.max(0, rt.historyIdx - 1);
            while (rt.inputBuf.length > 0) {
              rt.inputBuf = rt.inputBuf.slice(0, -1);
              term.write('\b \b');
            }
            rt.inputBuf = rt.history[rt.historyIdx] || '';
            term.write(rt.inputBuf);
          }
        } else if (data === '\x1b[B') {
          if (rt.history.length > 0) {
            rt.historyIdx = Math.min(rt.history.length, rt.historyIdx + 1);
            while (rt.inputBuf.length > 0) {
              rt.inputBuf = rt.inputBuf.slice(0, -1);
              term.write('\b \b');
            }
            rt.inputBuf = rt.history[rt.historyIdx] || '';
            term.write(rt.inputBuf);
          }
        } else if (data >= ' ' && data !== '\x7f') {
          rt.inputBuf += data;
          term.write(data);
        }
      });

      terms.set(tab.id, rt);
    }

    host.innerHTML = '';
    host.appendChild(rt.hostEl);
    if (!rt.opened) {
      rt.term.open(rt.hostEl);
      rt.opened = true;
      writePrompt(rt, tab.projectId);
    }
    window.requestAnimationFrame(() => {
      try {
        rt?.fit.fit();
      } catch {}
    });
    return rt;
  }

  function renderPane(container: HTMLElement | null, tabId: string | null) {
    if (!container) return;
    container.innerHTML = '';
    const tab = tabId ? state.tabs.find((t) => t.id === tabId) : null;
    if (!tab) {
      const empty = document.createElement('div');
      empty.className = 'ws-empty';
      empty.innerHTML = `<p>No tab open in this pane.</p><p style="font-size:0.8rem;opacity:0.75;">Use the <strong>+</strong> buttons above to open a Notepad, <code>xterm.js</code> Terminal, Research tab, Command Log, or Demo Workspace.</p>`;
      container.appendChild(empty);
      return;
    }

    // Header toolbar shared across tabs
    const toolbar = document.createElement('div');
    toolbar.className = 'ws-pane-toolbar';

    const titleInput = document.createElement('input');
    titleInput.type = 'text';
    titleInput.className = 'ws-title-input';
    titleInput.value = tab.title;
    titleInput.setAttribute('aria-label', 'Tab title');
    titleInput.addEventListener('change', () => {
      tab.title = titleInput.value.trim() || 'Untitled';
      saveState(state);
      renderTabs();
    });

    const projSelect = document.createElement('select');
    projSelect.className = 'ws-select';
    projSelect.setAttribute('aria-label', 'Linked project');
    const globalOpt = new Option('Global Hub', 'global', false, tab.projectId === 'global');
    projSelect.add(globalOpt);
    projects.forEach((p) => projSelect.add(new Option(p.name, p.id, false, tab.projectId === p.id)));
    projSelect.addEventListener('change', () => {
      tab.projectId = projSelect.value;
      saveState(state);
      renderTabs();
    });

    toolbar.appendChild(titleInput);
    toolbar.appendChild(projSelect);

    // HISTORY TAB
    if (tab.kind === 'history') {
      container.appendChild(toolbar);
      const wrap = document.createElement('div');
      wrap.className = 'ws-history-body';
      const rows = tab.projectId === 'global'
        ? state.commandLog
        : state.commandLog.filter((l) => l.projectId === tab.projectId);
      if (!rows.length) {
        wrap.innerHTML = `<p class="ws-muted">No commands logged for <strong>${getProjectLabel(tab.projectId)}</strong> yet.</p>`;
      } else {
        const list = document.createElement('ul');
        list.className = 'ws-history-list';
        rows.slice().reverse().forEach((entry) => {
          const li = document.createElement('li');
          li.textContent = `[${entry.ts}] (${entry.projectId}) $ ${entry.cmd} — ${entry.summary}`;
          list.appendChild(li);
        });
        wrap.appendChild(list);
      }
      container.appendChild(wrap);
      return;
    }

    // TERMINAL TAB (REAL xterm.js)
    if (tab.kind === 'terminal') {
      const status = document.createElement('span');
      status.className = 'ws-term-status';
      status.textContent = '● Sandbox Disconnected';
      status.title = 'Isolated backend container runtime not configured — safe read-only Hub CLI active.';
      toolbar.appendChild(status);

      const btnClear = document.createElement('button');
      btnClear.type = 'button';
      btnClear.className = 'ws-mini-btn';
      btnClear.textContent = 'Clear';

      const btnInterrupt = document.createElement('button');
      btnInterrupt.type = 'button';
      btnInterrupt.className = 'ws-mini-btn';
      btnInterrupt.textContent = 'Ctrl+C';

      const btnRestart = document.createElement('button');
      btnRestart.type = 'button';
      btnRestart.className = 'ws-mini-btn';
      btnRestart.textContent = 'Restart';

      const btnAttach = document.createElement('button');
      btnAttach.type = 'button';
      btnAttach.className = 'ws-mini-btn';
      btnAttach.textContent = 'Attach → Note';

      toolbar.append(btnClear, btnInterrupt, btnRestart, btnAttach);
      container.appendChild(toolbar);

      const termBanner = document.createElement('div');
      termBanner.className = 'ws-sandbox-banner';
      termBanner.innerHTML = `<strong>Backend Terminal Sandbox: Disabled (Not Configured).</strong> No host shell is connected. OS commands are refused; see <a href="/operations/terminal-sandbox/">Sandbox Architecture</a>.`;
      container.appendChild(termBanner);

      const host = document.createElement('div');
      host.className = 'ws-xterm-host';
      container.appendChild(host);

      const rt = createOrAttachTerminal(host, tab);

      btnClear.addEventListener('click', () => {
        rt.term.clear();
        rt.transcript = [];
      });
      btnInterrupt.addEventListener('click', () => {
        rt.term.write('^C');
        rt.inputBuf = '';
        writePrompt(rt, tab.projectId);
      });
      btnRestart.addEventListener('click', () => {
        rt.term.clear();
        rt.inputBuf = '';
        rt.term.writeln('\x1b[36mSession restarted (safe client-side Hub CLI).\x1b[0m');
        writePrompt(rt, tab.projectId);
      });
      btnAttach.addEventListener('click', () => {
        const body = `# Terminal Output — ${getProjectLabel(tab.projectId)}\n\n\`\`\`text\n${redactSecrets(rt.transcript.join('\n') || '(no output captured)')}\n\`\`\`\n`;
        openTab('notepad', tab.projectId, body, `${getProjectLabel(tab.projectId)} Term Log`);
      });
      return;
    }

    // NOTEPAD / RESEARCH / DEMO TAB
    const linkSelect = document.createElement('select');
    linkSelect.className = 'ws-select';
    linkSelect.setAttribute('aria-label', 'Wiki entry type');
    Object.entries(NOTE_LINK_LABELS).forEach(([k, v]) => linkSelect.add(new Option(v, k, false, tab.linkType === k)));
    linkSelect.addEventListener('change', () => {
      tab.linkType = linkSelect.value as NoteLinkType;
      saveState(state);
    });

    const modeSelect = document.createElement('select');
    modeSelect.className = 'ws-select';
    modeSelect.setAttribute('aria-label', 'Editor view mode');
    ['write', 'split', 'preview'].forEach((m) => modeSelect.add(new Option(m.charAt(0).toUpperCase() + m.slice(1), m, false, tab.noteMode === m)));
    modeSelect.addEventListener('change', () => {
      tab.noteMode = modeSelect.value as 'write' | 'split' | 'preview';
      saveState(state);
      renderPane(container, tab.id);
    });

    const btnSave = document.createElement('button');
    btnSave.type = 'button';
    btnSave.className = 'ws-mini-btn';
    btnSave.textContent = 'Save';

    const btnCopy = document.createElement('button');
    btnCopy.type = 'button';
    btnCopy.className = 'ws-mini-btn';
    btnCopy.textContent = 'Copy';

    const btnExport = document.createElement('button');
    btnExport.type = 'button';
    btnExport.className = 'ws-mini-btn';
    btnExport.textContent = 'Export .md';

    const btnDelete = document.createElement('button');
    btnDelete.type = 'button';
    btnDelete.className = 'ws-mini-btn ws-danger';
    btnDelete.textContent = 'Delete';

    toolbar.append(linkSelect, modeSelect, btnSave, btnCopy, btnExport, btnDelete);
    container.appendChild(toolbar);

    // Search-in-note + revision recovery bar
    const subbar = document.createElement('div');
    subbar.className = 'ws-subbar';

    const searchIn = document.createElement('input');
    searchIn.type = 'search';
    searchIn.className = 'ws-note-search';
    searchIn.placeholder = 'Find in note…';
    searchIn.setAttribute('aria-label', 'Search inside note');

    const searchStatus = document.createElement('span');
    searchStatus.className = 'ws-muted';
    searchStatus.setAttribute('aria-live', 'polite');

    const revSelect = document.createElement('select');
    revSelect.className = 'ws-select';
    revSelect.setAttribute('aria-label', 'Previous versions');
    revSelect.add(new Option(`Versions (${tab.revisions.length})`, ''));
    tab.revisions.forEach((r, i) => revSelect.add(new Option(`${r.savedAt.slice(11, 19)} · ${r.author} (${r.content.length}c)`, String(i))));

    const metaSpan = document.createElement('span');
    metaSpan.className = 'ws-muted';
    metaSpan.textContent = `${tab.dirty ? '● Unsaved draft' : 'Saved'} · ${tab.author} · ${tab.updatedAt}`;

    subbar.append(searchIn, searchStatus, revSelect, metaSpan);
    container.appendChild(subbar);

    // Body: Write / Split / Preview
    const body = document.createElement('div');
    body.className = `ws-note-body mode-${tab.noteMode}`;

    const textarea = document.createElement('textarea');
    textarea.className = 'ws-textarea';
    textarea.value = tab.content;
    textarea.setAttribute('aria-label', `${tab.title} Markdown editor`);

    const preview = document.createElement('div');
    preview.className = 'ws-preview';
    preview.setAttribute('aria-label', 'Rendered Markdown preview');
    preview.innerHTML = renderSafeMarkdown(tab.content);

    if (tab.noteMode !== 'preview') body.appendChild(textarea);
    if (tab.noteMode !== 'write') body.appendChild(preview);
    container.appendChild(body);

    textarea.addEventListener('input', () => {
      tab.content = textarea.value;
      tab.dirty = tab.content !== tab.savedContent;
      tab.updatedAt = nowIso();
      tab.author = state.profileId;
      metaSpan.textContent = `${tab.dirty ? '● Unsaved draft' : 'Saved'} · ${tab.author} · ${tab.updatedAt}`;
      if (tab.noteMode !== 'write') preview.innerHTML = renderSafeMarkdown(tab.content);
      renderTabs();
      schedulePersist();
    });

    textarea.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        commitSave(tab, true);
        metaSpan.textContent = `Saved · ${tab.author} · ${tab.updatedAt}`;
      }
    });

    btnSave.addEventListener('click', () => {
      commitSave(tab, true);
      renderPane(container, tab.id);
    });

    btnCopy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(tab.content);
        btnCopy.textContent = 'Copied!';
        window.setTimeout(() => (btnCopy.textContent = 'Copy'), 1200);
      } catch {}
    });

    btnExport.addEventListener('click', () => {
      const md = buildWikiExportMarkdown({
        title: tab.title,
        projectId: tab.projectId,
        linkType: tab.linkType,
        author: state.profileId,
        updatedAt: nowIso(),
        content: tab.content,
      });
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${tab.projectId}-${tab.linkType}.md`;
      a.click();
      URL.revokeObjectURL(url);
    });

    btnDelete.addEventListener('click', () => {
      if (window.confirm(`Delete "${tab.title}" permanently?`)) {
        tab.dirty = false;
        closeTab(tab.id);
      }
    });

    searchIn.addEventListener('input', () => {
      const q = searchIn.value.toLowerCase();
      if (!q) {
        searchStatus.textContent = '';
        return;
      }
      const text = textarea.value.toLowerCase();
      let count = 0;
      let pos = text.indexOf(q);
      while (pos !== -1) {
        count++;
        pos = text.indexOf(q, pos + q.length);
      }
      searchStatus.textContent = `${count} match${count === 1 ? '' : 'es'}`;
    });

    searchIn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const q = searchIn.value.toLowerCase();
        if (!q) return;
        const text = textarea.value.toLowerCase();
        const prev = searchCursor.get(tab.id) ?? -1;
        let idx = text.indexOf(q, prev + 1);
        if (idx === -1) idx = text.indexOf(q, 0);
        if (idx !== -1) {
          searchCursor.set(tab.id, idx);
          textarea.focus();
          textarea.setSelectionRange(idx, idx + q.length);
        }
      }
    });

    revSelect.addEventListener('change', () => {
      const i = Number(revSelect.value);
      const rev = tab.revisions[i];
      if (!rev) return;
      if (window.confirm(`Restore revision from ${rev.savedAt} (${rev.author})?`)) {
        tab.content = rev.content;
        tab.dirty = true;
        saveState(state);
        renderPane(container, tab.id);
      } else {
        revSelect.value = '';
      }
    });
  }

  function renderAll() {
    if (!elPanel || !elDockToggle || !elPanesWrap || !elPrimaryPane || !elSecondaryPane) return;
    elPanel.hidden = !state.open;
    elPanel.style.height = `${state.dockHeight}px`;
    elDockToggle.setAttribute('aria-expanded', state.open ? 'true' : 'false');

    if (elProfileSel) elProfileSel.value = state.profileId;
    if (elRestoreChk) elRestoreChk.checked = state.restoreOnLoad;
    if (elSplitBtn) elSplitBtn.setAttribute('aria-pressed', state.splitPane ? 'true' : 'false');
    if (elCtxLabel) {
      const proj = detectPageProject(projects);
      elCtxLabel.textContent = proj === 'global' ? 'Global Hub' : getProjectLabel(proj);
    }

    elPanesWrap.classList.toggle('is-split', state.splitPane);
    elPrimaryPane.style.flexBasis = state.splitPane ? `${state.splitRatio}%` : '100%';
    elSecondaryPane.hidden = !state.splitPane;
    if (elSplitDivider) elSplitDivider.hidden = !state.splitPane;

    renderTabs();
    if (state.open) {
      renderPane(elPrimaryPane, state.activeTabId);
      if (state.splitPane) renderPane(elSecondaryPane, state.activeSecondaryTabId);
    }
  }

  // Dock toggle & controls
  elDockToggle?.addEventListener('click', () => {
    state.open = !state.open;
    if (state.open && state.tabs.length === 0) {
      const t = makeTab('notepad');
      state.tabs.push(t);
      state.activeTabId = t.id;
    }
    saveState(state);
    renderAll();
  });

  elCloseBtn?.addEventListener('click', () => {
    state.open = false;
    saveState(state);
    renderAll();
  });

  elSplitBtn?.addEventListener('click', () => {
    state.splitPane = !state.splitPane;
    if (state.splitPane && !state.activeSecondaryTabId) {
      state.activeSecondaryTabId = state.tabs.find((t) => t.id !== state.activeTabId)?.id || null;
    }
    saveState(state);
    renderAll();
  });

  elRestoreChk?.addEventListener('change', () => {
    state.restoreOnLoad = Boolean(elRestoreChk.checked);
    saveState(state);
  });

  elProfileSel?.addEventListener('change', () => {
    saveState(state);
    terms.forEach((rt) => rt.term.dispose());
    terms.clear();
    const nextProfile = elProfileSel.value;
    try {
      localStorage.setItem(ACTIVE_PROFILE_KEY, nextProfile);
    } catch {}
    state = loadState(nextProfile);
    state.open = true;
    renderAll();
  });

  document.querySelectorAll<HTMLButtonElement>('[data-ws-new]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const kind = btn.dataset.wsNew as WorkspaceTabKind;
      openTab(kind);
    });
  });

  // Top edge height resize
  elResizeTop?.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = state.dockHeight;
    const onMove = (ev: PointerEvent) => {
      const nextH = Math.max(240, Math.min(Math.floor(window.innerHeight * 0.78), startH + (startY - ev.clientY)));
      state.dockHeight = nextH;
      if (elPanel) elPanel.style.height = `${nextH}px`;
      terms.forEach((rt) => {
        try {
          rt.fit.fit();
        } catch {}
      });
    };
    const onUp = () => {
      saveState(state);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  });

  // Split vertical divider resize
  elSplitDivider?.addEventListener('pointerdown', (e) => {
    if (!elPanesWrap) return;
    e.preventDefault();
    const rect = elPanesWrap.getBoundingClientRect();
    const onMove = (ev: PointerEvent) => {
      const pct = Math.max(25, Math.min(75, ((ev.clientX - rect.left) / rect.width) * 100));
      state.splitRatio = Math.round(pct);
      if (elPrimaryPane) elPrimaryPane.style.flexBasis = `${state.splitRatio}%`;
      terms.forEach((rt) => {
        try {
          rt.fit.fit();
        } catch {}
      });
    };
    const onUp = () => {
      saveState(state);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  });

  // Expose public API for Project pages and /workspace/ page
  (window as unknown as {
    __HUB_WORKSPACE__: {
      openTab: (kind: WorkspaceTabKind, projectId?: string) => void;
    };
  }).__HUB_WORKSPACE__ = {
    openTab: (kind: WorkspaceTabKind, projectId?: string) => openTab(kind, projectId),
  };

  // Wire project quick-launch buttons if present
  document.querySelectorAll<HTMLButtonElement>('[data-ws-project-launch]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const kind = btn.dataset.wsProjectLaunch as WorkspaceTabKind;
      const proj = btn.dataset.wsProjectId || undefined;
      openTab(kind, proj);
    });
  });

  renderAll();
}

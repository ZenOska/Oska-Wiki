/**
 * OSKA Wiki Custom Popover Select (Linear / Radix-grade, zero dependencies)
 * Progressively enhances any `<select class="ide-select">` while preserving
 * native FormData submission, `.value` reads, and `change` events.
 *
 * Features:
 * - Portaled to document.body (never clipped by scrolling modals)
 * - Smart viewport flip (opens above trigger when space below is tight)
 * - Automatic search box when > 7 options
 * - Status color dots for known status/health values + checkmark on selected row
 * - Full keyboard nav (ArrowUp/Down/Home/End/Enter/Space/Escape) & ARIA roles
 */

const CHECK_SVG =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';
const CHEVRON_SVG =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>';
const SEARCH_SVG =
  '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>';

const STATUS_DOT_MAP: Record<string, string> = {
  active: 'var(--status-ok)',
  healthy: 'var(--status-ok)',
  complete: 'var(--status-ok)',
  research: 'var(--accent)',
  planned: 'var(--accent)',
  idea: '#a78bfa',
  maintenance: '#38bdf8',
  paused: 'var(--status-warn)',
  'at-risk': 'var(--status-warn)',
  blocked: 'var(--status-danger)',
  archived: 'var(--status-neutral)',
  __hide__: 'var(--status-danger)',
};

interface ActivePopover {
  select: HTMLSelectElement;
  trigger: HTMLButtonElement;
  el: HTMLDivElement;
  cleanup: () => void;
}

let activePopover: ActivePopover | null = null;
const boundMap = new WeakMap<HTMLSelectElement, { trigger: HTMLButtonElement; sync: () => void }>();

function dotColorFor(value: string): string | null {
  const key = String(value || '').trim().toLowerCase();
  return STATUS_DOT_MAP[key] || null;
}

export function closeActiveSelect(returnFocus = false) {
  if (!activePopover) return;
  const { trigger, el, cleanup } = activePopover;
  activePopover = null;
  cleanup();
  el.remove();
  trigger.setAttribute('aria-expanded', 'false');
  trigger.classList.remove('is-open');
  if (returnFocus) trigger.focus();
}

function renderTriggerContent(select: HTMLSelectElement, trigger: HTMLButtonElement) {
  const selected = select.options[select.selectedIndex] || select.options[0];
  const label = selected ? selected.textContent || '' : '';
  const val = selected ? selected.value : '';
  const dot = dotColorFor(val);
  const isMuted = !val;

  trigger.innerHTML = '';
  const main = document.createElement('span');
  main.className = 'cselect-trigger__main';
  if (dot) {
    const dotEl = document.createElement('span');
    dotEl.className = 'cselect-dot';
    dotEl.style.background = dot;
    dotEl.setAttribute('aria-hidden', 'true');
    main.appendChild(dotEl);
  }
  const textEl = document.createElement('span');
  textEl.className = `cselect-trigger__label ${isMuted ? 'is-placeholder' : ''}`;
  textEl.textContent = label;
  main.appendChild(textEl);

  const chev = document.createElement('span');
  chev.className = 'cselect-trigger__chev';
  chev.innerHTML = CHEVRON_SVG;

  trigger.appendChild(main);
  trigger.appendChild(chev);
  trigger.disabled = select.disabled;
}

function openPopoverFor(select: HTMLSelectElement, trigger: HTMLButtonElement) {
  if (activePopover?.select === select) {
    closeActiveSelect(true);
    return;
  }
  closeActiveSelect(false);
  if (select.disabled) return;

  const opts = Array.from(select.options);
  const searchable = opts.length > 7;
  const pop = document.createElement('div');
  pop.className = 'cselect-popover';
  pop.setAttribute('role', 'listbox');
  if (select.getAttribute('aria-label')) pop.setAttribute('aria-label', select.getAttribute('aria-label')!);

  let filterInput: HTMLInputElement | null = null;
  if (searchable) {
    const searchWrap = document.createElement('div');
    searchWrap.className = 'cselect-search';
    searchWrap.innerHTML = SEARCH_SVG;
    filterInput = document.createElement('input');
    filterInput.type = 'search';
    filterInput.className = 'cselect-search__input';
    filterInput.placeholder = 'Filter…';
    filterInput.autocomplete = 'off';
    searchWrap.appendChild(filterInput);
    pop.appendChild(searchWrap);
  }

  const listEl = document.createElement('div');
  listEl.className = 'cselect-list';
  pop.appendChild(listEl);

  let activeIdx = Math.max(0, opts.findIndex((o) => o.value === select.value));
  let filteredOpts = opts;

  const selectOption = (opt: HTMLOptionElement) => {
    if (opt.disabled) return;
    const changed = select.value !== opt.value;
    select.value = opt.value;
    renderTriggerContent(select, trigger);
    closeActiveSelect(true);
    if (changed) {
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
  };

  const renderOptions = () => {
    const q = (filterInput?.value || '').trim().toLowerCase();
    filteredOpts = q
      ? opts.filter((o) => (o.textContent || '').toLowerCase().includes(q) || o.value.toLowerCase().includes(q))
      : opts;
    if (activeIdx >= filteredOpts.length) activeIdx = Math.max(0, filteredOpts.length - 1);
    listEl.innerHTML = '';

    if (filteredOpts.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'cselect-empty';
      empty.textContent = 'No matching options';
      listEl.appendChild(empty);
      return;
    }

    filteredOpts.forEach((opt, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isSelected = opt.value === select.value;
      const isFocused = idx === activeIdx;
      btn.className = `cselect-option ${isSelected ? 'is-selected' : ''} ${isFocused ? 'is-focused' : ''}`;
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      if (opt.disabled) btn.disabled = true;

      const left = document.createElement('span');
      left.className = 'cselect-option__main';
      const dot = dotColorFor(opt.value);
      if (dot) {
        const dotEl = document.createElement('span');
        dotEl.className = 'cselect-dot';
        dotEl.style.background = dot;
        dotEl.setAttribute('aria-hidden', 'true');
        left.appendChild(dotEl);
      }
      const txt = document.createElement('span');
      txt.className = 'cselect-option__label';
      txt.textContent = opt.textContent || '';
      left.appendChild(txt);

      const check = document.createElement('span');
      check.className = 'cselect-option__check';
      check.innerHTML = isSelected ? CHECK_SVG : '';

      btn.appendChild(left);
      btn.appendChild(check);
      btn.addEventListener('mouseenter', () => {
        activeIdx = idx;
        listEl.querySelectorAll('.cselect-option').forEach((n, i) => n.classList.toggle('is-focused', i === activeIdx));
      });
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        selectOption(opt);
      });
      listEl.appendChild(btn);
    });

    const focusedEl = listEl.querySelector<HTMLElement>('.cselect-option.is-focused');
    focusedEl?.scrollIntoView({ block: 'nearest' });
  };

  renderOptions();
  document.body.appendChild(pop);

  // Position smartly (flip upward if space below is limited!)
  const positionPopover = () => {
    const rect = trigger.getBoundingClientRect();
    const popWidth = Math.max(rect.width, 190);
    const maxW = Math.min(popWidth, window.innerWidth - 16);
    pop.style.width = `${maxW}px`;
    const estH = Math.min(pop.scrollHeight || 260, 290);
    const spaceBelow = window.innerHeight - rect.bottom - 10;
    const spaceAbove = rect.top - 10;
    const openUp = spaceBelow < Math.min(estH, 180) && spaceAbove > spaceBelow;

    const left = Math.max(8, Math.min(rect.left, window.innerWidth - maxW - 8));
    pop.style.left = `${left}px`;
    if (openUp) {
      pop.style.top = 'auto';
      pop.style.bottom = `${window.innerHeight - rect.top + 5}px`;
      pop.classList.add('is-top');
    } else {
      pop.style.bottom = 'auto';
      pop.style.top = `${rect.bottom + 5}px`;
      pop.classList.remove('is-top');
    }
  };
  positionPopover();

  trigger.setAttribute('aria-expanded', 'true');
  trigger.classList.add('is-open');

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeActiveSelect(true);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filteredOpts.length) {
        activeIdx = (activeIdx + 1) % filteredOpts.length;
        renderOptions();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filteredOpts.length) {
        activeIdx = (activeIdx - 1 + filteredOpts.length) % filteredOpts.length;
        renderOptions();
      }
    } else if (e.key === 'Home') {
      e.preventDefault();
      activeIdx = 0;
      renderOptions();
    } else if (e.key === 'End') {
      e.preventDefault();
      activeIdx = Math.max(0, filteredOpts.length - 1);
      renderOptions();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredOpts[activeIdx]) selectOption(filteredOpts[activeIdx]);
    } else if (e.key === 'Tab') {
      closeActiveSelect(false);
    }
  };

  const onDocMouseDown = (e: MouseEvent) => {
    const t = e.target as Node;
    if (!pop.contains(t) && !trigger.contains(t)) {
      closeActiveSelect(false);
    }
  };

  const onScrollOrResize = (e: Event) => {
    if (e.type === 'scroll' && pop.contains(e.target as Node)) return;
    positionPopover();
  };

  filterInput?.addEventListener('input', () => {
    activeIdx = 0;
    renderOptions();
    positionPopover();
  });

  document.addEventListener('mousedown', onDocMouseDown, true);
  document.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('resize', onScrollOrResize);
  window.addEventListener('scroll', onScrollOrResize, true);

  activePopover = {
    select,
    trigger,
    el: pop,
    cleanup: () => {
      document.removeEventListener('mousedown', onDocMouseDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    },
  };

  if (filterInput) {
    filterInput.focus();
  }
}

export function syncCustomSelect(select: HTMLSelectElement) {
  const entry = boundMap.get(select);
  if (entry) entry.sync();
}

export function enhanceSelects(root: ParentNode = document) {
  const selects = Array.from(root.querySelectorAll<HTMLSelectElement>('select.ide-select'));
  for (const select of selects) {
    const existing = boundMap.get(select);
    if (existing) {
      existing.sync();
      continue;
    }

    const wrap = document.createElement('div');
    wrap.className = 'cselect';
    // Carry inline flex/width styles cleanly onto wrapper
    if (select.style.flex) { wrap.style.flex = select.style.flex; select.style.flex = ''; }
    if (select.style.minWidth) { wrap.style.minWidth = select.style.minWidth; select.style.minWidth = ''; }
    if (select.style.maxWidth) { wrap.style.maxWidth = select.style.maxWidth; select.style.maxWidth = ''; }
    if (select.style.width) { wrap.style.width = select.style.width; select.style.width = ''; }

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'cselect-trigger';
    trigger.setAttribute('role', 'combobox');
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    if (select.getAttribute('aria-label')) {
      trigger.setAttribute('aria-label', select.getAttribute('aria-label')!);
    }

    select.parentNode?.insertBefore(wrap, select);
    wrap.appendChild(select);
    wrap.appendChild(trigger);
    select.classList.add('cselect-native');
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');

    const sync = () => renderTriggerContent(select, trigger);
    boundMap.set(select, { trigger, sync });
    sync();

    trigger.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openPopoverFor(select, trigger);
    });
    trigger.addEventListener('keydown', (e) => {
      if (['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
        e.preventDefault();
        openPopoverFor(select, trigger);
      }
    });
    select.addEventListener('change', sync);
  }
}

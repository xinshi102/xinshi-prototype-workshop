import { ICONS, renderIcon } from './icons.js';

export function createIconPicker({ mount, selectEl, onSelect }) {
  if (!mount || !selectEl) return { sync() {}, close() {} };
  selectEl.hidden = true;

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'icon-picker-trigger';
  trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-haspopup', 'dialog');

  const popover = document.createElement('div');
  popover.className = 'icon-picker-popover';
  popover.setAttribute('role', 'dialog');
  popover.setAttribute('aria-label', '选择图标');
  popover.hidden = true;

  const search = document.createElement('input');
  search.type = 'search';
  search.className = 'icon-picker-search';
  search.placeholder = '搜索图标（如：搜索 / mail / table）';

  const grid = document.createElement('div');
  grid.className = 'icon-picker-grid';

  popover.append(search, grid);
  mount.replaceChildren(trigger, popover);

  let activeKey = selectEl.value || 'spark';
  let open = false;

  function renderGrid(query = '') {
    const q = query.trim().toLowerCase();
    const entries = Object.entries(ICONS).filter(([key, meta]) => {
      if (!q) return true;
      return key.toLowerCase().includes(q) ||
        meta.label.toLowerCase().includes(q) ||
        (meta.tags || '').toLowerCase().includes(q);
    });
    if (!entries.length) {
      const empty = document.createElement('p');
      empty.className = 'hint icon-picker-empty';
      empty.textContent = '没有匹配的图标';
      grid.replaceChildren(empty);
      return;
    }
    grid.replaceChildren(...entries.map(([key, meta]) => {
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'icon-picker-cell';
      cell.title = `${meta.label} (${key})`;
      cell.setAttribute('aria-label', `${meta.label} (${key})`);
      cell.setAttribute('aria-pressed', String(key === activeKey));
      cell.innerHTML = `<span class="ui-icon">${renderIcon(key)}</span>`;
      cell.onclick = () => {
        activeKey = key;
        selectEl.value = key;
        sync(key);
        close();
        onSelect(key);
      };
      return cell;
    }));
  }

  function sync(key = selectEl.value || 'spark') {
    activeKey = Object.hasOwn(ICONS, key) ? key : 'spark';
    const meta = ICONS[activeKey];
    trigger.innerHTML = `<span class="ui-icon">${renderIcon(activeKey)}</span>` +
      `<span class="icon-picker-label">${meta.label}</span>` +
      `<span class="ui-icon icon-picker-caret">${renderIcon('chevron-down')}</span>`;
    if (open) renderGrid(search.value);
  }

  function close() {
    if (!open) return;
    open = false;
    popover.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
  }

  function toggle() {
    open = !open;
    popover.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
    if (open) {
      search.value = '';
      renderGrid('');
      search.focus();
    }
  }

  trigger.onclick = event => {
    event.stopPropagation();
    toggle();
  };
  search.oninput = () => renderGrid(search.value);
  search.onkeydown = event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      trigger.focus();
    }
  };
  popover.onclick = event => event.stopPropagation();
  document.addEventListener('pointerdown', event => {
    if (open && !mount.contains(event.target)) close();
  });

  sync(activeKey);
  return { sync, close };
}

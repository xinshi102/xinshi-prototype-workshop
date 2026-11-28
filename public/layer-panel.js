import { renderIcon } from './icons.js';

const BASE_LAYER_ID = 'base';
const eye = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" aria-hidden="true"><path d="M2.5 12s3.5-5 9.5-5 9.5 5 9.5 5-3.5 5-9.5 5-9.5-5-9.5-5Z"/><circle cx="12" cy="12" r="2.4"/></svg>';
const eyeClosed = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" aria-hidden="true"><path d="M20.5 12s-3.4 5-8.5 5c-4.9 0-8.5-5-8.5-5m16.5 2.1 1.2 1.8m-5.7.4.6 2.1m-7.7-2.1-.6 2.1M4 14.1l-1.2 1.8"/></svg>';

function button(document, action, name, control) {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = control ? 'stack-layer-control icon-button quiet' : 'stack-layer-select';
  element.dataset.layerControl = action;
  element.title = name;
  element.setAttribute('aria-label', name);
  return element;
}

function editName(row, selection, layer, onEdit) {
  if (row.querySelector('.stack-layer-name-input')) return;
  const document = row.ownerDocument;
  const input = document.createElement('input');
  input.type = 'text';
  input.value = layer.name;
  input.maxLength = 120;
  input.className = 'stack-layer-name-input';
  input.setAttribute('aria-label', '图层名称');
  selection.replaceWith(input);
  let finished = false;
  function finish(save, refocus = false) {
    if (finished) return;
    finished = true;
    const name = input.value.trim();
    input.replaceWith(selection);
    if (refocus) selection.focus({ preventScroll: true });
    if (save && name && name !== layer.name) onEdit(layer.id, { name });
  }
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('keydown', event => {
    if (event.isComposing || !['Enter', 'Escape'].includes(event.key)) return;
    event.stopPropagation();
    event.preventDefault();
    finish(event.key === 'Enter', true);
  });
  input.focus();
  input.select();
}

export function createLayerPanel(mount, { onSelect, onEdit, onMove, onRemove }) {
  const document = mount.ownerDocument;
  let previousKey;
  let selectedLayer;

  function setRowSelection(row, id) {
    const selected = String(row.dataset.stackLayerId === id);
    row.dataset.active = selected;
    row.querySelector('.stack-layer-select')?.setAttribute('aria-current', selected);
  }

  function renderLayer(layer, index, total, activeLayerId) {
    const row = document.createElement('div');
    row.className = 'stack-layer-row';
    row.dataset.stackLayerId = layer.id;
    row.dataset.hidden = String(Boolean(layer.hidden));
    row.dataset.locked = String(Boolean(layer.locked));

    const selection = button(document, 'select', '选择图层 ' + layer.name, false);
    selection.textContent = layer.name;
    selection.title = layer.name + ' · 双击或按 F2 重命名';
    selection.addEventListener('click', () => onSelect(layer.id));
    selection.addEventListener('dblclick', () => editName(row, selection, layer, onEdit));
    selection.addEventListener('keydown', event => {
      if (event.key === 'F2') {
        event.preventDefault();
        editName(row, selection, layer, onEdit);
      }
    });

    const visibility = button(document, 'visibility', (layer.hidden ? '显示图层 ' : '隐藏图层 ') + layer.name, true);
    visibility.innerHTML = layer.hidden ? eyeClosed : eye;
    visibility.addEventListener('click', () => onEdit(layer.id, { hidden: !layer.hidden }));

    const tools = document.createElement('div');
    tools.className = 'stack-layer-tools';
    const lock = button(document, 'lock', (layer.locked ? '解锁图层 ' : '锁定图层 ') + layer.name, true);
    lock.innerHTML = renderIcon(layer.locked ? 'lock' : 'unlock');
    lock.addEventListener('click', () => onEdit(layer.id, { locked: !layer.locked }));

    const raise = button(document, 'raise', '上移图层 ' + layer.name, true);
    raise.textContent = '↑';
    raise.disabled = index === total - 1;
    raise.addEventListener('click', () => onMove(layer.id, index + 1));
    const lower = button(document, 'lower', '下移图层 ' + layer.name, true);
    lower.textContent = '↓';
    lower.disabled = index === 0;
    lower.addEventListener('click', () => onMove(layer.id, index - 1));
    tools.append(lock, raise, lower);

    if (layer.id !== BASE_LAYER_ID && onRemove) {
      const remove = button(document, 'remove', '移除图层 ' + layer.name, true);
      remove.innerHTML = renderIcon('close');
      remove.title = '移除图层并将对象移回默认图层';
      remove.addEventListener('click', () => onRemove(layer.id));
      tools.append(remove);
    }
    row.append(visibility, selection, tools);
    setRowSelection(row, activeLayerId);
    return row;
  }

  return {
    draw(surface, activeLayerId) {
      const layers = surface?.layers ?? [];
      const selectedId = layers.some(layer => layer.id === activeLayerId) ? activeLayerId : BASE_LAYER_ID;
      const key = JSON.stringify([surface?.id, layers]);
      if (previousKey === key) {
        if (selectedLayer !== selectedId) {
          selectedLayer = selectedId;
          for (const row of mount.children) setRowSelection(row, selectedId);
        }
        return;
      }
      previousKey = key;
      selectedLayer = selectedId;
      const focused = mount.contains(document.activeElement) ? document.activeElement : null;
      const focusedId = focused?.closest('[data-stack-layer-id]')?.dataset.stackLayerId;
      const focusedAction = focused?.dataset.layerControl;
      const rows = layers.map((layer, index) => renderLayer(layer, index, layers.length, selectedId));
      mount.replaceChildren(...rows.reverse());
      if (focusedId && focusedAction) {
        const sameLayer = rows.find(row => row.dataset.stackLayerId === focusedId);
        const similar = sameLayer?.querySelector('[data-layer-control="' + focusedAction + '"]:not(:disabled)');
        (similar ?? sameLayer?.querySelector('.stack-layer-select'))?.focus({ preventScroll: true });
      }
    }
  };
}

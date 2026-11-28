import { ACTIONABLE_KINDS, LAYERS } from './design.js';
import { planeOf, surfacePlane } from './stacking.js';

const IS_MAC = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || navigator.userAgent || '');
const sc = (mac, win) => (IS_MAC ? mac : win);

export function createContextMenu(menuEl, deps) {
  let contextFocus;

  function dismiss(restoreFocus = false) {
    if (menuEl.hidden) return;
    menuEl.hidden = true;
    if (restoreFocus) contextFocus?.focus({ preventScroll: true });
    contextFocus = undefined;
  }

  function itemsFor(lockedObject, point) {
    const command = (label, run, options) => ({ label, run, ...options });
    const properties = (name = 'design') => {
      deps.setPane('right', true);
      deps.setInspector(name);
    };
    const activeSurface = deps.surface();
    const selectedIds = deps.getSelectedIds();

    if (lockedObject) {
      const inherited = deps.layerLocked(lockedObject.parentId) ||
        surfacePlane(activeSurface, planeOf(activeSurface, lockedObject))?.locked;
      return [[command('解锁对象', () => deps.setObjectLock(lockedObject.id, false),
        { disabled: inherited || !lockedObject.locked || Boolean(deps.variantMode()) })]];
    }
    if (!selectedIds.length) {
      const activeLayerId = deps.getActiveLayerId();
      const locked = surfacePlane(activeSurface, activeLayerId)?.locked;
      const insert = kind => () => deps.addComponent(kind, { parentId: null, layerId: activeLayerId, point });
      return [
        deps.variantMode() ? [] : [command('粘贴', () => deps.pasteObjects(point), { disabled: !deps.canPasteObjects(), shortcut: sc('⌘V', 'Ctrl+V') })],
        deps.variantMode() ? [] : ['text', 'button', 'image', 'card', 'shape'].map(kind =>
          command('插入' + LAYERS[kind].name, insert(kind), { disabled: locked })),
        [
          command('画板属性', () => properties()),
          ...(deps.isFree() ? [command('适应画板', () => deps.zoom('fit'))] : [
            command('启用自由布局', () => deps.changeLayout('free'))
          ]),
          ...(!deps.editing() ? [command('添加图层', deps.triggerAddLayer)] : [])
        ],
        [
          command('撤销', () => deps.updateHistoryPosition('undo'), { disabled: !deps.canUndo(), shortcut: sc('⌘Z', 'Ctrl+Z') }),
          command('重做', () => deps.updateHistoryPosition('redo'), { disabled: !deps.canRedo(), shortcut: sc('⇧⌘Z', 'Ctrl+Shift+Z') })
        ]
      ];
    }

    const object = deps.single();
    const editable = deps.editableSelection().length > 0;
    const copy = command('复制', () => deps.copySelection(), { disabled: !editable, shortcut: sc('⌘C', 'Ctrl+C') });
    const cut = command('剪切', () => deps.copySelection(true), { disabled: !editable, shortcut: sc('⌘X', 'Ctrl+X') });
    const duplicate = command('复制一份', deps.duplicateSelection, { shortcut: sc('⌘D', 'Ctrl+D') });
    const remove = command('删除', deps.removeSelection, { danger: true, shortcut: sc('⌫', 'Del') });
    if (object) {
      const parent = deps.byId(object.parentId);
      const chooseParent = parent && !deps.layerLocked(parent.id)
        ? [command('选中上级容器', () => deps.select([parent.id], true))] : [];
      if (deps.variantMode()) return [[copy], [command('编辑属性', () => properties()), ...chooseParent]];
      return [
        [
          ...(object.kind === 'group' ? [command('解散分组', deps.ungroup, { shortcut: sc('⇧⌘G', 'Ctrl+Shift+G') })] : []),
          ...(ACTIONABLE_KINDS.includes(object.kind) ? [
            command('编辑交互', () => properties('interaction')),
            command('连线到画板', () => properties('wiring'))
          ] : []),
          ...(object.kind === 'instance' ? [
            command('编辑主组件', () => deps.enterDefinition(object.definitionId)),
            command('脱离主组件', () => deps.detachInstance(object.id))
          ] : []),
          command('编辑属性', () => properties()),
          ...chooseParent
        ],
        [cut, copy, duplicate],
        [
          command('置顶', () => deps.changeOrder('front'), { disabled: !deps.canMoveForward() }),
          command('置底', () => deps.changeOrder('back'), { disabled: !deps.canMoveBackward() }),
          command('锁定对象', () => deps.setObjectLock(object.id, true))
        ],
        [remove]
      ];
    }

    const aligned = deps.strongSelection();
    const clear = command('取消选择', deps.resetSelection);
    if (deps.variantMode()) return [[copy, clear]];
    return [
      [command('成组', deps.groupSelection, { disabled: !aligned.length, shortcut: sc('⌘G', 'Ctrl+G'),
        title: '选中同一图层、同一容器中的可编辑对象' })],
      aligned.length ? [
        ...[
          ['左对齐', 'left'], ['水平居中', 'hcenter'], ['右对齐', 'right'],
          ['顶对齐', 'top'], ['垂直居中', 'vcenter'], ['底对齐', 'bottom']
        ].map(([label, direction]) => command(label, () => deps.alignSelection(direction))),
        ...(aligned.length >= 3 ? [
          command('水平等距', () => deps.distributeSelection('x')),
          command('垂直等距', () => deps.distributeSelection('y'))
        ] : [])
      ] : [],
      [cut, copy, duplicate, clear],
      [remove]
    ];
  }

  function open({ id, point, x, y }) {
    const activeSurface = deps.surface();
    if (!activeSurface || deps.isCanvasBusy()) return;
    dismiss();
    const hit = deps.byId(id);
    const selectedIds = deps.getSelectedIds();
    const selected = hit && selectedIds.some(item => deps.parentIsDescendant(hit.id, item));
    const locked = hit && !selected && deps.layerLocked(hit.id) ? hit : null;
    if (!selected) deps.select(hit && !locked ? [hit.id] : [], true);

    contextFocus = document.activeElement;
    const title = document.createElement('div');
    title.id = 'canvas-context-title';
    title.className = 'canvas-context-title';
    const one = deps.single();
    const currentSelected = deps.getSelectedIds();
    title.textContent = locked ? deps.layerNameIn(locked) + ' · 已锁定' : one ? deps.layerNameIn(one) :
      currentSelected.length ? '已选 ' + currentSelected.length + ' 个对象' : activeSurface.name + ' · 画板';

    const groups = itemsFor(locked, point).filter(group => group.length).map(group => {
      const items = document.createElement('div');
      items.className = 'canvas-context-group';
      items.setAttribute('role', 'group');
      for (const action of group) {
        const item = document.createElement('button');
        item.type = 'button';
        item.tabIndex = -1;
        item.setAttribute('role', 'menuitem');
        item.textContent = action.label;
        item.disabled = Boolean(action.disabled);
        if (action.title) item.title = action.title;
        if (action.danger) item.classList.add('danger');
        if (action.shortcut) {
          const hint = document.createElement('kbd');
          hint.setAttribute('aria-hidden', 'true');
          hint.textContent = action.shortcut;
          item.append(hint);
        }
        item.onclick = () => {
          dismiss(true);
          action.run();
        };
        items.append(item);
      }
      return items;
    });
    menuEl.replaceChildren(title, ...groups);
    menuEl.hidden = false;
    const margin = 8;
    const within = (anchor, size, limit) =>
      Math.max(margin, Math.min(anchor + size + margin <= limit ? anchor : anchor - size, limit - size - margin));
    menuEl.style.left = within(x, menuEl.offsetWidth, document.documentElement.clientWidth) + 'px';
    menuEl.style.top = within(y, menuEl.offsetHeight, document.documentElement.clientHeight) + 'px';
    (menuEl.querySelector('button:not(:disabled)') ?? menuEl).focus({ preventScroll: true });
  }

  function onKeydown(event) {
    if (event.key === 'Tab' || event.key === 'Escape') {
      if (event.key === 'Escape') event.preventDefault();
      dismiss(true);
      return;
    }
    const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const items = [...menuEl.querySelectorAll('button:not(:disabled)')];
    if (!items.length) return;
    const current = items.indexOf(document.activeElement);
    const next = { Home: 0, End: items.length - 1, ArrowDown: (current + 1) % items.length,
      ArrowUp: current <= 0 ? items.length - 1 : current - 1 };
    items[next[event.key]].focus();
  }

  document.addEventListener('pointerdown', event => {
    if (!menuEl.contains(event.target)) dismiss();
  }, true);
  window.addEventListener('resize', () => dismiss());
  menuEl.addEventListener('keydown', onKeydown);
  menuEl.addEventListener('contextmenu', event => event.preventDefault());

  return { open, dismiss, isOpen: () => !menuEl.hidden };
}

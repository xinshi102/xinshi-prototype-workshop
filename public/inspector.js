import { renderIcon } from './icons.js';

const byName = (property, label) => ({ extend: property, label });
const choice = (property, label, options) => ({
  property, label, type: 'select', default: options[0][0],
  options: options.map(([id, name]) => ({ id, label: name }))
});
const dimension = (property, label, units = ['px', '%'], min = 0, max = 8192) => ({
  property, label, type: 'number', units, min, max, step: 1
});

export const styleSectors = [
  { id: 'paint', name: '填充与描边', open: true, properties: [
    byName('background-color', '填充'),
    byName('opacity', '不透明度'),
    byName('color', '文字 / 图标色'),
    byName('border-color', '描边颜色'),
    dimension('border-width', '描边宽度', ['px'], 0, 80),
    choice('border-style', '描边样式', [
      ['none', '无'], ['solid', '实线'], ['dashed', '虚线'], ['dotted', '点线'], ['double', '双线']
    ]),
    { extend: 'border-radius', label: '圆角', properties: [
      dimension('border-top-left-radius', '左上'), dimension('border-top-right-radius', '右上'),
      dimension('border-bottom-right-radius', '右下'), dimension('border-bottom-left-radius', '左下')
    ] }
  ] },
  { id: 'ws-typography', name: '文字排版', open: false, properties: [
    byName('font-family', '字体'),
    byName('font-size', '字号'),
    byName('font-weight', '字重'),
    byName('line-height', '行高'),
    byName('letter-spacing', '字距'),
    byName('text-align', '对齐'),
    choice('font-style', '字形', [['normal', '常规'], ['italic', '斜体'], ['oblique', '倾斜']]),
    choice('text-decoration', '装饰', [['none', '无'], ['underline', '下划线'], ['line-through', '删除线']])
  ] },
  { id: 'ws-layout', name: '尺寸与内边距', open: false, properties: [
    byName('width', '宽度'), byName('height', '高度'),
    dimension('rotate', '旋转', ['deg'], -360, 360),
    dimension('padding-top', '上'), dimension('padding-right', '右'),
    dimension('padding-bottom', '下'), dimension('padding-left', '左'),
    choice('overflow', '超出边缘', [['visible', '显示'], ['hidden', '裁切'], ['auto', '滚动']]),
    choice('object-fit', '图片适配', [['cover', '裁切填满'], ['contain', '等比完整'], ['fill', '拉伸'], ['none', '原尺寸']])
  ] },
  { id: 'effects', name: '效果', open: false, properties: [byName('box-shadow', '阴影')] }
];

export function alignLayers(layers, alignment) {
  const frames = layers.map(item => item.frame);
  const left = Math.min(...frames.map(frame => frame.x));
  const right = Math.max(...frames.map(frame => frame.x + frame.width));
  const top = Math.min(...frames.map(frame => frame.y));
  const bottom = Math.max(...frames.map(frame => frame.y + frame.height));
  const position = frame => {
    switch (alignment) {
      case 'left': return { x: left };
      case 'hcenter': return { x: (left + right - frame.width) / 2 };
      case 'right': return { x: right - frame.width };
      case 'top': return { y: top };
      case 'vcenter': return { y: (top + bottom - frame.height) / 2 };
      case 'bottom': return { y: bottom - frame.height };
    }
  };
  return layers.map(component => ({ op: 'component.edit', componentId: component.id, frame: position(component.frame) }));
}

export function distributeLayers(layers, axis) {
  const size = axis === 'x' ? 'width' : 'height';
  const ordered = [...layers].sort((a, b) => a.frame[axis] - b.frame[axis]);
  const first = ordered[0].frame;
  const last = ordered.at(-1).frame;
  const contents = ordered.reduce((sum, component) => sum + component.frame[size], 0);
  const gap = (last[axis] + last[size] - first[axis] - contents) / (ordered.length - 1);
  let start = first[axis];
  return ordered.map(component => {
    const edit = { op: 'component.edit', componentId: component.id, frame: { [axis]: Math.round(start * 10) / 10 } };
    start += component.frame[size] + gap;
    return edit;
  });
}
export function createPrototypeWiring({ workspace, stage, objectBounds, select, connect, open }) {
  const el = id => document.getElementById(id);
  const panel = el('wiring-panel');
  const overlay = el('wiring-overlay');
  const lines = el('wiring-lines');
  const ports = el('wiring-ports');
  const destinations = el('wiring-targets');
  const inspector = panel.closest('.inspector');
  const targetNodes = new Map();
  const sourceNodes = new Map();
  let model;
  let signature;
  let armed;
  let drag;
  let animation;

  function refresh() {
    if (!model || animation) return;
    animation = requestAnimationFrame(() => {
      animation = undefined;
      if (model) paint();
    });
  }

  function cancel() {
    if (!armed && !drag) return false;
    armed = undefined;
    drag = undefined;
    refresh();
    return true;
  }

  function targetAt(x, y) {
    return document.elementFromPoint(x, y)?.closest('[data-wiring-target]')?.dataset.wiringTarget;
  }

  function choose(boardId) {
    if (armed) {
      const source = armed;
      cancel();
      connect(source, boardId);
    } else open(boardId);
  }

  function makeTarget(board) {
    const card = document.createElement('button');
    card.className = 'wiring-target';
    card.type = 'button';
    card.dataset.wiringTarget = board.id;
    card.dataset.kind = board.kind;
    const socket = document.createElement('span');
    socket.className = 'wiring-socket';
    socket.setAttribute('aria-hidden', 'true');
    const icon = document.createElement('span');
    icon.className = 'ui-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = renderIcon(board.kind === 'overlay' ? 'layers' : 'frame');
    const label = document.createElement('span');
    label.className = 'wiring-target-title';
    label.textContent = board.name;
    card.append(socket, icon, label);
    card.onclick = () => choose(board.id);
    targetNodes.set(board.id, { card, socket, board });
    return card;
  }

  function start(button, port, event) {
    if (event.button !== 0 || port.disabled) return;
    event.preventDefault();
    port.focus({ preventScroll: true });
    port.setPointerCapture(event.pointerId);
    armed = button.id;
    drag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    select(button.id);
    refresh();
  }

  function makePort(button) {
    const port = document.createElement('button');
    port.type = 'button';
    port.className = 'wiring-port';
    port.dataset.wiringSource = button.id;
    port.title = '从「' + button.label + '」拖出连线';
    port.setAttribute('aria-label', '从「' + button.label + '」连线');
    port.disabled = button.readOnly;
    port.onpointerdown = event => start(button, port, event);
    port.onpointermove = event => {
      if (drag?.pointerId !== event.pointerId) return;
      if (!drag.point && Math.hypot(drag.x - event.clientX, drag.y - event.clientY) < 4) return;
      drag.point = { x: event.clientX, y: event.clientY };
      drag.target = targetAt(event.clientX, event.clientY);
      refresh();
    };
    port.onpointerup = event => {
      if (drag?.pointerId !== event.pointerId) return;
      const moved = Boolean(drag.point);
      drag = undefined;
      if (moved) {
        const target = targetAt(event.clientX, event.clientY);
        if (target) choose(target);
        else cancel();
      }
      refresh();
    };
    port.onpointercancel = cancel;
    port.onlostpointercapture = () => { if (drag) cancel(); };
    port.onclick = event => {
      if (event.detail !== 0 || port.disabled) return;
      armed = button.id;
      select(button.id);
      refresh();
    };
    sourceNodes.set(button.id, port);
    return port;
  }

  function update(next) {
    model = next;
    overlay.hidden = !model;
    if (!model) { cancel(); return; }
    if (armed && model.selectedId !== armed && !drag) cancel();
    const key = JSON.stringify([model.key, model.targets.map(({ id, name }) => [id, name]),
      model.buttons.map(({ id, label, readOnly }) => [id, label, readOnly])]);
    if (key !== signature) {
      signature = key;
      cancel();
      targetNodes.clear();
      sourceNodes.clear();
      destinations.replaceChildren(...['page', 'overlay'].flatMap(kind => {
        const boards = model.targets.filter(target => target.kind === kind);
        if (!boards.length) return [];
        const section = document.createElement('section');
        const title = document.createElement('h2');
        title.textContent = kind === 'overlay' ? '弹层' : '页面';
        section.append(title, ...boards.map(makeTarget));
        return [section];
      }));
      ports.replaceChildren(...model.buttons.map(makePort));
    }
    refresh();
  }

  function pathFor(nodes, from, to, kind, active, source, target) {
    const reach = Math.min(152, Math.max(32, (to.x - from.x) * 0.48));
    const d = `M ${from.x} ${from.y} C ${from.x + reach} ${from.y}, ${to.x - reach} ${to.y}, ${to.x} ${to.y}`;
    for (const className of ['wiring-line-outline', 'wiring-line']) {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', d);
      path.setAttribute('class', className);
      if (className === 'wiring-line') Object.assign(path.dataset, { kind, active: String(active), source, target });
      nodes.push(path);
    }
  }

  function paint() {
    const { buttons, selectedId } = model;
    const selected = buttons.find(button => button.id === (armed ?? selectedId));
    const linked = targetNodes.get(selected?.action?.targetId);
    const hint = buttons.length && targetNodes.size
      ? armed ? '拖到目标画板，也可以直接点目标。' : '从元件旁的圆点拖到目标画板。'
      : targetNodes.size ? '选中可交互组件即可连线。' : '先添加另一个页面或弹层。';
    el('wiring-hint').textContent = hint;
    el('wiring-detail').hidden = !selected;
    if (selected) {
      el('wiring-source').textContent = selected.label;
      const action = selected.action?.kind;
      el('wiring-action').textContent = linked ? (linked.board.kind === 'overlay' ? '打开 ' : '跳转到 ') + linked.board.name :
        ({ back: '返回上页', closeOverlay: '关闭当前弹层', setVariant: '切换组件变体', showToast: '弹出轻量提示' })[action] ?? '未连接目标';
      el('wiring-clear').hidden = !linked || selected.readOnly;
      el('wiring-clear').onclick = () => { cancel(); connect(selected.id, null); };
    }

    const origin = workspace.getBoundingClientRect();
    const view = stage.getBoundingClientRect();
    const panelRect = inspector.getBoundingClientRect();
    const tabsBottom = inspector.querySelector('.inspector-tabs').getBoundingClientRect().bottom;
    const points = new Map();
    for (const [id, { socket, card, board }] of targetNodes) {
      card.dataset.hover = String(drag?.target === id);
      card.dataset.current = String(linked?.board.id === id);
      card.setAttribute('aria-label', (armed ? '连接到「' : '打开「') + board.name + '」');
      const box = socket.getBoundingClientRect();
      const y = box.top + box.height / 2;
      if (y >= tabsBottom && y <= panelRect.bottom) {
        points.set(id, { x: box.left + box.width / 2 - origin.left, y: y - origin.top });
      }
    }

    const paths = [];
    for (const button of buttons) {
      const port = sourceNodes.get(button.id);
      const bounds = objectBounds(button.id);
      const visible = bounds && bounds.x >= view.left && bounds.x <= view.right && bounds.y >= view.top &&
        bounds.y <= view.bottom && bounds.y >= bounds.viewport.top && bounds.y <= bounds.viewport.bottom;
      port.hidden = !visible;
      if (!visible) continue;
      const from = { x: Math.min(bounds.x + 5, view.right - 10) - origin.left, y: bounds.y - origin.top };
      const action = button.action;
      const destination = points.get(action?.targetId);
      const kind = action?.kind === 'openOverlay' ? 'overlay' : 'page';
      port.style.left = from.x + 'px';
      port.style.top = from.y + 'px';
      port.dataset.kind = kind;
      port.textContent = destination ? '' : '+';
      port.setAttribute('aria-pressed', String(button.id === armed));
      if (armed === button.id && drag?.point) {
        const to = points.get(drag.target) ?? { x: drag.point.x - origin.left, y: drag.point.y - origin.top };
        pathFor(paths, from, to, targetNodes.get(drag.target)?.board.kind ?? 'page', true, button.id, drag.target ?? '');
      } else if (destination) {
        pathFor(paths, from, destination, kind, selected?.id === button.id, button.id, action.targetId);
      }
    }
    lines.replaceChildren(...paths);
  }

  const resize = new ResizeObserver(refresh);
  resize.observe(workspace);
  resize.observe(stage);
  inspector.addEventListener('scroll', refresh, { passive: true });
  window.addEventListener('scroll', refresh, { passive: true });
  return { update, refresh, cancel };
}

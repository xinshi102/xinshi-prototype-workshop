import { ICONS, renderIcon } from './icons.js';
import { ACTIONABLE_KINDS, LAYERS, childrenOf, layerBounds, layerName, FRAME_LIMITS } from './design.js';
import { DEFAULT_AUTO_LAYOUT } from './auto-layout.js';
import { initThemeSystem } from './theme.js';
import { createWorkspaceCanvas } from './canvas.js';
import { createLayerPanel } from './layer-panel.js';
import { BASE_PLANE, objectSiblings, objectsIn, planeOf, surfacePlane } from './stacking.js';
import { effectiveSurface, hasPhoneOverrides, CONSTRAINTS, DEFAULT_CONSTRAINTS } from './responsive.js';
import { BASE_VARIANT, effectiveMaster, findDefinition, findVariant } from './component-library.js';
import { alignLayers, createPrototypeWiring, distributeLayers } from './inspector.js';
import { UI_PATTERNS, PATTERN_CATEGORIES, insertPattern, patternThumbnail } from './patterns.js';
import { PROJECT_TEMPLATES, PAGE_TEMPLATES } from './templates.js';
import { createIconPicker } from './icon-picker.js';
import { createTokensPanel } from './tokens-panel.js';
import { createAnnotationLayer } from './annotations.js';
import { createFlowMap } from './flow-map.js';
import { createComposeDrawer } from './compose-drawer.js';
import { copyFragment } from './clipboard.js';
import { createContextMenu } from './context-menu.js';
import { createAuditPanel } from './audit-panel.js';

const el = id => document.getElementById(id);
const stage = document.querySelector('.stage');
const workspace = stage.closest('.workspace');
const canvasMenu = el('canvas-context-menu');
const makeId = (prefix = 'c') => prefix + '-' + crypto.randomUUID();
const option = (value, label) => new Option(label, value);
const targetKinds = { navigate: 'page', openOverlay: 'overlay' };
const frameKeys = ['x', 'y', 'width', 'height'];
const clipboardKey = 'workshop-objects-clipboard-v1';

let project;
let surfaceId;
let device = 'desktop';
let activeLayerId = BASE_PLANE;
let editing;
let view;
let selectedIds = [];
let sidebarTab = 'layers';
let inspectorTab = 'design';
let actionDraft;
let pending = 0;
let canvasBusy = false;
let queue = Promise.resolve();
let stylePatches = new Map();
let styleTimer;
let nudgeFrames = new Map();
let nudgeTimer;
let objectClipboard;
let personalLibrary = [];
let patternCategory = '全部';
try {
  const saved = JSON.parse(sessionStorage.getItem(clipboardKey));
  if (saved?.fragment?.version === 1 && Array.isArray(saved.fragment.components)) objectClipboard = saved;
} catch {}

for (const icon of document.querySelectorAll('[data-icon]')) icon.innerHTML = renderIcon(icon.dataset.icon);
el('icon-key').replaceChildren(...Object.entries(ICONS).map(([key, icon]) => option(key, icon.label)));
const pageSurface = () => project?.surfaces.find(item => item.id === surfaceId);
const activeDefinition = () => editing && findDefinition(project, editing.definitionId);
const variantMode = () => editing && editing.variantId !== BASE_VARIANT;
const phoneMode = () => !editing && device === 'phone' && Boolean(pageSurface()?.phone) && pageSurface().layout === 'free';
const canvasDevice = () => !editing && device === 'phone' && (phoneMode() || pageSurface()?.layout === 'flow') ? 'phone' : 'desktop';
const surface = () => view;
const layerNameIn = object => object.kind === 'instance'
  ? object.name || findDefinition(project, object.definitionId)?.name || '实例' : layerName(object);
const byId = id => surface()?.components.find(item => item.id === id);
const selections = () => selectedIds.map(byId).filter(Boolean);
const single = () => selectedIds.length === 1 ? byId(selectedIds[0]) : null;
const apiPath = (id = project.id) => '/api/projects/' + id;
const isFree = () => surface()?.layout === 'free';

function status(message, error = false) {
  el('status').textContent = message;
  el('status').dataset.error = String(error);
}
async function api(path, body, type = 'application/json', method) {
  const init = method || body !== undefined ? {
    method: method ?? 'POST',
    ...(body === undefined ? {} : {
      headers: { 'Content-Type': type },
      body: type === 'application/json' ? JSON.stringify(body) : body
    })
  } : {};
  const response = await fetch(path, init);
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(result.error);
    error.status = response.status;
    throw error;
  }
  return result;
}
function schedule(work) {
  pending += 1;
  queue = queue.then(work).catch(async error => {
    status(error.message, true);
    if (error.status === 409 && project) {
      try {
        adopt(await api(apiPath()), { refreshStyle: true });
        await updateHistory();
      } catch {}
    } else if (project) draw({ refreshStyle: true, resetCanvas: true });
  }).finally(() => { pending -= 1; });
  return queue;
}
async function listProjects() {
  const projects = await api('/api/projects');
  el('projects').replaceChildren(...projects.map(item => option(item.id, item.name)));
  if (project) el('projects').value = project.id;
  return projects;
}
async function updateHistory() {
  const info = await api(apiPath() + '/history');
  el('undo').disabled = !info.undo;
  el('redo').disabled = !info.redo;
}
function adopt(next, options = {}) {
  if (project?.id !== next.id) {
    surfaceId = next.startPageId;
    selectedIds = [];
    editing = null;
    device = 'desktop';
    activeLayerId = BASE_PLANE;
    auditPanel?.resetBadge();
    const url = new URL(location.href);
    url.searchParams.set('project', next.id);
    history.replaceState(null, '', url);
  }
  project = next;
  if (options.surfaceId) {
    surfaceId = options.surfaceId;
    editing = null;
    activeLayerId = BASE_PLANE;
  }
  if (options.device) device = options.device;
  if (options.layerId) activeLayerId = options.layerId;
  if (options.variantId && editing) editing.variantId = options.variantId;
  if (options.selection) selectedIds = options.selection;
  actionDraft = null;
  draw(options);
}
function apply(operations, options = {}) {
  if (!project || operations.length === 0) return;
  if (!options.fromStyle) flushStyles();
  if (!options.fromNudge) flushNudge();
  const owner = project.id;
  schedule(async () => {
    if (owner !== project.id) return;
    status('正在保存…');
    const next = await api(apiPath() + '/operations', { revision: project.revision, operations });
    adopt(next, options);
    options.afterSave?.();
    await Promise.all([updateHistory(), options.refreshList ? listProjects() : null]);
    status(options.message ?? '已保存到本机');
  });
}
function layerEdits(id, changes) {
  if (variantMode()) return [{ op: 'definition.editVariant', definitionId: editing.definitionId,
    variantId: editing.variantId, componentId: id, ...changes }];
  if (!phoneMode()) return [{ op: 'component.edit', componentId: id, ...changes }];
  const { frame, style, hidden, ...shared } = changes;
  const ops = [];
  const local = Object.fromEntries(Object.entries({ frame, style, hidden }).filter(([, value]) => value !== undefined));
  if (Object.keys(local).length) ops.push({ op: 'component.editPhone', componentId: id, ...local });
  if (Object.keys(shared).length) ops.push({ op: 'component.edit', componentId: id, ...shared });
  return ops;
}
function editLayer(id, changes, options) {
  apply(layerEdits(id, changes), options);
}
function editSelected(changes) {
  const component = single();
  if (component && !canvas.layerLocked(component.id)) editLayer(component.id, changes);
}
function editSurface(changes) {
  if (variantMode()) return;
  apply([{ op: phoneMode() ? 'surface.editPhone' : 'surface.edit', surfaceId: surface().id, canvas: changes }]);
}
function queueStyle(id, patch) {
  stylePatches.set(id, { ...stylePatches.get(id), ...patch });
  clearTimeout(styleTimer);
  styleTimer = setTimeout(flushStyles, 55);
}
function flushStyles() {
  clearTimeout(styleTimer);
  if (!stylePatches.size) return;
  const edits = [...stylePatches].flatMap(([id, style]) => layerEdits(id, { style }));
  stylePatches = new Map();
  apply(edits, { fromStyle: true });
}
function flushNudge() {
  clearTimeout(nudgeTimer);
  if (!nudgeFrames.size) return;
  const changes = [...nudgeFrames.values()];
  nudgeFrames = new Map();
  apply(changes.flatMap(({ id, frame }) => layerEdits(id, { frame })), { fromNudge: true });
}
function applyBounds(changes) {
  apply(changes.flatMap(({ id, frame }) => layerEdits(id, { frame })));
}
function moveLayer(id, parentId, index, layerId) {
  if (canvas.layerLocked(id) || variantMode()) { draw({ resetCanvas: true }); return; }
  apply([{ op: 'component.move', componentId: id, surfaceId: surface().id, parentId, layerId, index }], { selection: [id] });
}

function addComponent(kind, drop) {
  if (!project || variantMode()) return;
  const active = surface();
  const focused = single();
  const parentId = drop ? drop.parentId : focused?.kind === 'group' && !canvas.layerLocked(focused.id)
    ? focused.id : focused?.parentId ?? null;
  const layerId = parentId ? planeOf(active, byId(parentId)) : (drop?.layerId ?? activeLayerId);
  if (canvas.layerLocked(parentId) || surfacePlane(active, layerId)?.locked) {
    status('请先选择一个可编辑图层', true);
    return;
  }
  const siblings = objectsIn(active, parentId, layerId);
  const position = drop ? drop.index : siblings.includes(focused) ? siblings.indexOf(focused) + 1 : siblings.length;
  const id = makeId();
  const op = { op: 'component.add', surfaceId: active.id, id, kind, parentId, index: position, layerId };
  const operations = [op];
  if (isFree()) {
    const board = byId(parentId)?.frame ?? active.canvas;
    const bounds = layerBounds(kind, board, siblings.length);
    if (drop?.point) {
      Object.assign(bounds, {
        x: Math.max(0, Math.min(Math.round(drop.point.x), board.width - 12)),
        y: Math.max(0, Math.min(Math.round(drop.point.y), board.height - 12))
      });
    }
    if (phoneMode()) {
      operations.push({ op: 'component.editPhone', componentId: id, frame: bounds });
    } else {
      op.frame = bounds;
    }
  }
  apply(operations, { selection: [id] });
}

function changeSelection(ids) {
  if (ids.join('|') === selectedIds.join('|')) return;
  dismissCanvasMenu();
  selectedIds = ids;
  actionDraft = null;
  drawInspector();
}
function setSidebar(name) {
  sidebarTab = name;
  for (const section of ['layers', 'objects', 'library']) {
    el(section + '-panel').hidden = section !== name;
    el(section + '-tab').setAttribute('aria-pressed', String(section === name));
  }
}

function setPane(side, visible) {
  workspace.dataset[side] = String(visible);
  el('toggle-' + side).setAttribute('aria-expanded', String(visible));
  if (side === 'right') updateWiring();
}

function setInspector(name) {
  inspectorTab = name;
  for (const tab of ['design', 'interaction', 'wiring']) {
    el(tab + '-panel').hidden = tab !== name;
    el(tab + '-tab').setAttribute('aria-pressed', String(tab === name));
  }
  updateWiring();
  if (name === 'design') canvas.refreshStyle();
}
function updateWiring() {
  const active = surface();
  if (!active || inspectorTab !== 'wiring' || workspace.dataset.right === 'false') {
    wiring.update(null);
    return;
  }
  wiring.update({
    key: [project.id, active.id, canvasDevice()].join(':'),
    selectedId: single()?.id,
    targets: project.surfaces.filter(board => board.id !== active.id),
    buttons: active.components.filter(object => object.kind === 'button' || object.action ||
      (ACTIONABLE_KINDS.includes(object.kind) && object.id === single()?.id)).map(object => ({
      id: object.id, label: layerNameIn(object), action: object.action,
      readOnly: Boolean(variantMode()) || canvas.layerLocked(object.id)
    }))
  });
}
function openSurface(id) {
  flushStyles();
  schedule(() => {
    surfaceId = id;
    editing = null;
    activeLayerId = BASE_PLANE;
    selectedIds = [];
    actionDraft = null;
    draw();
  });
}
function roots(layers) {
  const ids = new Set(layers.map(item => item.id));
  return layers.filter(layer => {
    let parent = byId(layer.parentId);
    while (parent) {
      if (ids.has(parent.id)) return false;
      parent = byId(parent.parentId);
    }
    return true;
  });
}
function editableSelection() {
  return roots(selections().filter(layer => !canvas.layerLocked(layer.id)));
}
function parentIsDescendant(parent, child) {
  for (let item = byId(parent); item; item = byId(item.parentId)) {
    if (item.id === child) return true;
  }
  return false;
}
function sameParent(layers) {
  return new Set(layers.map(item => (item.parentId ?? '') + ':' + planeOf(surface(), item))).size === 1;
}
function strongSelection() {
  const editable = editableSelection();
  return isFree() && !variantMode() && editable.length >= 2 && editable.length === selectedIds.length && sameParent(editable) ? editable : [];
}

function drawSurfaceList(kind, mount) {
  const nodes = project.surfaces.filter(item => item.kind === kind).map(item => {
    const row = document.createElement('div');
    row.className = 'surface-row';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'surface';
    button.setAttribute('aria-current', String(item.id === surfaceId));
    const name = document.createElement('span');
    name.textContent = item.name;
    button.append(name);
    if (item.id === project.startPageId) {
      const start = document.createElement('small');
      start.textContent = '起始';
      button.append(start);
    }
    button.onclick = () => openSurface(item.id);
    const dup = document.createElement('button');
    dup.type = 'button';
    dup.className = 'icon-button surface-dup';
    dup.innerHTML = renderIcon('copy');
    dup.title = '复制画板「' + item.name + '」';
    dup.setAttribute('aria-label', '复制画板 ' + item.name);
    dup.onclick = event => {
      event.stopPropagation();
      const id = makeId(kind);
      apply([{ op: 'surface.duplicate', surfaceId: item.id, id }], { surfaceId: id, selection: [], message: '已复制画板「' + item.name + '」' });
    };
    row.append(button, dup);
    return row;
  });
  mount.replaceChildren(...nodes);
}

function drawArtboard(active) {
  const board = active.canvas;
  const master = activeDefinition();
  const variant = master && findVariant(master, editing.variantId);
  el('surface-type').textContent = master ? (variantMode() ? '组件变体' : '主组件') :
    (active.kind === 'page' ? '页面画板' : '弹层画板');
  el('surface-name').value = active.name;
  el('surface-name').disabled = Boolean(variantMode());
  el('variant-name-row').hidden = !variantMode();
  el('variant-name').value = variantMode() ? variant.name : '';
  el('master-hint').hidden = !master;
  el('master-hint').textContent = variantMode()
    ? '可以覆盖文字、样式、位置与尺寸。其它属性继续跟随默认主组件。'
    : '在这里修改，所有引用它的页面实例都会更新。';
  el('layout-mode-row').hidden = Boolean(master);
  el('layout-mode').value = active.layout;
  el('overlay-presentation-row').hidden = Boolean(master) || active.kind !== 'overlay';
  el('overlay-presentation').value = active.presentation ?? 'modal';
  el('breakpoint-row').hidden = Boolean(master);
  el('phone-breakpoint').value = project.phoneBreakpoint;
  el('artboard-size').hidden = !isFree() || Boolean(variantMode());
  const minimum = master ? 4 : 120;
  for (const key of ['width', 'height']) {
    el('artboard-' + key).min = minimum;
    el('artboard-' + key).max = master ? 8192 : 4096;
    el('artboard-' + key).step = master ? 'any' : '1';
    el('artboard-' + key).value = board[key];
  }
  el('artboard-presets').hidden = !isFree() || active.kind !== 'page';
  el('artboard-desktop').hidden = phoneMode();
  el('artboard-mobile').hidden = !phoneMode();
  el('artboard-fill-row').hidden = Boolean(master);
  el('artboard-fill').value = board.background;
  const color = board.background;
  el('artboard-swatch').value = /^#[\da-f]{6}$/i.test(color) ? color :
    /^#[\da-f]{3}$/i.test(color) ? '#' + [...color.slice(1)].map(c => c + c).join('') : '#ffffff';
  el('set-start').hidden = active.kind !== 'page';
  el('set-start').disabled = active.id === project.startPageId;
  el('set-start').textContent = active.id === project.startPageId ? '当前起始页' : '设为起始页';
  el('remove-surface').hidden = Boolean(master) || active.id === project.startPageId;
}

function targetChoices(kind) {
  return project.surfaces.filter(item => item.kind === targetKinds[kind] &&
    !(kind === 'navigate' && item.id === surfaceId));
}
function instanceTargetChoices(component) {
  const choices = [];
  if (editing) {
    choices.push({ id: 'self', label: '当前主组件自身', definitionId: editing.definitionId });
  } else if (component.kind === 'instance') {
    const def = findDefinition(project, component.definitionId);
    choices.push({ id: 'self', label: `当前实例自身（${def?.name ?? '组件'}）`, definitionId: component.definitionId });
  }
  for (const board of project.surfaces) {
    for (const item of board.components) {
      if (item.kind !== 'instance') continue;
      const def = findDefinition(project, item.definitionId);
      choices.push({
        id: item.id,
        label: `${board.name} · ${item.name || def?.name || item.id}`,
        definitionId: item.definitionId
      });
    }
  }
  return choices;
}
function drawAction(component) {
  const enabled = Boolean(component && ACTIONABLE_KINDS.includes(component.kind));
  el('interaction').hidden = !enabled;
  el('interaction-empty').hidden = enabled;
  if (!enabled) return;
  const kind = actionDraft ?? component.action?.kind ?? '';
  const target = component.action?.kind === kind ? (component.action.targetId ?? '') : '';
  const targets = targetChoices(kind);
  const locked = canvas.layerLocked(component.id) || Boolean(variantMode());
  el('action-kind').value = kind;
  el('action-kind').disabled = locked;
  el('target-row').hidden = !targetKinds[kind];
  el('target').replaceChildren(option('', '选择目标'), ...targets.map(item => option(item.id, item.name)));
  el('target').value = target;
  el('target').disabled = locked || !targets.length;

  el('variant-target-row').hidden = kind !== 'setVariant';
  if (kind === 'setVariant') {
    const instances = instanceTargetChoices(component);
    const chosenTarget = (actionDraft === 'setVariant' ? el('variant-target').value : target) || instances[0]?.id || '';
    el('variant-target').replaceChildren(
      ...(instances.length ? instances.map(item => option(item.id, item.label)) : [option('', '工程中暂无组件实例')])
    );
    el('variant-target').value = instances.some(i => i.id === chosenTarget) ? chosenTarget : (instances[0]?.id ?? '');
    el('variant-target').disabled = locked || !instances.length;
    const resolved = instances.find(i => i.id === el('variant-target').value);
    const def = resolved ? findDefinition(project, resolved.definitionId) : null;
    const variants = def ? [{ id: BASE_VARIANT, name: '默认' }, ...def.variants] : [];
    el('variant-choice').replaceChildren(...variants.map(v => option(v.id, v.name)));
    const currentVariant = component.action?.kind === 'setVariant' ? component.action.variantId : BASE_VARIANT;
    el('variant-choice').value = variants.some(v => v.id === currentVariant) ? currentVariant : BASE_VARIANT;
    el('variant-choice').disabled = locked || !variants.length;
  }

  el('toast-row').hidden = kind !== 'showToast';
  if (kind === 'showToast') {
    el('toast-message').value = component.action?.kind === 'showToast' ? (component.action.message ?? '') : '';
    el('toast-tone').value = component.action?.kind === 'showToast' ? (component.action.tone ?? 'neutral') : 'neutral';
    el('toast-message').disabled = locked;
    el('toast-tone').disabled = locked;
  }

  let hint = '';
  if (actionDraft && targetKinds[kind]) hint = targets.length ? '选择目标后保存。' : '先添加一个可用目标。';
  if (kind === 'back') hint = '回到原型中上一次访问的页面。';
  if (kind === 'closeOverlay') hint = '关闭承载此元素的弹层。';
  if (kind === 'setVariant') hint = '点击时把指定组件实例切换为选定变体（可做 Tab、开关、展开）。';
  if (kind === 'showToast') hint = '点击时在预览屏幕底部弹出轻量提示条。';
  el('action-hint').textContent = hint;
}
function setAction(kind, targetId, button = single(), extra = {}) {
  if (button && ACTIONABLE_KINDS.includes(button.kind) && !variantMode() && !canvas.layerLocked(button.id)) {
    apply([{ op: 'action.set', componentId: button.id, kind: kind || null, targetId, ...extra }]);
  }
}

function drawLayerInspector(component) {
  const { kind, id, frame } = component;
  const locked = canvas.layerLocked(id);
  const master = kind === 'instance' ? findDefinition(project, component.definitionId) : null;
  const raw = pageSurface()?.components.find(item => item.id === id);
  el('component-kind').textContent = master ? '组件实例' : LAYERS[kind].name;
  el('object-name-row').hidden = Boolean(variantMode());
  el('instance-panel').hidden = !master;
  if (master) {
    el('instance-name').textContent = master.name;
    el('instance-variant').replaceChildren(option(BASE_VARIANT, '默认'), ...master.variants.map(other => option(other.id, other.name)));
    el('instance-variant').value = component.variantId;
    el('instance-variant').disabled = locked;
  }
  el('capture-definition').hidden = Boolean(master || editing || !isFree() || locked);
  el('remove-component').hidden = Boolean(variantMode());
  el('layer-name').value = component.name ?? '';
  el('layer-name').disabled = locked;
  el('locked-hint').hidden = !locked;
  el('layout-hint').hidden = !phoneMode() && !variantMode();
  el('layout-hint').textContent = variantMode() ? '正在修改当前变体。未覆盖的属性继承主组件。'
    : '尺寸、样式和可见性只改手机。文案和动作在两个断点共享。';
  el('single-properties').inert = locked;
  el('remove-component').disabled = locked;
  el('geometry-fields').hidden = !isFree();
  const parentObj = component.parentId ? byId(component.parentId) : null;
  const inAutoParent = Boolean(parentObj?.autoLayout) && isFree();
  for (const key of frameKeys) el('frame-' + key).value = frame?.[key] ?? '';
  el('frame-x').disabled = inAutoParent;
  el('frame-y').disabled = inAutoParent;
  el('frame-x').title = inAutoParent ? '由父容器自动布局排布' : '';
  el('frame-y').title = inAutoParent ? '由父容器自动布局排布' : '';
  el('text-row').hidden = ['group', 'shape', 'instance'].includes(kind);
  el('text-label').textContent = ['image', 'icon'].includes(kind) ? '替代文字' : kind === 'input' ? '初始内容' : '文字';
  el('component-text').value = component.text;
  el('variant-row').hidden = kind !== 'text';
  el('variant').value = component.variant ?? '';
  el('image-row').hidden = kind !== 'image';
  el('image-file').value = '';
  if (kind === 'image') {
    el('image-asset').replaceChildren(option('', '图片占位'), ...project.assets.map(asset => option(asset.id, asset.name)));
    el('image-asset').value = component.assetId ?? '';
  }
  el('icon-row').hidden = kind !== 'icon';
  if (kind === 'icon') {
    el('icon-key').value = component.iconKey;
    el('icon-size').value = component.iconSize;
    iconPicker?.sync(component.iconKey);
  }
  el('shape-row').hidden = kind !== 'shape';
  el('shape-kind').value = component.shape ?? 'rect';
  el('input-row').hidden = kind !== 'input';
  el('input-placeholder').value = component.placeholder ?? '';
  el('check-row').hidden = kind !== 'check';
  el('check-default').checked = Boolean(component.checked);
  const containers = surface().components.filter(item => item.kind === 'group' &&
    !parentIsDescendant(item.id, id) && (!canvas.layerLocked(item.id) || item.id === component.parentId));
  el('parent-layer-row').hidden = Boolean(variantMode());
  el('parent-layer').replaceChildren(option('', '画板'), ...containers.map(group => option(group.id, layerNameIn(group))));
  el('parent-layer').value = component.parentId ?? '';
  el('object-plane-row').hidden = Boolean(editing);
  el('object-plane').replaceChildren(...surface().layers.map(layer => option(layer.id, layer.name)));
  el('object-plane').value = planeOf(surface(), component);
  el('object-plane').disabled = component.parentId != null;
  el('object-plane').title = component.parentId != null ? '随上级容器所在图层' : '移动到另一个叠放图层';
  el('constraints-fields').hidden = Boolean(editing) || !isFree();
  const constraints = raw?.constraints ?? DEFAULT_CONSTRAINTS;
  el('constraint-x').value = constraints.horizontal;
  el('constraint-y').value = constraints.vertical;

  el('auto-layout-panel').hidden = kind !== 'group' || !isFree() || Boolean(variantMode());
  const autoCfg = component.autoLayout;
  el('auto-layout-enabled').checked = Boolean(autoCfg);
  el('auto-layout-fields').hidden = !autoCfg;
  if (autoCfg) {
    el('auto-layout-direction').value = autoCfg.direction;
    el('auto-layout-gap').value = autoCfg.gap;
    el('auto-layout-padx').value = autoCfg.paddingX;
    el('auto-layout-pady').value = autoCfg.paddingY;
    el('auto-layout-align').value = autoCfg.align;
    el('auto-layout-justify').value = autoCfg.justify;
    el('auto-layout-wrap').checked = Boolean(autoCfg.wrap);
  }
  el('layout-grow-row').hidden = !inAutoParent || Boolean(variantMode());
  el('layout-grow').checked = Boolean(component.layoutGrow);

  const canHover = ACTIONABLE_KINDS.includes(kind) && !variantMode();
  el('hover-style-panel').hidden = !canHover;
  if (canHover) {
    const hs = component.hoverStyle ?? {};
    el('hover-bg').value = hs['background-color'] ?? '';
    el('hover-color').value = hs.color ?? '';
    el('hover-border').value = hs['border-color'] ?? '';
    el('hover-opacity').value = hs.opacity ?? '';
    el('clear-hover-style').disabled = !Object.keys(hs).length;
  }

  el('reset-phone').hidden = !phoneMode() || !hasPhoneOverrides(raw);
  el('reset-variant').hidden = !variantMode() || !findVariant(activeDefinition(), editing.variantId).overrides[id];
  el('duplicate').parentElement.hidden = Boolean(variantMode());
  const siblings = objectSiblings(surface(), component);
  const index = siblings.indexOf(component);
  el('move-front').disabled = index >= siblings.length - 1;
  el('move-forward').disabled = index >= siblings.length - 1;
  el('move-backward').disabled = index <= 0;
  el('move-back').disabled = index <= 0;
  el('ungroup').hidden = kind !== 'group';
}
function drawInspector() {
  if (!surface()) return;
  const layers = selections();
  const one = single();
  const multiple = layers.length > 1;
  const unlocked = editableSelection();
  const aligned = strongSelection();
  el('surface-inspector').hidden = layers.length > 0;
  el('layer-inspector').hidden = !one;
  el('multi-inspector').hidden = !multiple || Boolean(variantMode());
  el('styles-wrap').hidden = !one || one.kind === 'instance' || canvas.layerLocked(one.id);
  el('selected-count').textContent = layers.length ? '已选 ' + layers.length + ' 个对象' : '';
  el('clear-selection').hidden = !layers.length;
  if (one) drawLayerInspector(one);
  else if (!multiple) drawArtboard(surface());
  if (multiple) {
    el('multi-title').textContent = '已选 ' + layers.length + ' 个对象';
    el('multi-hint').textContent = aligned.length ? '对齐、等距分布或成组。' : '对齐和成组需要选中同一容器、同一图层内未锁定的对象。';
    el('alignment-tools').hidden = !aligned.length;
    el('group-selected').disabled = !aligned.length;
    el('distribute-x').disabled = aligned.length < 3;
    el('distribute-y').disabled = aligned.length < 3;
    el('duplicate-multiple').disabled = !unlocked.length;
    el('remove-multiple').disabled = !unlocked.length;
    const movable = !editing && unlocked.every(item => item.parentId == null);
    el('multi-plane-row').hidden = !movable;
    if (movable) el('multi-plane').replaceChildren(option('', '选择图层'), ...surface().layers.map(layer => option(layer.id, layer.name)));
  }
  drawAction(one);
  updateWiring();
}
function draw(options = {}) {
  if (!project) return;
  dismissCanvasMenu();
  if (!pageSurface()) surfaceId = project.startPageId;
  const definition = activeDefinition();
  if (editing && !definition) editing = null;
  if (definition && !findVariant(definition, editing.variantId)) editing.variantId = BASE_VARIANT;
  view = definition ? effectiveMaster(definition, editing.variantId) : effectiveSurface(pageSurface(), canvasDevice());
  if (!surfacePlane(view, activeLayerId)) activeLayerId = BASE_PLANE;
  selectedIds = selectedIds.filter(id => byId(id));
  document.title = project.name + ' · xinshi 原型工坊';
  el('project-name').value = project.name;
  el('projects').value = project.id;
  const active = surface();
  const free = isFree();
  stage.dataset.kind = active.kind;
  stage.dataset.layout = active.layout;
  el('stage-title').textContent = definition ? definition.name + ' · 主组件' : active.name;
  el('stage-info').textContent = free ? active.canvas.width + ' × ' + active.canvas.height : '纵向排布';
  el('convert-layout').hidden = free || Boolean(definition);
  el('device-views').hidden = Boolean(definition);
  el('desktop-device').setAttribute('aria-pressed', String(canvasDevice() === 'desktop'));
  el('phone-device').setAttribute('aria-pressed', String(canvasDevice() === 'phone'));
  el('master-tools').hidden = !definition;
  el('library-panel').classList.toggle('definition-sandbox', Boolean(definition));
  el('patterns').hidden = Boolean(definition);
  el('layers-panel').classList.toggle('definition-sandbox', Boolean(definition));
  if (definition) {
    el('master-variant').replaceChildren(option(BASE_VARIANT, '默认 · 主组件'),
      ...definition.variants.map(item => option(item.id, item.name)));
    el('master-variant').value = editing.variantId;
  }
  el('zoom-tools').hidden = !free;
  el('empty-layers').hidden = Boolean(active.components.length);
  el('add-layer').hidden = Boolean(definition);
  el('stack-hint').textContent = definition ? '主组件使用独立画板。' : '新对象会放到选中的图层。';
  el('toggle-annotations').hidden = Boolean(definition) || !free;
  el('canvas-help').textContent = variantMode() ? '调整布局与样式 · 未覆盖属性继续继承' :
    free ? '框选多选 · 空格抓手 · Option拖出副本 · 双击改字' : '纵向排布 · 右键菜单';
  el('preview').href = '/preview/' + project.id + '?device=' + (editing ? 'auto' : canvasDevice());
  el('revision').textContent = '版本 ' + project.revision;
  el('copy-ai-context').disabled = false;
  for (const [id, format] of [['html-export', 'html'], ['zip-export', 'zip'], ['project-export', 'project']]) {
    el(id).href = apiPath() + '/export?format=' + format;
  }
  drawSurfaceList('page', el('pages'));
  drawSurfaceList('overlay', el('overlays'));
  layerPanel.draw(active, activeLayerId);
  drawPersonalLibrary();
  drawLibrary();
  drawPatterns();
  canvas.draw(active, project, selectedIds, { ...options, device: canvasDevice() });
  filterObjectsTree();
  drawInspector();
  requestAnimationFrame(() => annotationLayer?.sync());
}

function selectDevice(next) {
  if (editing || next === canvasDevice()) return;
  flushStyles();
  const current = pageSurface();
  if (next === 'phone' && current.layout === 'free' && !current.phone) {
    apply([{ op: 'surface.enablePhone', surfaceId: current.id }], { device: next, message: '已启用手机布局' });
    return;
  }
  schedule(() => {
    device = next;
    draw({ refreshStyle: true });
  });
}

async function refreshPersonalLibrary() {
  try {
    personalLibrary = await api('/api/library');
    drawPersonalLibrary();
  } catch {}
}

function libraryQuery() {
  return (el('library-search')?.value ?? '').trim().toLowerCase();
}

function drawPersonalLibrary() {
  const mount = el('personal-library');
  const list = el('personal-library-list');
  if (!mount || !list) return;
  const q = libraryQuery();
  const visible = personalLibrary.filter(item => !q || item.name.toLowerCase().includes(q));
  mount.hidden = !personalLibrary.length;
  const rows = visible.map(item => {
    const line = document.createElement('div');
    line.className = 'definition-row';
    const insertBtn = document.createElement('button');
    insertBtn.type = 'button';
    insertBtn.textContent = item.name;
    insertBtn.title = '从个人常备库插入「' + item.name + '」';
    insertBtn.disabled = Boolean(editing);
    insertBtn.onclick = () => {
      if (!project || editing) return;
      const parent = single()?.kind === 'group' ? single() : null;
      const active = surface();
      const layerId = parent ? planeOf(active, parent) : activeLayerId;
      apply([{
        op: 'definition.import',
        id: makeId('library'),
        name: item.name,
        master: item.master,
        variants: item.variants,
        surfaceId,
        instanceId: makeId(),
        parentId: parent?.id,
        layerId
      }], { message: '已从常备库插入「' + item.name + '」' });
    };
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'icon-button quiet danger';
    remove.innerHTML = renderIcon('close');
    remove.title = '从个人常备库移除';
    remove.onclick = () => {
      schedule(async () => {
        await api('/api/library/' + item.id, undefined, 'application/json', 'DELETE');
        await refreshPersonalLibrary();
        status('已从个人常备库移除');
      });
    };
    line.append(insertBtn, remove);
    return line;
  });
  list.replaceChildren(...rows);
}

function drawPatterns() {
  const catMount = el('pattern-categories');
  const listMount = el('pattern-list');
  if (!catMount || !listMount) return;
  const q = libraryQuery();
  catMount.replaceChildren(...PATTERN_CATEGORIES.map(category => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = category;
    btn.setAttribute('aria-pressed', String(patternCategory === category));
    btn.onclick = () => {
      patternCategory = category;
      drawPatterns();
    };
    return btn;
  }));
  const items = Object.values(UI_PATTERNS).filter(pattern => {
    const inCat = patternCategory === '全部' || pattern.category === patternCategory;
    const inSearch = !q || pattern.label.toLowerCase().includes(q) || pattern.category.toLowerCase().includes(q);
    return inCat && inSearch;
  });
  listMount.replaceChildren(...items.map(pattern => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pattern-card';
    btn.innerHTML = `<span class="pattern-thumb">${patternThumbnail(pattern.preview)}</span>` +
      `<span class="pattern-meta"><strong>${pattern.label}</strong><small>${pattern.width} × ${pattern.height}</small></span>`;
    btn.onclick = () => {
      if (editing) return;
      const result = insertPattern(pattern, surface(), makeId);
      apply(result.operations, { selection: [result.containerId], message: '已插入' + pattern.label });
    };
    return btn;
  }));
}

function filterObjectsTree() {
  const q = (el('objects-search')?.value ?? '').trim().toLowerCase();
  for (const row of document.querySelectorAll('#layer-tree [data-workshop-layer]')) {
    if (!q) { row.hidden = false; continue; }
    const label = row.querySelector('[data-name]')?.textContent?.toLowerCase() ?? '';
    row.hidden = !label.includes(q);
  }
}

function drawLibrary() {
  const q = libraryQuery();
  const definitions = project.definitions.filter(d => !q || d.name.toLowerCase().includes(q));
  el('component-library').hidden = !project.definitions.length;
  const rows = definitions.map(definition => {
    const line = document.createElement('div');
    line.className = 'definition-row';
    const name = document.createElement('button');
    name.type = 'button';
    name.textContent = definition.name;
    name.setAttribute('aria-label', '插入实例 ' + definition.name);
    name.disabled = Boolean(editing);
    name.onclick = () => insertInstance(definition);
    const saveLib = document.createElement('button');
    saveLib.type = 'button';
    saveLib.className = 'quiet';
    saveLib.textContent = '存常备';
    saveLib.title = '保存到个人常备库（跨项目复用）';
    saveLib.onclick = () => {
      schedule(async () => {
        await api('/api/library', { name: definition.name, master: definition.master, variants: definition.variants });
        await refreshPersonalLibrary();
        status('已存入个人常备库：' + definition.name);
      });
    };
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'quiet';
    edit.textContent = '编辑';
    edit.setAttribute('aria-label', '编辑主组件 ' + definition.name);
    edit.onclick = () => enterDefinition(definition.id);
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'icon-button quiet danger';
    remove.innerHTML = renderIcon('close');
    remove.title = '移除主组件（需无实例引用）';
    remove.setAttribute('aria-label', '移除主组件 ' + definition.name);
    remove.disabled = Boolean(editing);
    remove.onclick = () => apply([{ op: 'definition.remove', definitionId: definition.id }],
      { message: '已移除主组件 ' + definition.name });
    line.append(name, saveLib, edit, remove);
    return line;
  });
  el('definition-list').replaceChildren(...rows);
}
function detachInstance(id) {
  if (!id || editing) return;
  apply([{ op: 'instance.detach', componentId: id }], { message: '已脱离主组件，可独立编辑内部图层' });
}

function insertInstance(definition) {
  if (editing) return;
  const id = makeId();
  const parent = single()?.kind === 'group' ? single() : null;
  const active = surface();
  const layerId = parent ? planeOf(active, parent) : activeLayerId;
  if (surfacePlane(active, layerId)?.locked || canvas.layerLocked(parent?.id)) {
    status('请先选择一个可编辑图层', true);
    return;
  }
  const op = { op: 'instance.insert', surfaceId, id, definitionId: definition.id, variantId: BASE_VARIANT,
    parentId: parent?.id, layerId };
  const operations = [op];
  if (phoneMode()) {
    const board = parent?.frame ?? active.canvas;
    const bounds = layerBounds('group', board, objectsIn(active, parent?.id ?? null, layerId).length);
    const { width, height } = definition.master.canvas;
    const scale = Math.min(1, Math.max(24, board.width - 20) / width);
    operations.push({ op: 'component.editPhone', componentId: id,
      frame: { x: bounds.x, y: bounds.y, width: Math.max(4, width * scale), height: Math.max(4, height * scale) } });
  }
  apply(operations, { selection: [id] });
}

function enterDefinition(id) {
  const definition = findDefinition(project, id);
  if (!definition) return;
  flushStyles();
  schedule(() => {
    const prior = editing?.selectionOnPage ?? [...selectedIds];
    editing = { definitionId: id, variantId: BASE_VARIANT, selectionOnPage: prior };
    activeLayerId = BASE_PLANE;
    const roots = childrenOf(definition.master);
    selectedIds = roots.length === 1 ? [roots[0].id] : [];
    setInspector('design');
    draw({ refreshStyle: true });
    status('正在编辑主组件 · 保存后，引用它的实例会一起更新');
  });
}
function leaveDefinition() {
  if (!editing) return;
  flushStyles();
  schedule(() => {
    selectedIds = editing.selectionOnPage;
    editing = null;
    activeLayerId = BASE_PLANE;
    draw({ refreshStyle: true });
    status('已返回页面');
  });
}
function captureDefinition() {
  const object = single();
  if (!object || editing || !isFree()) return;
  const name = (layerNameIn(object) || '主组件').slice(0, 45);
  const id = makeId('library');
  apply([{ op: 'definition.capture', componentId: object.id, id, name }],
    { selection: [object.id], message: '已创建主组件。此处已成为链接实例。' });
}
function addVariant() {
  const definition = activeDefinition();
  if (!definition) return;
  const id = makeId('variant');
  const name = '变体 ' + (definition.variants.length + 1);
  apply([{ op: 'definition.addVariant', definitionId: definition.id, id, name }],
    { variantId: id, selection: [], refreshStyle: true, message: '已新增变体。可以改名后再选择要覆盖的对象。' });
}
function assignPlane(ids, layerId) {
  if (!layerId || editing || !ids.length) return;
  apply([{ op: 'layer.assign', surfaceId, layerId, componentIds: ids }], { layerId });
}

function changeLayout(layout) {
  const active = surface();
  if (active.layout === layout) return;
  const op = { op: 'surface.setLayout', surfaceId, layout };
  if (layout === 'free' && !active.components.every(item => item.frame)) {
    const shape = canvas.captureFlow();
    if (shape) Object.assign(op, { canvas: shape.canvas, frames: shape.frames });
  }
  apply([op], { message: layout === 'free' ? '自由布局已启用，可拖动和调大小' : '已恢复纵向排布' });
}
function addSurface(kind) {
  const id = makeId(kind);
  const count = project.surfaces.filter(item => item.kind === kind).length;
  const name = kind === 'page' ? (count === 1 ? '详情' : '页面 ' + (count + 1)) : '弹层 ' + (count + 1);
  apply([{ op: 'surface.add', id, kind, name }], { surfaceId: id, selection: [] });
}
function changeOrder(direction) {
  const layer = single();
  if (!layer) return;
  const parentId = layer.parentId ?? null;
  const siblings = objectSiblings(surface(), layer);
  const index = siblings.indexOf(layer);
  const orders = { front: siblings.length - 1, forward: index + 1, backward: index - 1, back: 0 };
  moveLayer(layer.id, parentId, orders[direction]);
}
function groupSelection() {
  const layers = strongSelection();
  if (!layers.length) return;
  const id = makeId();
  apply([{ op: 'component.group', surfaceId: surface().id, id, componentIds: layers.map(item => item.id) }], { selection: [id] });
}
function ungroup() {
  const selected = single();
  if (variantMode() || selected?.kind !== 'group' || canvas.layerLocked(selected.id)) return;
  const childIds = childrenOf(surface(), selected.id).map(child => child.id);
  apply([{ op: 'component.ungroup', componentId: selected.id }], { selection: childIds });
}
function duplicateSelection() {
  if (variantMode()) return;
  const items = editableSelection();
  const copies = items.map(item => ({ op: 'component.duplicate', componentId: item.id, id: makeId() }));
  apply(copies, { selection: copies.map(copy => copy.id) });
}
function rememberClipboard(entry) {
  objectClipboard = entry;
  try {
    sessionStorage.setItem(clipboardKey, JSON.stringify(entry));
  } catch {}
}
function copySelection(cut = false) {
  if (cut && variantMode()) return;
  const componentIds = editableSelection().map(object => object.id);
  if (!componentIds.length) return;
  const source = editing ? surface() : pageSurface();
  const frames = isFree() ? undefined : canvas.captureFlow()?.frames;
  const entry = { projectId: project.id, fragment: copyFragment(source, componentIds, frames), cut: false };
  rememberClipboard(entry);
  const label = componentIds.length + ' 个对象';
  if (!cut) {
    status('已复制 ' + label);
    return;
  }
  apply(componentIds.map(componentId => ({ op: 'component.remove', componentId })), {
    selection: [], message: '已剪切 ' + label,
    afterSave() { if (objectClipboard === entry) rememberClipboard({ ...entry, cut: true }); }
  });
}
function canPasteObjects() {
  const layer = surfacePlane(surface(), activeLayerId);
  const objects = objectClipboard?.fragment.components;
  return Boolean(objectClipboard?.projectId === project?.id && objects?.length && !variantMode() &&
    layer && !layer.locked && !layer.hidden && (!editing || objects.every(object => object.kind !== 'instance')));
}
function pasteObjects(point) {
  if (!canPasteObjects()) return;
  const entry = objectClipboard;
  const { fragment } = entry;
  const existing = new Set([...project.surfaces, ...project.definitions.map(definition => definition.master)]
    .flatMap(board => board.components.map(object => object.id)));
  const keepIds = entry.cut && fragment.components.every(object => !existing.has(object.id));
  const rootIds = fragment.components.filter(object => object.parentId == null).map(object => keepIds ? object.id : makeId());
  apply([{ op: 'component.paste', fragment, surfaceId: surface().id, layerId: activeLayerId, point,
    device: canvasDevice(), rootIds, keepIds }], {
    selection: rootIds,
    message: '已粘贴 ' + rootIds.length + ' 个对象',
    afterSave() { if (entry.cut && objectClipboard === entry) rememberClipboard({ ...entry, cut: false }); }
  });
}
function alignSelection(direction) {
  const layers = strongSelection();
  if (layers.length) applyBounds(alignLayers(layers, direction).map(op => ({ id: op.componentId, frame: op.frame })));
}
function distributeSelection(axis) {
  const layers = strongSelection();
  if (layers.length >= 3) applyBounds(distributeLayers(layers, axis).map(op => ({ id: op.componentId, frame: op.frame })));
}
function setObjectLock(id, locked) {
  if (variantMode()) return;
  editLayer(id, { locked }, { selection: locked ? selectedIds.filter(item => !parentIsDescendant(item, id)) : selectedIds });
}
function removeSelection() {
  if (variantMode()) return;
  const items = editableSelection();
  if (items.some(item => item.kind === 'group' && childrenOf(surface(), item.id).length)) {
    if (!confirm('删除选中的容器及其中的图层？可用撤销恢复。')) return;
  }
  apply(items.map(item => ({ op: 'component.remove', componentId: item.id })), { selection: [] });
}
function updateHistoryPosition(direction) {
  if (!project || el(direction).disabled) return;
  flushStyles();
  schedule(async () => {
    const next = await api(apiPath() + '/' + direction, { revision: project.revision });
    adopt(next, { refreshStyle: true });
    await Promise.all([listProjects(), updateHistory()]);
    status(direction === 'undo' ? '已撤销' : '已重做');
  });
}

const contextMenu = createContextMenu(canvasMenu, {
  surface,
  getSelectedIds: () => selectedIds,
  getActiveLayerId: () => activeLayerId,
  variantMode,
  isFree,
  editing: () => editing,
  single,
  byId,
  editableSelection,
  strongSelection,
  parentIsDescendant,
  layerNameIn,
  layerLocked: id => canvas.layerLocked(id),
  isCanvasBusy: () => canvasBusy,
  canPasteObjects,
  canUndo: () => !el('undo').disabled,
  canRedo: () => !el('redo').disabled,
  canMoveForward: () => !el('move-front').disabled,
  canMoveBackward: () => !el('move-back').disabled,
  setPane,
  setInspector,
  setObjectLock,
  addComponent,
  pasteObjects,
  zoom: value => canvas.zoom(value),
  changeLayout,
  triggerAddLayer: () => el('add-layer').click(),
  updateHistoryPosition,
  copySelection,
  duplicateSelection,
  removeSelection,
  select: (ids, notify) => canvas.select(ids, notify),
  resetSelection: () => canvas.resetSelection(),
  ungroup,
  enterDefinition,
  detachInstance,
  changeOrder,
  groupSelection,
  alignSelection,
  distributeSelection
});

function dismissCanvasMenu(restoreFocus = false) {
  contextMenu.dismiss(restoreFocus);
}
function openCanvasMenu(args) {
  contextMenu.open(args);
}

function keyboard(event) {
  if (event.defaultPrevented || event.isComposing || !project || canvasMenu.contains(event.target)) return;
  if (event.target?.closest?.('input, textarea, select, [contenteditable=true]')) return;
  const key = event.key;
  const mod = event.metaKey || event.ctrlKey;
  if (mod) {
    const commands = {
      z: () => updateHistoryPosition(event.shiftKey ? 'redo' : 'undo'),
      y: () => updateHistoryPosition('redo'),
      d: duplicateSelection, g: event.shiftKey ? ungroup : groupSelection,
      c: selectedIds.length ? () => copySelection() : null,
      x: selectedIds.length && !variantMode() ? () => copySelection(true) : null,
      v: canPasteObjects() ? pasteObjects : null
    };
    const command = commands[key.toLowerCase()];
    if (command) { event.preventDefault(); command(); }
    return;
  }
  if (key === 'Escape') {
    if (wiring.cancel()) { event.preventDefault(); return; }
    canvas.resetSelection();
  }
  if (event.target?.closest?.('[data-wiring-source], [data-wiring-target]')) return;
  if (!selectedIds.length) return;
  if (key === 'Backspace' || key === 'Delete') { event.preventDefault(); removeSelection(); return; }
  const arrows = { ArrowLeft: ['x', -1], ArrowRight: ['x', 1], ArrowUp: ['y', -1], ArrowDown: ['y', 1] };
  if (isFree() && !pending && arrows[key]) {
    event.preventDefault();
    const [axis, step] = arrows[key];
    const items = editableSelection().filter(item => {
      const p = item.parentId ? byId(item.parentId) : null;
      return !p?.autoLayout && item.frame;
    });
    if (!items.length) return;
    const preview = items.map(item => {
      const current = nudgeFrames.get(item.id)?.frame ?? item.frame;
      const nextFrame = {
        ...current,
        [axis]: Math.max(FRAME_LIMITS[axis][0], Math.min(FRAME_LIMITS[axis][1], current[axis] + step * (event.shiftKey ? 10 : 1)))
      };
      nudgeFrames.set(item.id, { id: item.id, frame: nextFrame });
      return { id: item.id, frame: nextFrame };
    });
    canvas.previewFrames(preview);
    clearTimeout(nudgeTimer);
    nudgeTimer = setTimeout(flushNudge, 260);
  }
}

async function openProject(id) {
  adopt(await api(apiPath(id)));
  await updateHistory();
  status('已打开本机工程');
}
function bindControls() {
  const descriptions = { left: '靠左', right: '靠右', top: '靠上', bottom: '靠下',
    both: '两侧拉伸', center: '居中', scale: '等比例位置与尺寸' };
  for (const [axis, id] of [['horizontal', 'constraint-x'], ['vertical', 'constraint-y']]) {
    el(id).replaceChildren(...CONSTRAINTS[axis].map(key => option(key, descriptions[key])));
    el(id).onchange = event => {
      const object = single();
      if (object && !editing) apply([{ op: 'component.setConstraints', componentId: object.id,
        constraints: { [axis]: event.target.value } }]);
    };
  }
  el('add-layer').onclick = () => {
    const id = makeId('layer');
    apply([{ op: 'layer.add', surfaceId, id, name: '图层 ' + (surface().layers.length + 1) }],
      { layerId: id, selection: [] });
  };
  el('object-plane').onchange = event => {
    const object = single();
    if (object?.parentId == null && object) assignPlane([object.id], event.target.value);
  };
  el('multi-plane').onchange = event => assignPlane(editableSelection().map(item => item.id), event.target.value);
  el('desktop-device').onclick = () => selectDevice('desktop');
  el('phone-device').onclick = () => selectDevice('phone');
  el('phone-breakpoint').onchange = event => apply([{ op: 'project.setPhoneBreakpoint', maxWidth: event.target.valueAsNumber }]);
  el('reset-phone').onclick = () => apply([{ op: 'component.resetPhone', componentId: single().id }], { refreshStyle: true });
  el('capture-definition').onclick = captureDefinition;
  el('edit-master').onclick = () => { if (single()?.kind === 'instance') enterDefinition(single().definitionId); };
  el('detach-instance').onclick = () => { if (single()?.kind === 'instance') detachInstance(single().id); };
  el('instance-variant').onchange = event => apply([{ op: 'instance.chooseVariant', componentId: single().id,
    variantId: event.target.value }]);
  el('add-variant').onclick = addVariant;
  el('leave-definition').onclick = leaveDefinition;
  el('master-variant').onchange = event => {
    const id = event.target.value;
    flushStyles();
    schedule(() => {
      editing.variantId = id;
      draw({ refreshStyle: true });
    });
  };
  el('variant-name').onchange = event => apply([{ op: 'definition.renameVariant', definitionId: editing.definitionId,
    variantId: editing.variantId, name: event.target.value.trim() }]);
  el('reset-variant').onclick = () => apply([{ op: 'definition.resetVariantNode', definitionId: editing.definitionId,
    variantId: editing.variantId, componentId: single().id }], { refreshStyle: true });
  setPane('left', !matchMedia('(max-width: 820px)').matches);
  setPane('right', true);
  for (const side of ['left', 'right']) {
    el('toggle-' + side).onclick = () => setPane(side, workspace.dataset[side] === 'false');
  }
  el('layers-tab').onclick = () => setSidebar('layers');
  el('objects-tab').onclick = () => setSidebar('objects');
  el('library-tab').onclick = () => setSidebar('library');
  el('projects').onchange = event => {
    flushStyles();
    flushNudge();
    const id = event.target.value;
    schedule(() => openProject(id));
  };
  el('duplicate-project').onclick = () => {
    if (!project) return;
    flushStyles();
    flushNudge();
    schedule(async () => {
      const copy = await api(apiPath() + '/duplicate', {});
      adopt(copy);
      await Promise.all([listProjects(), updateHistory()]);
      status('已复制当前工程');
    });
  };
  el('delete-project').onclick = () => {
    if (!project || !confirm(`删除工程「${project.name}」？本地文件将移除。`)) return;
    flushStyles();
    flushNudge();
    schedule(async () => {
      const removedId = project.id;
      await api(apiPath(removedId), undefined, 'application/json', 'DELETE');
      const remaining = await listProjects();
      if (remaining.length) await openProject(remaining[0].id);
      else {
        const created = await api('/api/projects', { name: '未命名原型' });
        adopt(created);
        await Promise.all([listProjects(), updateHistory()]);
      }
      status('已删除工程');
    });
  };
  function openTemplateGallery() {
    const modal = el('template-modal');
    if (!modal) return;
    modal.innerHTML = `
      <div class="ws-modal-card" role="dialog" aria-modal="true" aria-label="从模板新建工程">
        <div class="ws-modal-head">
          <h2>新建原型工程</h2>
          <button type="button" class="quiet" data-tpl-close>关闭</button>
        </div>
        <div class="template-grid"></div>
      </div>
    `;
    const grid = modal.querySelector('.template-grid');
    for (const tpl of PROJECT_TEMPLATES) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'template-card';
      card.innerHTML = `<div class="template-card-head"><strong>${tpl.name}</strong><small>${tpl.badge}</small></div><p>${tpl.description}</p>`;
      card.onclick = () => {
        modal.hidden = true;
        flushStyles();
        flushNudge();
        schedule(async () => {
          status('正在创建工程…');
          const created = await api('/api/projects', { name: tpl.id === 'blank' ? '未命名原型' : tpl.name });
          if (tpl.brief) {
            const composed = await api(`/api/projects/${created.id}/compose`, { revision: created.revision, brief: tpl.brief });
            adopt(composed.project);
          } else {
            adopt(created);
          }
          await Promise.all([listProjects(), updateHistory()]);
          status('已创建「' + tpl.name + '」');
          el('project-name').focus();
          el('project-name').select();
        });
      };
      grid.append(card);
    }
    modal.querySelector('[data-tpl-close]').onclick = () => { modal.hidden = true; };
    modal.onclick = event => { if (event.target === modal) modal.hidden = true; };
    modal.hidden = false;
  }

  el('new-project').onclick = openTemplateGallery;
  el('objects-search').oninput = filterObjectsTree;
  el('library-search').oninput = () => {
    const q = libraryQuery();
    drawPersonalLibrary();
    drawLibrary();
    drawPatterns();
    const names = Object.values(LAYERS).map(s => s.name.toLowerCase());
    document.querySelectorAll('#drag-blocks .gjs-block').forEach((node, idx) => {
      node.hidden = Boolean(q && !names[idx]?.includes(q));
    });
  };
  el('import').onclick = () => el('import-file').click();
  el('import-file').onchange = event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    flushStyles();
    schedule(async () => {
      status('正在导入…');
      adopt(await api('/api/import', file, 'application/zip'));
      await Promise.all([listProjects(), updateHistory()]);
      status('工程包已导入，可以继续编辑');
    });
  };
  el('project-name').onchange = event => apply([{ op: 'project.rename', name: event.target.value.trim() }], { refreshList: true });
  el('surface-name').onchange = event => apply([editing
    ? { op: 'definition.rename', definitionId: editing.definitionId, name: event.target.value.trim() }
    : { op: 'surface.rename', surfaceId, name: event.target.value.trim() }]);
  for (const id of ['project-name', 'surface-name', 'layer-name', 'artboard-fill']) {
    el(id).onkeydown = event => { if (event.key === 'Enter' && !event.isComposing) event.currentTarget.blur(); };
  }
  el('add-page').onclick = () => addSurface('page');
  el('add-page-template').onclick = event => {
    event.stopPropagation();
    const pop = el('page-template-popover');
    if (!pop) return;
    if (!pop.hidden) { pop.hidden = true; return; }
    pop.replaceChildren(...PAGE_TEMPLATES.map(tpl => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.innerHTML = `<strong>${tpl.name}</strong><small>${tpl.description}</small>`;
      btn.onclick = () => {
        pop.hidden = true;
        const nextId = makeId('page');
        const ops = tpl.build(nextId, makeId);
        apply(ops, { surfaceId: nextId, selection: [], message: '已按「' + tpl.name + '」创建页面' });
      };
      return btn;
    }));
    pop.hidden = false;
  };
  document.addEventListener('pointerdown', event => {
    const pop = el('page-template-popover');
    if (pop && !pop.hidden && !pop.contains(event.target) && event.target !== el('add-page-template')) {
      pop.hidden = true;
    }
  });
  el('add-overlay').onclick = () => addSurface('overlay');
  el('set-start').onclick = () => apply([{ op: 'project.setStart', surfaceId }]);
  el('remove-surface').onclick = () => {
    if (confirm('删除「' + surface().name + '」和其中的组件？可用撤销恢复。')) apply([{ op: 'surface.remove', surfaceId }]);
  };
  el('convert-layout').onclick = () => changeLayout('free');
  el('layout-mode').onchange = event => changeLayout(event.target.value);
  el('overlay-presentation').onchange = event => {
    if (!variantMode() && surface().kind === 'overlay') {
      apply([{ op: 'surface.edit', surfaceId: surface().id, presentation: event.target.value }]);
    }
  };
  const commitAutoLayout = () => {
    const object = single();
    if (!object || object.kind !== 'group') return;
    const enabled = el('auto-layout-enabled').checked;
    const cfg = enabled ? {
      direction: el('auto-layout-direction').value,
      gap: Math.max(0, Number(el('auto-layout-gap').value) || 0),
      paddingX: Math.max(0, Number(el('auto-layout-padx').value) || 0),
      paddingY: Math.max(0, Number(el('auto-layout-pady').value) || 0),
      align: el('auto-layout-align').value,
      justify: el('auto-layout-justify').value,
      wrap: el('auto-layout-wrap').checked
    } : null;
    apply([{ op: 'component.setAutoLayout', componentId: object.id, autoLayout: cfg, device: phoneMode() ? 'phone' : 'desktop' }],
      { message: enabled ? '已更新自动布局' : '已关闭自动布局' });
  };
  el('auto-layout-enabled').onchange = () => {
    const object = single();
    if (!object || object.kind !== 'group') return;
    if (!object.autoLayout && el('auto-layout-enabled').checked) {
      apply([{ op: 'component.setAutoLayout', componentId: object.id, autoLayout: DEFAULT_AUTO_LAYOUT,
        device: phoneMode() ? 'phone' : 'desktop' }], { message: '已启用自动布局' });
    } else commitAutoLayout();
  };
  for (const id of ['auto-layout-direction', 'auto-layout-gap', 'auto-layout-padx', 'auto-layout-pady',
    'auto-layout-align', 'auto-layout-justify', 'auto-layout-wrap']) {
    el(id).onchange = commitAutoLayout;
  }
  el('layout-grow').onchange = event => editSelected({ layoutGrow: event.target.checked || null });
  const hoverFieldMap = [
    ['hover-bg', 'background-color'], ['hover-color', 'color'],
    ['hover-border', 'border-color'], ['hover-opacity', 'opacity']
  ];
  for (const [id, prop] of hoverFieldMap) {
    el(id).onchange = event => editSelected({ hoverStyle: { [prop]: event.target.value.trim() || null } });
  }
  el('clear-hover-style').onclick = () => editSelected({ hoverStyle: null });
  for (const key of ['width', 'height']) {
    el('artboard-' + key).onchange = event => editSurface({ [key]: event.target.valueAsNumber });
  }
  el('artboard-desktop').onclick = () => editSurface({ width: 1280, height: 800 });
  el('artboard-mobile').onclick = () => editSurface({ width: 390, height: 844 });
  el('artboard-fill').onchange = event => editSurface({ background: event.target.value.trim() });
  el('artboard-swatch').onchange = event => editSurface({ background: event.target.value });
  el('design-tab').onclick = () => setInspector('design');
  el('interaction-tab').onclick = () => setInspector('interaction');
  el('wiring-tab').onclick = () => setInspector('wiring');
  el('clear-selection').onclick = () => changeSelectionAfterReset();
  el('layer-name').onchange = event => editSelected({ name: event.target.value.trim() || null });
  for (const key of frameKeys) {
    el('frame-' + key).onchange = event => editSelected({ frame: { [key]: event.target.valueAsNumber } });
  }
  el('component-text').onchange = event => editSelected({ text: event.target.value });
  el('variant').onchange = event => editSelected({ variant: event.target.value || null });
  el('image-asset').onchange = event => editSelected({ assetId: event.target.value || null });
  el('image-file').onchange = event => {
    const file = event.target.files[0];
    const component = single();
    if (!file || !component || canvas.layerLocked(component.id)) return;
    const projectId = project.id;
    const scope = variantMode() ? { ...editing } : null;
    flushStyles();
    schedule(async () => {
      if (projectId !== project.id) return;
      status('正在保存本地图片…');
      const query = new URLSearchParams({ name: file.name, revision: project.revision });
      if (!scope) query.set('component', component.id);
      let next = await api(apiPath() + '/asset?' + query, file, 'application/octet-stream');
      if (scope) {
        const assetId = next.assets.at(-1).id;
        try {
          next = await api(apiPath() + '/operations', { revision: next.revision, operations: [
            { op: 'definition.editVariant', definitionId: scope.definitionId,
              variantId: scope.variantId, componentId: component.id, assetId }
          ] });
        } catch (error) {
          adopt(next);
          throw error;
        }
      }
      adopt(next);
      await updateHistory();
      status('本地图片已保存');
    });
  };
  el('icon-key').onchange = event => editSelected({ iconKey: event.target.value });
  el('icon-size').onchange = event => editSelected({ iconSize: event.target.value });
  el('shape-kind').onchange = event => editSelected({ shape: event.target.value });
  el('input-placeholder').onchange = event => editSelected({ placeholder: event.target.value });
  el('check-default').onchange = event => editSelected({ checked: event.target.checked });
  el('parent-layer').onchange = event => {
    const current = single();
    if (current) moveLayer(current.id, event.target.value || null);
  };
  for (const name of ['front', 'forward', 'backward', 'back']) el('move-' + name).onclick = () => changeOrder(name);
  el('group-selected').onclick = groupSelection;
  el('ungroup').onclick = ungroup;
  el('duplicate').onclick = duplicateSelection;
  el('duplicate-multiple').onclick = duplicateSelection;
  el('remove-component').onclick = removeSelection;
  el('remove-multiple').onclick = removeSelection;
  for (const button of document.querySelectorAll('[data-align]')) {
    button.onclick = () => alignSelection(button.dataset.align);
  }
  for (const axis of ['x', 'y']) el('distribute-' + axis).onclick = () => distributeSelection(axis);
  el('action-kind').onchange = event => {
    const kind = event.target.value;
    if (!kind || kind === 'back' || kind === 'closeOverlay') {
      actionDraft = null;
      setAction(kind, null);
      return;
    }
    if (kind === 'setVariant') {
      const instances = instanceTargetChoices(single());
      if (instances.length) {
        actionDraft = null;
        setAction('setVariant', instances[0].id, single(), { variantId: BASE_VARIANT });
      } else {
        actionDraft = 'setVariant';
        drawAction(single());
      }
      return;
    }
    if (kind === 'showToast') {
      actionDraft = null;
      const currentMsg = single()?.action?.kind === 'showToast' ? single().action.message : '';
      setAction('showToast', null, single(), { message: currentMsg || '操作已完成', tone: 'neutral' });
      return;
    }
    const targets = targetChoices(kind);
    if (targets.length === 1) { setAction(kind, targets[0].id); return; }
    actionDraft = kind;
    drawAction(single());
  };
  el('target').onchange = event => {
    if (event.target.value) setAction(el('action-kind').value, event.target.value);
    else drawAction(single());
  };
  el('variant-target').onchange = event => {
    if (event.target.value) setAction('setVariant', event.target.value, single(), { variantId: BASE_VARIANT });
  };
  el('variant-choice').onchange = event => {
    const targetId = el('variant-target').value;
    if (targetId && event.target.value) setAction('setVariant', targetId, single(), { variantId: event.target.value });
  };
  const commitToast = () => {
    const message = el('toast-message').value.trim();
    if (!message) return;
    setAction('showToast', null, single(), { message, tone: el('toast-tone').value });
  };
  el('toast-message').onchange = commitToast;
  el('toast-tone').onchange = commitToast;
  el('zoom-out').onclick = () => canvas.zoom(-10);
  el('zoom-in').onclick = () => canvas.zoom(10);
  el('zoom-reset').onclick = () => canvas.zoom('actual');
  el('zoom-fit').onclick = () => canvas.zoom('fit');
  el('undo').onclick = () => updateHistoryPosition('undo');
  el('redo').onclick = () => updateHistoryPosition('redo');
  el('copy-ai-context').onclick = copyAgentContext;
  for (const id of ['refresh', 'save']) el(id).onclick = () => {
    flushStyles();
    schedule(() => refresh(true));
  };
  for (const anchor of el('export-menu').querySelectorAll('a')) anchor.onclick = event => {
    flushStyles();
    if (pending) { event.preventDefault(); status('工程正在保存，请稍后再导出'); return; }
    el('export-menu').open = false;
  };
  el('preview').onclick = event => {
    flushStyles();
    if (pending) { event.preventDefault(); status('工程正在保存，请稍后再预览'); }
  };
  document.addEventListener('keydown', keyboard, true);
}
function changeSelectionAfterReset() {
  canvas.resetSelection();
  changeSelection([]);
}

async function copyAgentContext() {
  if (!project || !surface()) return;
  flushStyles();
  if (pending || canvasBusy) {
    status('工程改动正在保存，请保存后再复制');
    return;
  }
  const selected = selections();
  const context = {
    tool: 'workshop_inspect',
    arguments: { projectId: project.id, surfaceId: editing?.definitionId ?? surfaceId, device: canvasDevice(), detail: 'objects',
      ...(selected.length > 0 && selected.length <= 60 ? { componentIds: selected.map(object => object.id) } : {}) },
    revision: project.revision,
    selection: selected.map(object => ({ id: object.id, name: layerNameIn(object) }))
  };
  if (editing) context.variantId = editing.variantId;
  try {
    await navigator.clipboard.writeText(JSON.stringify(context, null, 2));
    status(context.selection.length ? '已复制选中对象和工程位置，可粘贴给 AI' : '已复制当前画板和工程位置，可粘贴给 AI');
  } catch {
    status('当前浏览器没有剪贴板权限', true);
  }
}

async function refresh(manual = false) {
  const next = await api(apiPath());
  if (next.revision !== project.revision) {
    adopt(next, { refreshStyle: true });
    await Promise.all([listProjects(), updateHistory()]);
    status('已同步工程的最新改动');
  } else if (manual) {
    await updateHistory();
    status('当前工程已保存到本机');
  }
}

const layerPanel = createLayerPanel(el('stack-layers'), {
  onSelect(id) {
    activeLayerId = id;
    canvas.resetSelection();
    if (surface()) layerPanel.draw(surface(), id);
  },
  onEdit(id, patch) {
    if (!editing) apply([{ op: 'layer.edit', surfaceId, layerId: id, ...patch }]);
  },
  onMove(id, index) {
    if (!editing) apply([{ op: 'layer.move', surfaceId, layerId: id, index }]);
  },
  onRemove(id) {
    if (!editing) apply([{ op: 'layer.remove', surfaceId, layerId: id }], { layerId: BASE_PLANE });
  }
});

const wiring = createPrototypeWiring({
  workspace, stage: stage.querySelector('.stage-area'),
  objectBounds(id) { return canvas.objectBounds(id); },
  select(id) { if (single()?.id !== id) canvas.select([id], true); },
  connect(id, boardId) {
    const button = byId(id);
    if (!button || !ACTIONABLE_KINDS.includes(button.kind)) return;
    if (boardId === null) { setAction(null, null, button); return; }
    const target = project.surfaces.find(board => board.id === boardId);
    if (target && target.id !== surface().id) {
      const kind = target.kind === 'overlay' ? 'openOverlay' : 'navigate';
      if (button.action?.kind === kind && button.action.targetId === target.id) return;
      setAction(kind, target.id, button);
    }
  },
  open: openSurface
});

const auditPanel = createAuditPanel({
  button: el('run-audit'),
  panel: el('audit-popover'),
  api,
  getProjectId: () => project?.id,
  onLocate({ surfaceId: targetSurface, device: targetDevice, componentId }) {
    if (!project) return;
    flushStyles();
    flushNudge();
    schedule(() => {
      if (targetSurface && project.surfaces.some(s => s.id === targetSurface)) surfaceId = targetSurface;
      if (targetDevice === 'desktop' || targetDevice === 'phone') {
        const current = pageSurface();
        if (targetDevice === 'desktop' || current?.phone || current?.layout === 'flow') device = targetDevice;
      }
      editing = null;
      selectedIds = componentId ? [componentId] : [];
      draw({ refreshStyle: true });
    });
  }
});

const iconPicker = createIconPicker({
  mount: el('icon-picker-mount'),
  selectEl: el('icon-key'),
  onSelect(iconKey) { editSelected({ iconKey }); }
});

createTokensPanel({
  mount: el('tokens-panel'),
  artboardMount: el('project-theme-tokens'),
  getSingle: single,
  getProject: () => project,
  onApplyStyle(id, patch) { editLayer(id, { style: patch }, { refreshStyle: true }); },
  onBatchOps(ops, message) { apply(ops, { refreshStyle: true, message }); }
});

createFlowMap({
  modalEl: el('flow-map-modal'),
  toggleBtn: el('toggle-flow-map'),
  getProject: () => project,
  getCurrentSurfaceId: () => surfaceId,
  onJumpSurface: openSurface
});

createComposeDrawer({
  drawerEl: el('compose-drawer'),
  openBtn: el('open-compose-drawer'),
  api,
  getProject: () => project,
  onApplied(nextProject, firstSurfaceId) {
    adopt(nextProject, firstSurfaceId ? { surfaceId: firstSurfaceId } : {});
    listProjects();
    updateHistory();
  },
  onStatus: status
});

const canvas = createWorkspaceCanvas({
  getActiveLayer: () => activeLayerId,
  onSelect: changeSelection,
  onContextMenu: openCanvasMenu,
  onDismissContextMenu: () => dismissCanvasMenu(),
  onInsert: addComponent,
  onFrames: applyBounds,
  onAltDuplicate(items, dx, dy) {
    if (variantMode() || !items.length) return;
    const ops = [];
    const newIds = [];
    for (const item of items) {
      const newId = makeId();
      newIds.push(newId);
      ops.push({ op: 'component.duplicate', componentId: item.id, id: newId });
      if (item.frame) {
        ops.push({
          op: 'component.edit',
          componentId: newId,
          frame: {
            x: Math.max(FRAME_LIMITS.x[0], Math.min(FRAME_LIMITS.x[1], Math.round((item.frame.x + dx) * 10) / 10)),
            y: Math.max(FRAME_LIMITS.y[0], Math.min(FRAME_LIMITS.y[1], Math.round((item.frame.y + dy) * 10) / 10))
          }
        });
      }
    }
    apply(ops, { selection: newIds, message: `已拖出 ${newIds.length} 个副本` });
  },
  onTextEdit(id, text) { editLayer(id, { text }); },
  onTreeMove: moveLayer,
  onVisibility(id, hidden) { editLayer(id, { hidden }); },
  onLock: setObjectLock,
  onZoom(value) { el('zoom-reset').textContent = Math.round(value) + '%'; wiring.refresh(); annotationLayer?.sync(); },
  onGeometry() { wiring.refresh(); annotationLayer?.sync(); },
  onStyle: queueStyle,
  onStyleError(key, value) {
    status('无法保存样式 ' + key + ' · ' + value, true);
    schedule(() => draw({ refreshStyle: true }));
  },
  onBusy(active) { canvasBusy = active; },
  isBusy() { return pending > 0; },
  onKeyDown: keyboard,
  onReady() {
    schedule(async () => {
      await refreshPersonalLibrary();
      const saved = await listProjects();
      const requested = new URLSearchParams(location.search).get('project');
      const known = saved.find(item => item.id === requested) ?? saved[0];
      if (known) await openProject(known.id);
      else {
        const created = await api('/api/projects', { name: '未命名原型' });
        adopt(created);
        await Promise.all([listProjects(), updateHistory()]);
        status('已新建空白自由画板');
      }
    });
  }
});

const annotationLayer = createAnnotationLayer({
  stageArea: stage.querySelector('.stage-area'),
  toggleBtn: el('toggle-annotations'),
  getSurface: () => (editing ? null : surface()),
  isFree,
  getArtboardRect: () => canvas.artboardBounds(),
  onAdd({ x, y, title, body }) {
    if (surface()) apply([{ op: 'annotation.add', surfaceId: surface().id, x, y, title, body }], { message: '已添加批注' });
  },
  onEdit({ id, title, body }) {
    if (surface()) apply([{ op: 'annotation.edit', surfaceId: surface().id, id, title, body }], { message: '已更新批注' });
  },
  onRemove(id) {
    if (surface()) apply([{ op: 'annotation.remove', surfaceId: surface().id, id }], { message: '已删除批注' });
  }
});
initThemeSystem({
  personalButton: el('edition-personal'),
  publicButton: el('edition-public'),
  modeButton: el('mode-toggle'),
  brandLabel: el('brand-name'),
  brandBadge: el('brand-badge')
});
if (!/mac/i.test(navigator.platform || navigator.userAgent || '')) {
  const titles = {
    undo: '撤销（Ctrl+Z）',
    redo: '重做（Ctrl+Shift+Z）',
    duplicate: '复制（Ctrl+D）',
    'group-selected': '成组（Ctrl+G）'
  };
  for (const [id, title] of Object.entries(titles)) {
    const node = el(id);
    if (node) node.title = title;
  }
}
bindControls();

function syncFromServer() {
  if (!project || pending || canvasBusy || stylePatches.size || nudgeFrames.size ||
    document.activeElement?.matches('input,textarea,select,[contenteditable=true],#native-styles *')) return;
  schedule(() => refresh());
}

if (typeof EventSource === 'function') {
  const events = new EventSource('/api/events');
  events.onmessage = event => {
    try {
      const data = JSON.parse(event.data);
      if (data.type === 'projects-changed') listProjects().catch(() => {});
      else if (data.type === 'library-changed') refreshPersonalLibrary().catch(() => {});
      else if (data.type === 'project-updated' && project && data.projectId === project.id && data.revision !== project.revision) {
        syncFromServer();
      } else if (data.type === 'project-removed') {
        schedule(async () => {
          const remaining = await listProjects();
          if (project?.id === data.projectId) {
            if (remaining.length) await openProject(remaining[0].id);
            else adopt(await api('/api/projects', { name: '未命名原型' }));
            await updateHistory();
          }
        });
      }
    } catch {}
  };
} else {
  setInterval(() => {
    if (!document.hidden) syncFromServer();
  }, 2800);
}

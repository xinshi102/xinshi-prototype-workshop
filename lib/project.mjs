import { randomUUID } from 'node:crypto';
import { ICONS } from '../public/icons.js';
import { BASE_PLANE, objectSiblings, planeOf, surfacePlane } from '../public/stacking.js';
import { createLayerOperations, makeDefaultLayers, validateLayers } from './layer-ops.mjs';
import { createResponsiveOperations, validateResponsive } from './responsive-ops.mjs';
import { effectiveSurface, DEFAULT_PHONE_BREAKPOINT, defaultPhoneCanvas } from '../public/responsive.js';
import { createLibraryOperations, pruneVariantOverrides, validateLibrary } from './component-library.mjs';
import { copyFragment } from '../public/clipboard.js';
import {
  ACTIONABLE_KINDS, ARTBOARD_LIMIT, COLOR, FRAME_LIMITS, HOVER_STYLE_KEYS, LAYERS, MIN_ARTBOARD,
  OVERLAY_PRESENTATIONS, STYLE_RULES, childrenOf, defaultCanvas, layerBounds
} from '../public/design.js';
import { normalizeAutoLayout, validateAutoLayout } from '../public/auto-layout.js';

export const SCHEMA_VERSION = 3;
export const COMPONENTS = Object.keys(LAYERS);
export const ACTIONS = ['navigate', 'openOverlay', 'back', 'closeOverlay', 'setVariant', 'showToast'];
export const TOAST_TONES = ['neutral', 'success', 'warning'];
export const MAX_OPERATIONS = 600;
export const MAX_BOARD_OBJECTS = 260;
export const IMAGE_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
export const ASSET_LIMIT = 8 * 1024 * 1024;
export const PROJECT_ASSET_LIMIT = 32 * 1024 * 1024;
export const projectId = () => 'p-' + randomUUID();
const componentId = () => 'c-' + randomUUID();
const actionId = () => 'a-' + randomUUID();
export const isId = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(value);
const isText = (value, limit) => typeof value === 'string' && value.length <= limit;
const isLabel = value => isText(value, 120) && value.trim().length > 0;
const isRecord = value => value && typeof value === 'object' && !Array.isArray(value);
const isInRange = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
export const assetFilename = asset => `${asset.sha256}.${IMAGE_TYPES[asset.mime]}`;

export class WorkshopError extends Error {
  constructor(message, status = 400, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}
function requireThat(condition, message) {
  if (!condition) throw new WorkshopError(message);
}

function makeSurface(id, kind, name, canvas = defaultCanvas(kind, 'free')) {
  return { id, kind, name, layout: 'free', canvas, layers: makeDefaultLayers(), components: [] };
}
export function blankProject(name = '未命名原型') {
  return { schemaVersion: SCHEMA_VERSION, id: projectId(), revision: 0, name, startPageId: 'home',
    phoneBreakpoint: DEFAULT_PHONE_BREAKPOINT, definitions: [],
    surfaces: [makeSurface('home', 'page', '首页')], assets: [] };
}

export function upgradeProject(project) {
  if (!isRecord(project)) return project;
  if (project.schemaVersion === SCHEMA_VERSION && project.phoneBreakpoint === undefined) {
    return { ...project, phoneBreakpoint: DEFAULT_PHONE_BREAKPOINT };
  }
  if (![1, 2].includes(project.schemaVersion)) return project;
  requireThat(Array.isArray(project.surfaces), '工程没有页面列表');
  const legacyFlow = project.schemaVersion === 1;
  return {
    ...project,
    schemaVersion: SCHEMA_VERSION,
    phoneBreakpoint: DEFAULT_PHONE_BREAKPOINT,
    definitions: [],
    surfaces: project.surfaces.map(surface => {
      requireThat(isRecord(surface), '页面信息无效');
      const layout = legacyFlow ? { layout: 'flow', canvas: defaultCanvas(surface.kind, 'flow') } : {};
      return { ...surface, ...layout, layers: makeDefaultLayers() };
    })
  };
}

function allSurfaces(project) {
  return [...project.surfaces, ...project.definitions.map(definition => definition.master)];
}

function validateCanvas(surface) {
  requireThat(['free', 'flow'].includes(surface.layout), '画布布局无效');
  const canvas = surface.canvas;
  if (surface.kind === 'component') {
    requireThat(isRecord(canvas) && ['width', 'height'].every(key => isInRange(canvas[key], 4, FRAME_LIMITS[key][1])),
      '主组件画布宽高无效');
  } else {
    requireThat(isRecord(canvas) && ['width', 'height'].every(key => Number.isInteger(canvas[key]) &&
      isInRange(canvas[key], MIN_ARTBOARD, ARTBOARD_LIMIT)), `画板宽高须在 ${MIN_ARTBOARD}–${ARTBOARD_LIMIT} px 内`);
  }
  requireThat(isText(canvas.background, 80) && COLOR.test(canvas.background), '背景颜色无效');
  requireThat(surface.presentation === undefined || (surface.kind === 'overlay' && OVERLAY_PRESENTATIONS.includes(surface.presentation)),
    '弹层展示形态无效');
}

function validateHoverStyle(hoverStyle, requireThat) {
  requireThat(isRecord(hoverStyle), '悬停样式须按属性记录');
  for (const [key, value] of Object.entries(hoverStyle)) {
    requireThat(HOVER_STYLE_KEYS.includes(key) && isText(value, 600) && STYLE_RULES[key].test(value),
      `悬停样式 ${key} 的值无效`);
  }
}

function validateLayerProperties(component, layout) {
  if (component.frame !== undefined || layout === 'free') {
    requireThat(isRecord(component.frame) && Object.entries(FRAME_LIMITS).every(([key, [min, max]]) =>
      isInRange(component.frame[key], min, max)), `图层 ${component.id} 的位置或尺寸无效`);
  }
  if (component.style !== undefined) {
    requireThat(isRecord(component.style), '样式须按属性记录');
    for (const [key, value] of Object.entries(component.style)) {
      requireThat(Object.hasOwn(STYLE_RULES, key) && isText(value, 600) && STYLE_RULES[key].test(value),
        `样式 ${key} 的值无效`);
    }
  }
  if (component.autoLayout !== undefined) {
    requireThat(component.kind === 'group', '只有容器可以设置自动布局');
    validateAutoLayout(component.autoLayout, requireThat);
  }
  requireThat(component.layoutGrow === undefined || typeof component.layoutGrow === 'boolean', '自动布局填充设置无效');
  if (component.hoverStyle !== undefined) validateHoverStyle(component.hoverStyle, requireThat);
  requireThat(component.name === undefined || isLabel(component.name), '图层名称需要 1–120 个字符');
  for (const flag of ['hidden', 'locked']) {
    requireThat(component[flag] === undefined || typeof component[flag] === 'boolean', '图层状态无效');
  }
  requireThat(component.variant === undefined || (component.kind === 'text' && component.variant === 'heading'), '文字样式无效');
  if (component.kind === 'icon') {
    requireThat(typeof component.iconKey === 'string' && Object.hasOwn(ICONS, component.iconKey) &&
      ['sm', 'md', 'lg'].includes(component.iconSize), '图标选项无效');
  }
  if (component.kind === 'shape') requireThat(['rect', 'ellipse'].includes(component.shape), '形状选项无效');
  if (component.kind === 'input') requireThat(isText(component.placeholder, 300), '输入框提示文字无效');
  if (component.kind === 'check') requireThat(component.checked === undefined || typeof component.checked === 'boolean', '勾选初始值无效');
}

function validateTree(surface) {
  const byId = new Map(surface.components.map(component => [component.id, component]));
  for (const layer of surface.components) {
    let parentId = layer.parentId;
    const ancestors = new Set([layer.id]);
    while (parentId != null) {
      const parent = byId.get(parentId);
      requireThat(parent?.kind === 'group', `图层 ${layer.id} 的上级容器不存在`);
      requireThat(!ancestors.has(parent.id), `图层 ${layer.id} 的父级形成循环`);
      ancestors.add(parent.id);
      requireThat(ancestors.size <= 12, '图层最多支持 12 级嵌套');
      parentId = parent.parentId;
    }
  }
}

export function validateProject(project) {
  requireThat(isRecord(project) && project.schemaVersion === SCHEMA_VERSION, `此工程需要 schemaVersion ${SCHEMA_VERSION}`);
  requireThat(isId(project.id) && Number.isSafeInteger(project.revision) && project.revision >= 0, '工程标识或版本无效');
  requireThat(isLabel(project.name), '工程名称需要 1–120 个字符');
  requireThat(Array.isArray(project.surfaces) && project.surfaces.length <= 48, '每个工程最多 48 个页面和弹层');
  requireThat(Array.isArray(project.assets) && project.assets.length <= 64, '每个工程最多 64 张图片');
  const surfaceIds = new Set();
  const componentIds = new Set();
  const actionIds = new Set();
  const assetIds = new Set();
  let totalBytes = 0;
  for (const asset of project.assets) {
    requireThat(isRecord(asset) && isId(asset.id) && !assetIds.has(asset.id), '图片标识无效或重复');
    requireThat(isLabel(asset.name) && Object.hasOwn(IMAGE_TYPES, asset.mime) &&
      isText(asset.sha256, 64) && /^[a-f0-9]{64}$/.test(asset.sha256), '图片信息无效');
    requireThat(Number.isSafeInteger(asset.bytes) && asset.bytes > 0 && asset.bytes <= ASSET_LIMIT, '图片须小于 8 MiB');
    assetIds.add(asset.id);
    totalBytes += asset.bytes;
  }
  requireThat(totalBytes <= PROJECT_ASSET_LIMIT, '工程图片总量须小于 32 MiB');
  validateLibrary(project, { requireThat, isId, validateLayerProperties });
  validateResponsive(project, { requireThat });
  const definitionsById = new Map(project.definitions.map(definition => [definition.id, definition]));
  const instanceMap = new Map();
  for (const surface of project.surfaces) {
    for (const component of surface.components) {
      if (component?.kind === 'instance' && isId(component.id)) instanceMap.set(component.id, component);
    }
  }
  const issues = [];
  for (const surface of allSurfaces(project)) {
    requireThat(isRecord(surface) && isId(surface.id) && !surfaceIds.has(surface.id), '页面或弹层标识无效或重复');
    const allowedKinds = project.surfaces.includes(surface) ? ['page', 'overlay'] : ['component'];
    requireThat(isLabel(surface.name) && allowedKinds.includes(surface.kind), '画板或主组件信息无效');
    requireThat(Array.isArray(surface.components) && surface.components.length <= MAX_BOARD_OBJECTS, `每个画板最多 ${MAX_BOARD_OBJECTS} 个对象`);
    validateCanvas(surface);
    validateLayers(surface, { requireThat, isId });
    if (surface.annotations !== undefined) {
      requireThat(Array.isArray(surface.annotations) && surface.annotations.length <= 60, '每个画板最多 60 条批注');
      const noteIds = new Set();
      for (const note of surface.annotations) {
        requireThat(isRecord(note) && isId(note.id) && !noteIds.has(note.id), '批注标识无效或重复');
        noteIds.add(note.id);
        requireThat(Number.isFinite(note.x) && Number.isFinite(note.y) && note.x >= 0 && note.y >= 0, '批注坐标无效');
        requireThat(isLabel(note.title) && isText(note.body ?? '', 1200), '批注标题需要 1–120 个字符且正文不超过 1200 字');
        requireThat(note.componentId === undefined || note.componentId === null || isId(note.componentId), '批注关联对象无效');
      }
    }
    surfaceIds.add(surface.id);
    for (const component of surface.components) {
      requireThat(isRecord(component) && isId(component.id) && !componentIds.has(component.id), '组件标识无效或重复');
      requireThat((COMPONENTS.includes(component.kind) || component.kind === 'instance') && isText(component.text, 3000), '组件类型或文字无效');
      validateLayerProperties(component, surface.layout);
      componentIds.add(component.id);
      if (component.kind === 'image' && component.assetId !== null && !assetIds.has(component.assetId)) {
        issues.push({ code: 'INVALID_ASSET', surfaceId: surface.id, componentId: component.id, targetId: component.assetId });
      }
      if (!ACTIONABLE_KINDS.includes(component.kind)) {
        requireThat(component.action === undefined, '此组件不支持设置点击动作');
        continue;
      }
      const action = component.action;
      if (action === undefined || action === null) continue;
      requireThat(isRecord(action) && isId(action.id) && !actionIds.has(action.id) && ACTIONS.includes(action.kind), '点击动作无效或标识重复');
      actionIds.add(action.id);
      if (action.kind === 'navigate' || action.kind === 'openOverlay') {
        const expected = action.kind === 'navigate' ? 'page' : 'overlay';
        if (!project.surfaces.some(target => target?.id === action.targetId && target.kind === expected)) {
          issues.push({ code: 'INVALID_TARGET', surfaceId: surface.id, componentId: component.id, actionId: action.id,
            targetId: action.targetId, expectedKind: expected, componentText: component.text });
        }
      } else if (action.kind === 'setVariant') {
        const def = action.targetId === 'self'
          ? (surface.kind === 'component' ? definitionsById.get(surface.id)
            : component.kind === 'instance' ? definitionsById.get(component.definitionId) : null)
          : definitionsById.get(instanceMap.get(action.targetId)?.definitionId);
        if (!def) {
          issues.push({ code: 'INVALID_TARGET', surfaceId: surface.id, componentId: component.id, actionId: action.id,
            targetId: action.targetId, expectedKind: 'instance', componentText: component.text });
        } else if (action.variantId !== 'base' && !def.variants.some(variant => variant.id === action.variantId)) {
          issues.push({ code: 'INVALID_TARGET', surfaceId: surface.id, componentId: component.id, actionId: action.id,
            targetId: action.targetId, variantId: action.variantId, expectedKind: 'variant', componentText: component.text });
        }
      } else if (action.kind === 'showToast') {
        requireThat(action.targetId === null, '提示动作不需要目标');
        requireThat(isText(action.message, 160) && action.message.trim().length > 0, '提示文字需要 1–160 个字符');
        requireThat(action.tone === undefined || TOAST_TONES.includes(action.tone), '提示样式无效');
      } else {
        requireThat(action.targetId === null, '返回和关闭动作不需要目标');
      }
    }
    validateTree(surface);
  }
  for (const definition of project.definitions) {
    for (const variant of definition.variants) {
      for (const [id, patch] of Object.entries(variant.overrides)) {
        if (patch.assetId != null && !assetIds.has(patch.assetId)) {
          issues.push({ code: 'INVALID_ASSET', surfaceId: definition.id, componentId: id, targetId: patch.assetId });
        }
      }
    }
  }
  if (!project.surfaces.some(surface => surface.id === project.startPageId && surface.kind === 'page')) {
    issues.push({ code: 'INVALID_START_PAGE', targetId: project.startPageId, expectedKind: 'page' });
  }
  return issues;
}

export function assertProject(project) {
  const upgraded = upgradeProject(project);
  const issues = validateProject(upgraded);
  if (issues.length) {
    const summary = issues.map(issue => {
      if (issue.code === 'INVALID_TARGET') {
        const prefix = issue.expectedKind === 'variant' ? '变体' : '目标';
        return `组件「${issue.componentText || issue.componentId}」的${prefix}无效（${issue.variantId ?? issue.targetId ?? '未选择'}）`;
      }
      if (issue.code === 'INVALID_ASSET') return `找不到组件 ${issue.componentId} 的图片（${issue.targetId}）`;
      return '起始页无效';
    }).join('；');
    throw new WorkshopError(summary, 422, issues);
  }
  return upgraded;
}

function findSurface(project, id) {
  const surface = allSurfaces(project).find(item => item.id === id);
  if (!surface) throw new WorkshopError(`找不到页面或弹层 ${id}`, 404);
  return surface;
}
function findComponent(project, id) {
  for (const surface of allSurfaces(project)) {
    const component = surface.components.find(item => item.id === id);
    if (component) return { surface, component };
  }
  throw new WorkshopError(`找不到组件 ${id}`, 404);
}
function groupIn(surface, id) {
  if (id == null) return null;
  const group = surface.components.find(item => item.id === id && item.kind === 'group');
  if (!group) throw new WorkshopError(`找不到容器 ${id}`, 404);
  return group;
}
function requireUnusedLayerId(project, id) {
  requireThat(isId(id) && !allSurfaces(project).some(surface => surface.components.some(layer => layer.id === id)), '图层标识无效或已存在');
}
function insertLayer(surface, layer, index) {
  const siblings = objectSiblings(surface, layer);
  if (index === undefined || index === siblings.length) {
    const last = siblings.at(-1);
    if (last) surface.components.splice(surface.components.indexOf(last) + 1, 0, layer);
    else surface.components.push(layer);
    return;
  }
  requireThat(Number.isInteger(index) && index >= 0 && index < siblings.length, '组件位置无效');
  surface.components.splice(surface.components.indexOf(siblings[index]), 0, layer);
}
function subtree(surface, root) {
  return [root, ...childrenOf(surface, root.id).flatMap(child => subtree(surface, child))];
}
function frameOrigin(surface, parentId) {
  let x = 0;
  let y = 0;
  const seen = new Set();
  while (parentId != null) {
    requireThat(!seen.has(parentId), '容器不能放到自己的子层中');
    seen.add(parentId);
    const parent = groupIn(surface, parentId);
    const stroke = ['none', undefined].includes(parent.style?.['border-style']) ? 0 : Number.parseFloat(parent.style?.['border-width']) || 0;
    x += (parent.frame?.x ?? 0) + stroke;
    y += (parent.frame?.y ?? 0) + stroke;
    parentId = parent.parentId;
  }
  return { x, y };
}

function ensureFrame(surface, layer) {
  if (surface.layout !== 'free' || layer.frame) return;
  const parent = groupIn(surface, layer.parentId);
  if (parent) ensureFrame(surface, parent);
  layer.frame = layerBounds(layer.kind === 'instance' ? 'group' : layer.kind, parent?.frame ?? surface.canvas, objectSiblings(surface, layer).length);
}
function patchCanvas(surface, changes) {
  requireThat(isRecord(changes) && Object.keys(changes).every(key => ['width', 'height', 'background'].includes(key)), '画板属性无效');
  Object.assign(surface.canvas, changes);
}
function patchStyle(component, changes) {
  requireThat(isRecord(changes), '样式须按属性记录');
  component.style ??= {};
  for (const [key, value] of Object.entries(changes)) {
    requireThat(Object.hasOwn(STYLE_RULES, key), `未知样式 ${key}`);
    if (value === null || value === '') delete component.style[key];
    else component.style[key] = value;
  }
  if (Object.keys(component.style).length === 0) delete component.style;
}

function patchHoverStyle(component, changes) {
  if (changes === null) {
    delete component.hoverStyle;
    return;
  }
  requireThat(isRecord(changes), '悬停样式须按属性记录');
  component.hoverStyle ??= {};
  for (const [key, value] of Object.entries(changes)) {
    requireThat(HOVER_STYLE_KEYS.includes(key), `未知悬停样式 ${key}`);
    if (value === null || value === '') delete component.hoverStyle[key];
    else component.hoverStyle[key] = value;
  }
  if (Object.keys(component.hoverStyle).length === 0) delete component.hoverStyle;
}

const material = {
  button: { 'background-color': '#18181b', color: '#ffffff', 'border-width': '1px', 'border-style': 'solid',
    'border-color': '#18181b', 'border-radius': '8px' },
  card: { 'background-color': '#fafafa', 'border-width': '1px', 'border-style': 'solid',
    'border-color': '#e4e4e7', 'border-radius': '12px' },
  shape: { 'background-color': '#e4e4e7' },
  input: { 'background-color': '#ffffff', 'border-width': '1px', 'border-style': 'solid',
    'border-color': '#d4d4d8', 'border-radius': '8px' }
};

function setObjectParent(surface, component, parentId, layerId) {
  if (parentId != null) {
    component.parentId = groupIn(surface, parentId).id;
    delete component.layerId;
    return;
  }
  delete component.parentId;
  const target = layerId ?? BASE_PLANE;
  requireThat(surfacePlane(surface, target), `找不到图层 ${target}`);
  if (target === BASE_PLANE) delete component.layerId;
  else component.layerId = target;
}

function onPhone(surface) {
  return surface.phone && surface.layout === 'free' ? effectiveSurface(surface, 'phone') : null;
}

function setPhoneFrame(component, frame) {
  component.phone = { ...component.phone, frame: { ...component.phone?.frame, ...frame } };
}

function enclosingFrame(frames) {
  const x = Math.min(...frames.map(frame => frame.x));
  const y = Math.min(...frames.map(frame => frame.y));
  const width = Math.max(...frames.map(frame => frame.x + frame.width)) - x;
  const height = Math.max(...frames.map(frame => frame.y + frame.height)) - y;
  return { x, y, width, height };
}

function pasteComponents(project, op) {
  const surface = findSurface(project, op.surfaceId);
  const layerId = op.layerId ?? BASE_PLANE;
  const layer = surfacePlane(surface, layerId);
  requireThat(layer && !layer.locked && !layer.hidden, '请选择可见、未锁定的目标图层');
  const device = op.device ?? 'desktop';
  requireThat(['desktop', 'phone'].includes(device), '粘贴画板设备无效');
  const point = op.point ?? { x: 28, y: 28 };
  requireThat(isRecord(point) && ['x', 'y'].every(axis => isInRange(point[axis], ...FRAME_LIMITS[axis])), '粘贴位置无效');

  let fragment = op.fragment;
  if (fragment === undefined) {
    const source = findSurface(project, op.sourceSurfaceId);
    const { componentIds } = op;
    requireThat(Array.isArray(componentIds) && componentIds.length &&
      componentIds.every(id => source.components.some(item => item.id === id)), '在来源画板找不到要复制的对象');
    fragment = copyFragment(source, componentIds);
  }
  requireThat(isRecord(fragment) && fragment.version === 1 && Array.isArray(fragment.components) &&
    fragment.components.length > 0 && fragment.components.length + surface.components.length <= MAX_BOARD_OBJECTS,
  `剪贴板没有有效对象，或粘贴后超过画板的 ${MAX_BOARD_OBJECTS} 个对象上限`);
  const objects = fragment.components;
  requireThat(objects.every(object => isRecord(object) && isId(object.id) &&
    (object.action == null || isRecord(object.action)) && isRecord(object.frame) &&
    Object.keys(FRAME_LIMITS).every(key => Number.isFinite(object.frame[key]))),
  '剪贴板包含无效对象或坐标');
  const roots = objects.filter(object => object.parentId == null);
  const ids = new Set(objects.map(object => object.id));
  requireThat(roots.length && ids.size === objects.length &&
    objects.every(object => object.parentId == null || ids.has(object.parentId)), '剪贴板的容器关系无效');
  requireThat(surface.kind !== 'component' || objects.every(object => object.kind !== 'instance'), '主组件中不能嵌套实例');
  requireThat(op.rootIds === undefined || (Array.isArray(op.rootIds) && op.rootIds.length === roots.length), '粘贴后的根对象 ID 数量不符');

  const keepIds = op.keepIds === true;
  const idMap = new Map(objects.map(object => [object.id, keepIds ? object.id : componentId()]));
  roots.forEach((object, index) => {
    if (op.rootIds) idMap.set(object.id, op.rootIds[index]);
  });
  for (const id of idMap.values()) requireUnusedLayerId(project, id);
  requireThat(new Set(idMap.values()).size === objects.length, '粘贴后的对象 ID 重复');
  const inserted = objects.map(object => {
    const next = { ...structuredClone(object), id: idMap.get(object.id) };
    delete next.layerId;
    if (object.parentId == null) setObjectParent(surface, next, null, layerId);
    else next.parentId = idMap.get(object.parentId);
    if (next.action && !keepIds) next.action.id = actionId();
    return next;
  });
  surface.components.push(...inserted);
  validateTree(surface);
  if (surface.layout !== 'free') return;

  const insertedRoots = inserted.filter(object => object.parentId == null);
  const shift = (frames, anchor) => {
    const { x, y } = enclosingFrame(frames);
    return frames.map(frame => ({ ...frame, x: frame.x - x + anchor.x, y: frame.y - y + anchor.y }));
  };
  const phone = surface.phone ?? (surface.kind !== 'component' && inserted.some(object => object.phone)
    ? { canvas: defaultPhoneCanvas(surface) } : null);
  const scaled = (from, to) => ({ x: Math.round(point.x * to.width / from.width), y: Math.round(point.y * to.height / from.height) });
  const desktopPoint = device === 'phone' && phone ? scaled(phone.canvas, surface.canvas) : point;
  const desktopFrames = shift(insertedRoots.map(object => object.frame), desktopPoint);
  insertedRoots.forEach((object, index) => { object.frame = desktopFrames[index]; });
  if (phone) {
    const projected = effectiveSurface({ ...surface, phone }, 'phone');
    const phoneFrames = insertedRoots.map(object => projected.components.find(item => item.id === object.id).frame);
    const phonePoint = device === 'phone' ? point : scaled(surface.canvas, phone.canvas);
    const placed = shift(phoneFrames, phonePoint);
    insertedRoots.forEach((object, index) => setPhoneFrame(object, placed[index]));
  }
}

const operations = {
  ...createLayerOperations({ requireThat, isId }),
  ...createResponsiveOperations({ requireThat, findSurface, findComponent }),
  ...createLibraryOperations({ requireThat, isId, findSurface, findComponent, insertLayer, componentId, actionId }),
  'project.rename'(p, op) { p.name = op.name; },
  'project.setStart'(p, op) { p.startPageId = op.surfaceId; },
  'surface.add'(p, op) {
    const surface = makeSurface(op.id, op.kind, op.name);
    if (op.canvas !== undefined) patchCanvas(surface, op.canvas);
    if (op.layout !== undefined) surface.layout = op.layout;
    if (op.presentation !== undefined) surface.presentation = op.presentation;
    p.surfaces.push(surface);
  },
  'surface.rename'(p, op) {
    const surface = findSurface(p, op.surfaceId);
    requireThat(surface.kind !== 'component', '请通过主组件名称来重命名');
    surface.name = op.name;
  },
  'surface.edit'(p, op) {
    const surface = findSurface(p, op.surfaceId);
    requireThat(op.canvas !== undefined || op.presentation !== undefined, '请提供要修改的画板属性');
    if (op.canvas !== undefined) patchCanvas(surface, op.canvas);
    if (op.presentation === null) delete surface.presentation;
    else if (op.presentation !== undefined) surface.presentation = op.presentation;
  },
  'surface.setLayout'(p, op) {
    const surface = findSurface(p, op.surfaceId);
    requireThat(surface.kind !== 'component', '主组件使用自由布局');
    surface.layout = op.layout;
    if (op.canvas !== undefined) patchCanvas(surface, op.canvas);
    const frames = op.frames ?? {};
    requireThat(isRecord(frames), '图层尺寸记录无效');
    for (const layer of surface.components) {
      if (Object.hasOwn(frames, layer.id)) layer.frame = frames[layer.id];
      ensureFrame(surface, layer);
    }
  },
  'surface.remove'(p, op) {
    const surface = findSurface(p, op.surfaceId);
    requireThat(p.surfaces.includes(surface), '不能将主组件作为页面删除');
    p.surfaces.splice(p.surfaces.indexOf(surface), 1);
  },
  'surface.duplicate'(p, op) {
    const source = findSurface(p, op.surfaceId);
    requireThat(p.surfaces.includes(source), '不能通过此操作复制主组件');
    requireThat(p.surfaces.length < 48, '每个工程最多 48 个页面和弹层');
    const id = op.id ?? (source.kind === 'overlay' ? 'overlay-' : 'page-') + randomUUID().slice(0, 8);
    requireThat(isId(id) && !allSurfaces(p).some(item => item.id === id), '页面或弹层标识无效或已存在');
    const copy = structuredClone(source);
    copy.id = id;
    copy.name = (op.name?.trim() || (source.name + ' 副本')).slice(0, 120);
    const idMap = new Map(copy.components.map(layer => [layer.id, componentId()]));
    copy.components = copy.components.map(layer => {
      const next = { ...layer, id: idMap.get(layer.id) };
      if (layer.parentId != null && idMap.has(layer.parentId)) next.parentId = idMap.get(layer.parentId);
      if (next.action) {
        next.action.id = actionId();
        if (next.action.kind === 'setVariant' && idMap.has(next.action.targetId)) {
          next.action.targetId = idMap.get(next.action.targetId);
        }
      }
      return next;
    });
    if (Array.isArray(copy.annotations)) {
      copy.annotations = copy.annotations.map(note => ({
        ...note,
        id: 'note-' + randomUUID().slice(0, 8),
        ...(note.componentId && idMap.has(note.componentId) ? { componentId: idMap.get(note.componentId) } : {})
      }));
    }
    const index = p.surfaces.indexOf(source);
    p.surfaces.splice(index + 1, 0, copy);
  },
  'annotation.add'(p, op) {
    const surface = findSurface(p, op.surfaceId);
    surface.annotations ??= [];
    requireThat(surface.annotations.length < 60, '每个画板最多 60 条批注');
    const id = op.id ?? 'note-' + randomUUID().slice(0, 8);
    requireThat(isId(id) && !surface.annotations.some(n => n.id === id), '批注标识无效或已存在');
    requireThat(Number.isFinite(op.x) && Number.isFinite(op.y) && op.x >= 0 && op.y >= 0, '批注坐标无效');
    requireThat(isLabel(op.title) && isText(op.body ?? '', 1200), '批注标题需要 1–120 个字符');
    const note = { id, x: Math.round(op.x), y: Math.round(op.y), title: op.title.trim(), body: String(op.body ?? '').trim() };
    if (op.componentId) note.componentId = op.componentId;
    surface.annotations.push(note);
  },
  'annotation.edit'(p, op) {
    const surface = findSurface(p, op.surfaceId);
    const note = surface.annotations?.find(n => n.id === op.id);
    requireThat(note, '找不到要修改的批注');
    if (op.title !== undefined) {
      requireThat(isLabel(op.title), '批注标题需要 1–120 个字符');
      note.title = op.title.trim();
    }
    if (op.body !== undefined) {
      requireThat(isText(op.body, 1200), '批注正文不能超过 1200 字');
      note.body = op.body;
    }
    if (op.x !== undefined) { requireThat(Number.isFinite(op.x) && op.x >= 0, '批注横坐标无效'); note.x = Math.round(op.x); }
    if (op.y !== undefined) { requireThat(Number.isFinite(op.y) && op.y >= 0, '批注纵坐标无效'); note.y = Math.round(op.y); }
  },
  'annotation.remove'(p, op) {
    const surface = findSurface(p, op.surfaceId);
    const index = surface.annotations?.findIndex(n => n.id === op.id) ?? -1;
    requireThat(index !== -1, '找不到要删除的批注');
    surface.annotations.splice(index, 1);
    if (!surface.annotations.length) delete surface.annotations;
  },
  'component.add'(p, op) {
    const surface = findSurface(p, op.surfaceId);
    requireThat(COMPONENTS.includes(op.kind), '未知组件类型');
    requireUnusedLayerId(p, op.id);
    const component = { id: op.id, kind: op.kind, text: op.text ?? LAYERS[op.kind].text };
    setObjectParent(surface, component, op.parentId, op.layerId);
    if (op.kind === 'button') component.action = null;
    if (op.kind === 'image') component.assetId = op.assetId ?? null;
    if (op.kind === 'icon') {
      component.iconKey = op.iconKey ?? 'spark';
      component.iconSize = op.iconSize ?? 'md';
    }
    if (op.kind === 'shape') component.shape = op.shape ?? 'rect';
    if (op.kind === 'input') component.placeholder = op.placeholder ?? '输入内容';
    if (op.kind === 'check' && op.checked !== undefined) component.checked = op.checked;
    for (const key of ['name', 'variant', 'frame', 'hidden', 'locked']) {
      if (op[key] !== undefined) component[key] = op[key];
    }
    if (op.phone !== undefined) component.phone = op.phone;
    if (op.autoLayout !== undefined) {
      requireThat(op.kind === 'group', '只有容器可以设置自动布局');
      validateAutoLayout(op.autoLayout, requireThat);
      component.autoLayout = normalizeAutoLayout(op.autoLayout);
    }
    if (op.layoutGrow !== undefined) component.layoutGrow = op.layoutGrow;
    if (material[op.kind]) component.style = { ...material[op.kind] };
    if (op.style !== undefined) patchStyle(component, op.style);
    if (op.hoverStyle !== undefined) patchHoverStyle(component, op.hoverStyle);
    ensureFrame(surface, component);
    insertLayer(surface, component, op.index);
  },
  'component.edit'(p, op) {
    const { component } = findComponent(p, op.componentId);
    for (const key of ['text', 'hidden', 'locked']) {
      if (op[key] !== undefined) component[key] = op[key];
    }
    if (op.assetId !== undefined) {
      requireThat(component.kind === 'image', '图片只能设到图片组件上');
      component.assetId = op.assetId;
    }
    const kindSettings = { icon: ['iconKey', 'iconSize'], shape: ['shape'], input: ['placeholder'], check: ['checked'] };
    for (const [kind, fields] of Object.entries(kindSettings)) {
      for (const field of fields) {
        if (op[field] === undefined) continue;
        requireThat(component.kind === kind, '组件属性与类型不符');
        component[field] = op[field];
      }
    }
    for (const key of ['variant', 'name']) {
      if (op[key] === null) delete component[key];
      else if (op[key] !== undefined) component[key] = op[key];
    }
    if (op.autoLayout === null) {
      delete component.autoLayout;
    } else if (op.autoLayout !== undefined) {
      requireThat(component.kind === 'group', '只有容器可以设置自动布局');
      const merged = { ...component.autoLayout, ...op.autoLayout };
      validateAutoLayout(merged, requireThat);
      component.autoLayout = normalizeAutoLayout(merged);
    }
    if (op.layoutGrow === null) delete component.layoutGrow;
    else if (op.layoutGrow !== undefined) component.layoutGrow = op.layoutGrow;
    if (op.style !== undefined) patchStyle(component, op.style);
    if (op.hoverStyle !== undefined) patchHoverStyle(component, op.hoverStyle);
    if (op.frame !== undefined) {
      requireThat(isRecord(op.frame) && Object.keys(op.frame).length > 0 &&
        Object.keys(op.frame).every(key => Object.hasOwn(FRAME_LIMITS, key)), '图层的位置或尺寸属性无效');
      component.frame = { ...component.frame, ...op.frame };
    }
  },
  'component.setAutoLayout'(p, op) {
    const { surface, component } = findComponent(p, op.componentId);
    requireThat(component.kind === 'group', '只有容器可以设置自动布局');
    const device = op.device ?? 'desktop';
    requireThat(['desktop', 'phone'].includes(device), '设备须为 desktop 或 phone');
    if (device === 'phone') {
      requireThat(surface.phone, '请先为所属画板启用手机布局');
      if (op.autoLayout === null) {
        if (component.phone) {
          delete component.phone.autoLayout;
          if (!Object.keys(component.phone).length) delete component.phone;
        }
        return;
      }
      const next = normalizeAutoLayout({ ...component.autoLayout, ...component.phone?.autoLayout, ...op.autoLayout });
      validateAutoLayout(next, requireThat);
      component.phone = { ...component.phone, autoLayout: next };
      return;
    }
    if (op.autoLayout === null) {
      delete component.autoLayout;
      return;
    }
    const next = normalizeAutoLayout({ ...component.autoLayout, ...op.autoLayout });
    validateAutoLayout(next, requireThat);
    component.autoLayout = next;
  },
  'component.move'(p, op) {
    const { surface, component } = findComponent(p, op.componentId);
    const destination = findSurface(p, op.surfaceId);
    const branch = subtree(surface, component);
    const parentId = op.parentId === undefined && surface === destination ? (component.parentId ?? null) : (op.parentId ?? null);
    groupIn(destination, parentId);
    requireThat(!branch.some(layer => layer.id === parentId), '容器不能放到自己的子层中');
    requireThat(destination.kind !== 'component' || branch.every(layer => layer.kind !== 'instance'), '主组件中不能嵌套实例');
    const sourcePhone = onPhone(surface);
    const destinationPhone = onPhone(destination);
    const phoneFrame = sourcePhone?.components.find(item => item.id === component.id)?.frame;
    if (phoneFrame && destinationPhone && (surface !== destination || (component.parentId ?? null) !== parentId)) {
      const from = frameOrigin(sourcePhone, component.parentId);
      const to = frameOrigin(destinationPhone, parentId);
      setPhoneFrame(component, { ...phoneFrame, x: phoneFrame.x + from.x - to.x, y: phoneFrame.y + from.y - to.y });
    }
    const from = frameOrigin(surface, component.parentId);
    const to = frameOrigin(destination, parentId);
    if (component.frame) {
      component.frame.x += from.x - to.x;
      component.frame.y += from.y - to.y;
    }
    const previousLayer = planeOf(surface, component);
    const targetLayer = op.layerId ?? (surfacePlane(destination, previousLayer) ? previousLayer : BASE_PLANE);
    setObjectParent(destination, component, parentId, targetLayer);
    if (surface === destination) {
      surface.components.splice(surface.components.indexOf(component), 1);
    } else {
      const transferring = new Set(branch);
      surface.components = surface.components.filter(layer => !transferring.has(layer));
      destination.components.push(...branch.slice(1));
    }
    insertLayer(destination, component, op.index);
    for (const layer of branch) ensureFrame(destination, layer);
  },
  'component.remove'(p, op) {
    const { surface, component } = findComponent(p, op.componentId);
    const remove = new Set(subtree(surface, component));
    surface.components = surface.components.filter(item => !remove.has(item));
    const definition = p.definitions.find(item => item.master === surface);
    if (definition) pruneVariantOverrides(definition);
  },
  'component.paste': pasteComponents,
  'component.duplicate'(p, op) {
    const { surface, component } = findComponent(p, op.componentId);
    const siblings = objectSiblings(surface, component);
    const branch = subtree(surface, component);
    const rootId = op.id ?? componentId();
    requireUnusedLayerId(p, rootId);
    const ids = new Map(branch.map(layer => [layer.id, layer === component ? rootId : componentId()]));
    const [root, ...children] = branch.map(layer => {
      const next = structuredClone(layer);
      next.id = ids.get(layer.id);
      if (ids.has(layer.parentId)) next.parentId = ids.get(layer.parentId);
      if (next.action) next.action.id = actionId();
      return next;
    });
    if (root.frame) {
      root.frame.x = Math.min(FRAME_LIMITS.x[1], root.frame.x + 16);
      root.frame.y = Math.min(FRAME_LIMITS.y[1], root.frame.y + 16);
    }
    const phoneFrame = onPhone(surface)?.components.find(item => item.id === component.id)?.frame;
    if (phoneFrame) {
      setPhoneFrame(root, { ...phoneFrame, x: Math.min(FRAME_LIMITS.x[1], phoneFrame.x + 16),
        y: Math.min(FRAME_LIMITS.y[1], phoneFrame.y + 16) });
    }
    insertLayer(surface, root, siblings.indexOf(component) + 1);
    surface.components.push(...children);
  },
  'component.group'(p, op) {
    const surface = findSurface(p, op.surfaceId);
    requireThat(surface.layout === 'free' && Array.isArray(op.componentIds), '请在自由画布选择同级图层');
    requireUnusedLayerId(p, op.id);
    const ids = new Set(op.componentIds);
    const layers = surface.components.filter(item => ids.has(item.id));
    requireThat(layers.length === ids.size && layers.length >= 2, '至少选两个图层');
    const parentId = layers[0].parentId ?? null;
    const layerId = planeOf(surface, layers[0]);
    requireThat(layers.every(layer => (layer.parentId ?? null) === parentId && planeOf(surface, layer) === layerId),
      '请选择同一图层和容器内的对象');
    const siblings = objectSiblings(surface, layers[0]);
    const lastSelected = siblings.findLastIndex(layer => ids.has(layer.id));
    const index = siblings.slice(0, lastSelected).filter(layer => !ids.has(layer.id)).length;
    const frame = enclosingFrame(layers.map(layer => layer.frame));
    const phone = onPhone(surface);
    const phoneFrames = new Map(phone?.components.filter(layer => ids.has(layer.id)).map(layer => [layer.id, layer.frame]));
    const phoneGroup = phone ? enclosingFrame([...phoneFrames.values()]) : null;
    const group = { id: op.id, kind: 'group', name: op.name ?? '分组', text: '', frame };
    setObjectParent(surface, group, parentId, layerId);
    if (phoneGroup) setPhoneFrame(group, phoneGroup);
    for (const layer of layers) {
      layer.parentId = op.id;
      delete layer.layerId;
      layer.frame.x -= frame.x;
      layer.frame.y -= frame.y;
      const own = phoneFrames.get(layer.id);
      if (own) setPhoneFrame(layer, { ...own, x: own.x - phoneGroup.x, y: own.y - phoneGroup.y });
    }
    insertLayer(surface, group, index);
  },
  'component.ungroup'(p, op) {
    const { surface, component: group } = findComponent(p, op.componentId);
    requireThat(group.kind === 'group', '请选择要解散的容器');
    const parentId = group.parentId ?? null;
    const children = childrenOf(surface, group.id);
    const index = objectSiblings(surface, group).indexOf(group);
    const layerId = planeOf(surface, group);
    const phone = onPhone(surface);
    const phoneFrom = phone && frameOrigin(phone, group.id);
    const phoneTo = phone && frameOrigin(phone, parentId);
    const parentOrigin = frameOrigin(surface, parentId);
    const groupOrigin = frameOrigin(surface, group.id);
    const remove = new Set([group, ...children]);
    surface.components = surface.components.filter(item => !remove.has(item));
    children.forEach((child, order) => {
      setObjectParent(surface, child, parentId, layerId);
      if (child.frame) {
        child.frame.x += groupOrigin.x - parentOrigin.x;
        child.frame.y += groupOrigin.y - parentOrigin.y;
      }
      const projected = phone?.components.find(item => item.id === child.id)?.frame;
      if (projected) setPhoneFrame(child, { ...projected, x: projected.x + phoneFrom.x - phoneTo.x,
        y: projected.y + phoneFrom.y - phoneTo.y });
      if (group.hidden) child.hidden = true;
      if (group.locked) child.locked = true;
      insertLayer(surface, child, index + order);
    });
    const definition = p.definitions.find(item => item.master === surface);
    if (definition) pruneVariantOverrides(definition);
  },
  'action.set'(p, op) {
    const { component } = findComponent(p, op.componentId);
    requireThat(ACTIONABLE_KINDS.includes(component.kind), '此组件不支持设置点击动作');
    if (op.kind === null) {
      if (component.kind === 'button') component.action = null;
      else delete component.action;
      return;
    }
    const next = { id: component.action?.id ?? op.actionId ?? actionId(), kind: op.kind, targetId: op.targetId ?? null };
    if (op.kind === 'setVariant') next.variantId = op.variantId ?? 'base';
    if (op.kind === 'showToast') {
      next.message = op.message;
      if (op.tone !== undefined) next.tone = op.tone;
    }
    component.action = next;
  }
};

export const OPERATION_NAMES = Object.freeze(Object.keys(operations));

export function applyOperations(current, edits) {
  requireThat(Array.isArray(edits) && edits.length > 0 && edits.length <= MAX_OPERATIONS, `每次需要 1–${MAX_OPERATIONS} 条操作`);
  const project = upgradeProject(structuredClone(current));
  for (const [index, op] of edits.entries()) {
    try {
      requireThat(isRecord(op) && typeof op.op === 'string' && Object.hasOwn(operations, op.op), `未知操作 ${op?.op ?? ''}`);
      operations[op.op](project, op);
    } catch (error) {
      if (!(error instanceof WorkshopError)) throw error;
      const target = {};
      for (const key of ['componentId', 'surfaceId', 'definitionId', 'id']) {
        if (isId(op?.[key])) target[key] = op[key];
      }
      throw new WorkshopError(`第 ${index + 1} 条操作 · ${error.message}`, error.status,
        { operationNumber: index + 1, operation: op?.op, ...target, validation: error.details });
    }
  }
  project.revision += 1;
  return assertProject(project);
}

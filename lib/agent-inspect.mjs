import { BASE_VARIANT, resolvedInstance } from '../public/component-library.js';
import { LAYERS } from '../public/design.js';
import { DEFAULT_CONSTRAINTS, effectiveSurface, hasPhoneOverrides } from '../public/responsive.js';
import { orderedRoots, planeOf, surfacePlane } from '../public/stacking.js';
import { computeAutoChildBoxes } from '../public/auto-layout.js';
import { WorkshopError, assetFilename, isId, upgradeProject } from './project.mjs';

const MAX_OBJECTS = 300;
const MAX_FINDINGS = 120;
const MAX_LINKS = 160;
const MAX_DEFINITIONS = 100;
const MAX_DEFINITION_NODES = 120;
const MAX_VARIANT_OVERRIDES = 100;
const MAX_ASSETS = 80;
const MAX_TEXT = 160;
const PIXEL_TOLERANCE = 1;
const DEVICES = ['desktop', 'phone'];

function rounded(value) {
  return Math.round(value * 100) / 100;
}

function boundedText(value, limit = MAX_TEXT) {
  const text = String(value ?? '');
  return text.length > limit ? Array.from(text).slice(0, limit - 1).join('') + '…' : text;
}

function projectInfo(project) {
  return {
    id: project.id, title: project.name, revision: project.revision,
    schemaVersion: project.schemaVersion, startPageId: project.startPageId,
    phoneBreakpoint: project.phoneBreakpoint
  };
}

function resolveProjectSurfaces(project, surfaceId, includeMasters = false) {
  if (surfaceId === undefined) return project.surfaces;
  const surface = project.surfaces.find(item => item.id === surfaceId);
  const master = includeMasters && project.definitions.find(item => item.id === surfaceId)?.master;
  if (surface || master) return [surface || master];
  throw new WorkshopError(`找不到画板 ${surfaceId}`, 404);
}

function projectInstanceResolver(project) {
  const cache = new Map();
  return component => {
    if (component.kind !== 'instance') return undefined;
    const key = component.definitionId + ':' + component.variantId;
    if (!cache.has(key)) cache.set(key, resolvedInstance(project, component));
    return cache.get(key);
  };
}

function componentName(component) {
  return component.name || boundedText(component.text?.trim().split('\n')[0], 80) ||
    (component.kind === 'instance' ? '组件实例' : LAYERS[component.kind]?.name) || component.id;
}

function childrenIndex(board) {
  const children = new Map();
  for (const component of board.components) {
    const list = children.get(component.parentId ?? null) ?? [];
    list.push(component);
    children.set(component.parentId ?? null, list);
  }
  return children;
}

function borderWidths(style) {
  if (!style?.['border-style'] || style['border-style'] === 'none') return [0, 0, 0, 0];
  const tokens = (style['border-width'] ?? '3px').trim().split(/\s+/);
  if (!tokens.every(token => /^\d+(?:\.\d+)?px$/.test(token) || /^0(?:\.0+)?$/.test(token))) return null;
  const [top, right = top, bottom = top, left = right] = tokens.map(Number.parseFloat);
  return [top, right, bottom, left];
}

function innerBox(box, widths) {
  const [top, right, bottom, left] = widths;
  return {
    x: box.x + left, y: box.y + top,
    width: Math.max(0, box.width - left - right), height: Math.max(0, box.height - top - bottom)
  };
}

function childBox(component, state) {
  if (!state.inner || !component.frame) return null;
  if (state.autoBoxes?.has(component.id)) return state.autoBoxes.get(component.id);
  const { x, y, width, height } = component.frame;
  if (state.basis && (state.basis.width <= 0 || state.basis.height <= 0)) return null;
  const sx = state.basis ? state.inner.width / state.basis.width : 1;
  const sy = state.basis ? state.inner.height / state.basis.height : 1;
  return {
    x: state.inner.x + x * sx, y: state.inner.y + y * sy,
    width: width * sx, height: height * sy
  };
}

function area(width, height) { return { x: 0, y: 0, width, height }; }

function printableBox(box) {
  return Object.fromEntries(Object.entries(box).map(([key, value]) => [key, rounded(value)]));
}

function rotates(style) { return Number.parseFloat(style?.rotate || '0') % 360 !== 0; }

function* walkObjects(board, resolve) {
  const start = {
    inner: board.layout === 'free' ? area(board.canvas.width, board.canvas.height) : null,
    clips: [], hidden: false, locked: false, instance: null, planeId: null, basis: null, measured: true
  };

  function* visit(index, component, state, order) {
    const plane = !state.instance && surfacePlane(board, state.planeId ?? planeOf(board, component));
    const instance = resolve(component);
    const box = childBox(component, state);
    const measured = state.measured && !rotates(component.style);
    const hidden = state.hidden || Boolean(plane?.hidden) || Boolean(component.hidden);
    const locked = state.locked || Boolean(plane?.locked) || Boolean(component.locked);
    const entry = {
      component, box, measured, hidden, locked, planeId: state.planeId ?? plane?.id,
      instance: state.instance, clips: state.clips, resolved: instance, order
    };
    yield entry;

    // Absolute child positions start at the padding edge, inside the CSS border.
    const widths = borderWidths(component.style);
    const inner = box && widths ? innerBox(box, widths) : null;
    const overflow = component.style?.overflow ?? (instance ? 'clip' : 'visible');
    const clips = measured && inner && ['hidden', 'clip'].includes(overflow)
      ? [...state.clips, { bounds: inner, id: component.id, instance: state.instance }]
      : state.clips;
    const directChildren = instance ? [] : (index.get(component.id) ?? []);
    const autoBoxes = !instance && component.autoLayout && inner
      ? computeAutoChildBoxes(inner, component.autoLayout, directChildren)
      : null;
    const next = { hidden, locked, planeId: entry.planeId, measured, inner, clips, autoBoxes,
      instance: state.instance, basis: state.instance ? component.frame : null };
    if (instance) {
      const nested = instance.surface;
      const parts = childrenIndex(nested);
      const inside = { ...next, instance: { id: component.id, definitionId: instance.definition.id, variantId: instance.variant.id },
        basis: nested.canvas, autoBoxes: null };
      for (const [partOrder, part] of orderedRoots(nested).entries()) yield* visit(parts, part, inside, partOrder);
    } else {
      for (const [childOrder, child] of directChildren.entries()) {
        yield* visit(index, child, next, childOrder);
      }
    }
  }

  const index = childrenIndex(board);
  const orders = new Map();
  for (const component of orderedRoots(board)) {
    const id = planeOf(board, component);
    const order = orders.get(id) ?? 0;
    orders.set(id, order + 1);
    yield* visit(index, component, start, order);
  }
}

function actionLink(surfaceId, entry) {
  const { component, instance, hidden } = entry;
  if (!component.action) return undefined;
  return {
    surfaceId,
    componentId: instance?.id ?? component.id,
    ...(instance ? { partId: component.id, definitionId: instance.definitionId, variantId: instance.variantId } : {}),
    actionId: component.action.id,
    label: boundedText(component.text || componentName(component), 90),
    kind: component.action.kind,
    targetId: component.action.targetId,
    ...(component.action.variantId ? { variantId: component.action.variantId } : {}),
    ...(component.action.message ? { message: boundedText(component.action.message, 90), tone: component.action.tone ?? 'neutral' } : {}),
    visible: !hidden
  };
}

function readNavigation(navigation, link) {
  if (!link.visible) return;
  if (link.kind === 'navigate') navigation.navigateTo.add(link.targetId);
  if (link.kind === 'openOverlay') navigation.opensOverlays.add(link.targetId);
  if (link.kind === 'back') navigation.hasBack = true;
  if (link.kind === 'closeOverlay') navigation.hasClose = true;
}

function instanceDescription(entry) {
  const { definition, variant, surface } = entry.resolved;
  const visibleText = [];
  const hidden = new Set();
  const roles = new Set();
  let visiblePartCount = 0;
  const visit = component => {
    if (component.hidden || hidden.has(component.parentId)) {
      hidden.add(component.id);
      return;
    }
    if (visibleText.length < 4 && component.text) {
      visibleText.push({ partId: component.id, kind: component.kind, text: boundedText(component.text, 80) });
    }
    roles.add(component.kind);
    visiblePartCount += 1;
  };
  const index = childrenIndex(surface);
  const visitBranch = component => {
    visit(component);
    for (const child of index.get(component.id) ?? []) visitBranch(child);
  };
  for (const root of orderedRoots(surface)) visitBranch(root);
  return {
    definitionId: definition.id, definitionName: definition.name, variantId: variant.id, variantName: variant.name,
    visiblePartCount, roles: [...roles], visibleText
  };
}

function describeObject(entry, source, board, device) {
  const { component } = entry;
  return {
    id: component.id, kind: component.kind, name: componentName(component),
    parentId: component.parentId ?? null, layerId: entry.planeId, stackIndex: entry.order,
    localHidden: Boolean(component.hidden), hidden: entry.hidden, locked: entry.locked,
    ...(component.frame ? { frame: { ...component.frame } } : {}),
    ...(entry.box && entry.measured ? { boardFrame: printableBox(entry.box) } : {}),
    ...(component.style ? { style: { ...component.style } } : {}),
    ...(component.hoverStyle ? { hoverStyle: { ...component.hoverStyle } } : {}),
    ...(component.autoLayout ? { autoLayout: { ...component.autoLayout } } : {}),
    ...(component.layoutGrow ? { layoutGrow: true } : {}),
    ...(component.text ? { text: boundedText(component.text), ...(component.text.length > MAX_TEXT ? { textTruncated: true } : {}) } : {}),
    ...(component.action ? { action: { ...component.action } } : {}),
    ...(component.kind === 'image' ? { assetId: component.assetId } : {}),
    ...(component.kind === 'text' && component.variant ? { textVariant: component.variant } : {}),
    ...(component.kind === 'icon' ? { iconKey: component.iconKey, iconSize: component.iconSize } : {}),
    ...(component.kind === 'shape' ? { shape: component.shape } : {}),
    ...(component.kind === 'input' ? { placeholder: component.placeholder } : {}),
    ...(component.kind === 'check' ? { checked: Boolean(component.checked) } : {}),
    ...(board.phone ? { constraints: { ...DEFAULT_CONSTRAINTS, ...source.constraints },
      phoneOverrides: hasPhoneOverrides(source), geometryScope: device === 'phone' ? 'phone' : 'desktop' } : {}),
    ...(entry.resolved ? { instance: instanceDescription(entry) } : {})
  };
}

function describeDefinition(definition, total, budget) {
  const { master, variants } = definition;
  const partLimit = Math.min(master.components.length, budget.parts);
  budget.parts -= partLimit;
  return {
    id: definition.id, name: definition.name, canvas: { ...master.canvas },
    partCount: master.components.length,
    parts: master.components.slice(0, partLimit).map(component => ({
      id: component.id, parentId: component.parentId ?? null, kind: component.kind,
      name: componentName(component), text: boundedText(component.text, 80)
    })),
    ...(master.components.length > partLimit ? { omittedParts: master.components.length - partLimit } : {}),
    instanceCount: total ?? 0,
    variants: [{ id: BASE_VARIANT, name: '默认' }, ...variants.map(variant => {
      const keys = Object.entries(variant.overrides);
      const count = Math.min(budget.overrides, keys.length);
      budget.overrides -= count;
      return {
        id: variant.id, name: variant.name,
        overriddenParts: keys.slice(0, count).map(([componentId, patch]) => ({ componentId, fields: Object.keys(patch) })),
        ...(count < keys.length ? { omittedOverrides: keys.length - count } : {})
      };
    })]
  };
}

export function inspectProject(project, { surfaceId, device = 'desktop', componentIds,
  detail = surfaceId || componentIds ? 'objects' : 'summary' } = {}) {
  project = upgradeProject(project);
  if (!DEVICES.includes(device)) throw new WorkshopError('device 须为 desktop 或 phone');
  if (detail === 'full') detail = 'objects';
  if (!['summary', 'objects'].includes(detail)) throw new WorkshopError('detail 须为 summary 或 objects');
  if (componentIds && (detail !== 'objects' || !Array.isArray(componentIds) || !componentIds.every(isId))) {
    throw new WorkshopError('componentIds 需要有效的对象 ID，且 detail 须为 objects');
  }

  const resolve = projectInstanceResolver(project);
  const selection = componentIds ? new Set(componentIds) : null;
  const missing = new Set(componentIds);
  const links = [];
  const instances = new Map();
  for (const surface of project.surfaces) {
    for (const component of surface.components) {
      if (component.kind === 'instance') instances.set(component.definitionId, (instances.get(component.definitionId) ?? 0) + 1);
    }
  }
  let objectsLeft = MAX_OBJECTS;
  let linkCount = 0;
  const canvases = [];
  for (const raw of resolveProjectSurfaces(project, surfaceId, true)) {
    const board = effectiveSurface(raw, device);
    const source = new Map(raw.components.map(component => [component.id, component]));
    const navigation = { navigateTo: new Set(), opensOverlays: new Set(), hasBack: false, hasClose: false };
    const objects = [];
    const kinds = {};
    let matchingCount = 0;
    for (const entry of walkObjects(board, resolve)) {
      const link = actionLink(board.id, entry);
      if (link) {
        readNavigation(navigation, link);
        linkCount += 1;
        if (links.length < MAX_LINKS) links.push(link);
      }
      if (entry.instance) continue;
      const { component } = entry;
      kinds[component.kind] = (kinds[component.kind] ?? 0) + 1;
      if (selection && !selection.has(component.id)) continue;
      matchingCount += 1;
      missing.delete(component.id);
      if (detail === 'objects' && objectsLeft > 0) {
        objects.push(describeObject(entry, source.get(component.id), board, device));
        objectsLeft -= 1;
      }
    }
    canvases.push({
      id: board.id, title: board.name, kind: board.kind, layout: board.layout,
      ...(board.presentation ? { presentation: board.presentation } : {}),
      canvas: { ...board.canvas },
      ...(raw.phone ? {
        desktopCanvas: { ...raw.canvas }, phoneCanvas: { ...raw.phone.canvas }
      } : {}),
      hasPhoneLayout: Boolean(raw.phone), objectCount: board.components.length, objectKinds: kinds,
      layers: board.layers.map((plane, stackIndex) => ({
        id: plane.id, name: plane.name, stackIndex, hidden: Boolean(plane.hidden), locked: Boolean(plane.locked)
      })),
      navigation: {
        ...navigation, navigateTo: [...navigation.navigateTo], opensOverlays: [...navigation.opensOverlays]
      },
      ...(detail === 'objects' ? {
        objects, omittedObjects: matchingCount - objects.length
      } : {})
    });
  }

  const selectedDefinition = project.definitions.find(definition => definition.id === surfaceId);
  const definitions = selectedDefinition
    ? [selectedDefinition, ...project.definitions.filter(definition => definition !== selectedDefinition)]
    : project.definitions;
  const budget = { parts: MAX_DEFINITION_NODES, overrides: MAX_VARIANT_OVERRIDES };
  return {
    project: projectInfo(project), device, detail, surfaces: canvases,
    ...(selection ? { missingComponentIds: [...missing] } : {}),
    definitions: definitions.slice(0, MAX_DEFINITIONS).map(item => describeDefinition(item, instances.get(item.id), budget)),
    links,
    assets: project.assets.slice(0, MAX_ASSETS).map(asset => ({
      id: asset.id, name: asset.name, mime: asset.mime, bytes: asset.bytes, path: '/assets/' + assetFilename(asset)
    })),
    limits: {
      omittedLinks: linkCount - links.length, omittedAssets: Math.max(0, project.assets.length - MAX_ASSETS),
      omittedDefinitions: Math.max(0, definitions.length - MAX_DEFINITIONS)
    }
  };
}

function overhang(outer, box) {
  const values = {
    left: outer.x - box.x,
    top: outer.y - box.y,
    right: box.x + box.width - outer.x - outer.width,
    bottom: box.y + box.height - outer.y - outer.height
  };
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value > PIXEL_TOLERANCE)
    .map(([side, value]) => [side, rounded(value)]));
}

function measures(outer, box) {
  const overflow = overhang(outer, box);
  if (!Object.keys(overflow).length) return undefined;
  return { actual: printableBox(box), expected: printableBox(outer), overflow };
}

function auditedObject(surfaceId, device, entry) {
  return {
    surfaceId, device, componentId: entry.instance?.id ?? entry.component.id,
    ...(entry.instance ? { partId: entry.component.id, definitionId: entry.instance.definitionId,
      variantId: entry.instance.variantId } : {}),
    label: boundedText(componentName(entry.component), 80)
  };
}

function auditGeometry(board, device, entry, report) {
  if (entry.hidden || !entry.box || !entry.measured || board.layout !== 'free') return;
  const artboard = area(board.canvas.width, board.canvas.height);
  const coords = measures(artboard, entry.box);
  const which = auditedObject(board.id, device, entry);
  if (coords) {
    report({ ...which, code: 'OFF_CANVAS', severity: 'warning', message: '对象超出画板可见范围。', ...coords });
    return;
  }
  // Report the nearest clipping ancestor once per object.
  for (let i = entry.clips.length - 1; i >= 0; i--) {
    const clip = entry.clips[i];
    const bounds = measures(clip.bounds, entry.box);
    if (!bounds) continue;
    report({
      ...which, code: 'CLIPPED_BY_CONTAINER', severity: 'warning', message: '对象被设置裁切的容器遮住了一部分或全部。',
      containerId: clip.instance?.id ?? clip.id,
      ...(clip.instance ? { containerPartId: clip.id } : {}), ...bounds
    });
    return;
  }
}

function reachableSurfaces(project, adjacency) {
  const visited = new Set([project.startPageId]);
  const queue = [project.startPageId];
  for (const node of queue) {
    for (const target of adjacency.get(node) ?? []) {
      if (!visited.has(target)) {
        visited.add(target);
        queue.push(target);
      }
    }
  }
  return visited;
}

export function auditProject(project, { surfaceId, device = 'both' } = {}) {
  project = upgradeProject(project);
  if (device !== 'both' && !DEVICES.includes(device)) throw new WorkshopError('device 须为 desktop、phone 或 both');
  const devices = device === 'both' ? DEVICES : [device];
  const audited = new Set(resolveProjectSurfaces(project, surfaceId).map(surface => surface.id));
  const resolve = projectInstanceResolver(project);
  const warnings = [];
  const info = [];
  const counts = { warning: 0, info: 0 };
  const report = finding => {
    counts[finding.severity]++;
    const collection = finding.severity === 'warning' ? warnings : info;
    if (collection.length < MAX_FINDINGS) collection.push(finding);
  };
  for (const current of devices) {
    const adjacency = new Map();
    const overlaysWithClose = new Set();
    for (const raw of project.surfaces) {
      const board = effectiveSurface(raw, current);
      const targets = new Set();
      adjacency.set(board.id, targets);
      const enabled = audited.has(board.id);
      if (enabled && current === 'phone' && raw.layout === 'free' && !raw.phone &&
        raw.canvas.width > raw.canvas.height && raw.canvas.width > 390) {
        report({ code: 'PHONE_USES_SCALED_DESKTOP', severity: 'info', surfaceId: board.id, device: current,
          message: '这块横向画板没有手机布局。窄屏预览沿用桌面画板并整体缩放。',
          actual: { width: raw.canvas.width, height: raw.canvas.height } });
      }
      for (const entry of walkObjects(board, resolve)) {
        if (enabled) auditGeometry(board, current, entry, report);
        if (entry.hidden || !entry.component.action) continue;
        const { kind, targetId } = entry.component.action;
        if (kind === 'navigate' || kind === 'openOverlay') targets.add(targetId);
        if (kind === 'closeOverlay' && board.kind === 'overlay') overlaysWithClose.add(board.id);
      }
    }

    const reachable = reachableSurfaces(project, adjacency);
    for (const surface of project.surfaces) {
      if (!audited.has(surface.id)) continue;
      const which = { surfaceId: surface.id, device: current, label: surface.name };
      if (surface.kind === 'page' && !reachable.has(surface.id)) {
        report({ ...which, code: 'UNREACHABLE_PAGE', severity: 'warning',
          message: '从起始页的可见点击动作无法到达此页。', startPageId: project.startPageId });
      }
      if (surface.kind === 'overlay' && reachable.has(surface.id) && !overlaysWithClose.has(surface.id)) {
        report({ ...which, code: 'OVERLAY_NO_CLOSE_ACTION', severity: 'info',
          message: '这个可到达的弹层没有可见的关闭按钮动作。' });
      }
    }
  }
  const findings = [...warnings, ...info].slice(0, MAX_FINDINGS);
  const omittedFindings = counts.warning + counts.info - findings.length;
  return {
    project: projectInfo(project), devices: [...devices], findings,
    counts, truncated: omittedFindings > 0, omittedFindings
  };
}

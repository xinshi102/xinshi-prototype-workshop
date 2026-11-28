import { BASE_VARIANT, findDefinition, findVariant, layerWithVariant, resolvedInstance } from '../public/component-library.js';
import { FRAME_LIMITS, HOVER_STYLE_KEYS, LAYERS, STYLE_RULES } from '../public/design.js';
import { validateAutoLayout } from '../public/auto-layout.js';
import { orderedRoots } from '../public/stacking.js';
import { BASE_LAYER_ID, makeDefaultLayers } from './layer-ops.mjs';

const PATCH_FIELDS = ['text', 'frame', 'style', 'hoverStyle', 'autoLayout', 'layoutGrow', 'hidden', 'variant',
  'iconKey', 'iconSize', 'shape', 'assetId', 'placeholder', 'checked'];
const KIND_FIELDS = {
  variant: 'text', iconKey: 'icon', iconSize: 'icon', shape: 'shape', assetId: 'image',
  placeholder: 'input', checked: 'check', autoLayout: 'group'
};
const MASTER_FIELDS = [...PATCH_FIELDS, 'kind', 'name', 'locked', 'action'];
const INSTANCE_FIELDS = ['name', 'frame', 'parentId', 'layerId', 'hidden', 'locked', 'phone', 'constraints', 'action', 'layoutGrow', 'hoverStyle'];
const isRecord = value => value && typeof value === 'object' && !Array.isArray(value);
const isLabel = value => typeof value === 'string' && value.length <= 120 && value.trim().length > 0;
const isOrdinaryLayer = layer => isRecord(layer) && layer.kind !== 'instance' && Object.hasOwn(LAYERS, layer.kind);
const inRange = (value, [min, max]) => Number.isFinite(value) && value >= min && value <= max;

function validateFramePatch(patch, requireThat) {
  requireThat(isRecord(patch), '尺寸或位置无效');
  for (const [key, value] of Object.entries(patch)) {
    requireThat(Object.hasOwn(FRAME_LIMITS, key) && inRange(value, FRAME_LIMITS[key]), '尺寸或位置无效');
  }
}

function validateOverride(override, layer, requireThat) {
  requireThat(isRecord(override) && Object.keys(override).length > 0, '变体覆盖项无效');
  for (const [key, value] of Object.entries(override)) {
    requireThat(PATCH_FIELDS.includes(key), `变体不支持覆盖 ${key}`);
    requireThat(!Object.hasOwn(KIND_FIELDS, key) || KIND_FIELDS[key] === layer.kind, '属性与图层类型不符');
    if (key === 'text') requireThat(typeof value === 'string' && value.length <= 3000, '变体文字无效');
    if (key === 'frame') validateFramePatch(value, requireThat);
    if (key === 'style') {
      requireThat(isRecord(value), '样式须按属性记录');
      for (const [styleKey, styleValue] of Object.entries(value)) {
        requireThat(Object.hasOwn(STYLE_RULES, styleKey) && (styleValue === null ||
          (typeof styleValue === 'string' && styleValue.length <= 600 && STYLE_RULES[styleKey].test(styleValue))),
        `样式 ${styleKey} 的值无效`);
      }
    }
    if (key === 'hoverStyle' && value !== null) {
      requireThat(isRecord(value), '悬停样式须按属性记录');
      for (const [styleKey, styleValue] of Object.entries(value)) {
        requireThat(HOVER_STYLE_KEYS.includes(styleKey) && (styleValue === null ||
          (typeof styleValue === 'string' && styleValue.length <= 600 && STYLE_RULES[styleKey].test(styleValue))),
        `悬停样式 ${styleKey} 的值无效`);
      }
    }
    if (key === 'autoLayout' && value !== null) validateAutoLayout(value, requireThat);
    if (key === 'layoutGrow') requireThat(typeof value === 'boolean', '自动布局填充设置无效');
  }
}

export function validateLibrary(project, { requireThat, isId, validateLayerProperties }) {
  requireThat(Array.isArray(project.definitions), '主组件列表无效');
  const definitions = new Map();
  const pageIds = new Set(project.surfaces.map(surface => surface?.id));
  for (const definition of project.definitions) {
    requireThat(isRecord(definition) && isId(definition.id) && isLabel(definition.name) &&
      !definitions.has(definition.id) && !pageIds.has(definition.id), '主组件名称或标识无效');
    const { id, name, master, variants } = definition;
    requireThat(isRecord(master) && master.id === id && master.name === name && master.kind === 'component' &&
      master.layout === 'free', '主组件画板信息无效');
    requireThat(isRecord(master.canvas) && inRange(master.canvas.width, FRAME_LIMITS.width) &&
      inRange(master.canvas.height, FRAME_LIMITS.height) && master.canvas.background === 'transparent', '主组件画板尺寸或背景无效');
    requireThat(Array.isArray(master.layers), '主组件没有图层列表');
    requireThat(Array.isArray(master.components), '主组件图层列表无效');
    requireThat(Array.isArray(variants), '主组件的变体列表无效');
    definitions.set(id, definition);

    const nodes = new Map();
    for (const layer of master.components) {
      requireThat(isOrdinaryLayer(layer) && isId(layer.id) && !nodes.has(layer.id), '主组件中的图层无效或重复');
      nodes.set(layer.id, layer);
    }
    const variantIds = new Set([BASE_VARIANT]);
    for (const variant of variants) {
      requireThat(isRecord(variant) && isId(variant.id) && !variantIds.has(variant.id) && isLabel(variant.name) &&
        isRecord(variant.overrides), '变体信息无效或重复');
      variantIds.add(variant.id);
      for (const [layerId, override] of Object.entries(variant.overrides)) {
        const layer = nodes.get(layerId);
        requireThat(layer, `变体覆盖的图层 ${layerId} 不存在`);
        validateOverride(override, layer, requireThat);
        validateLayerProperties(layerWithVariant(layer, override), 'free');
      }
    }
  }

  for (const surface of project.surfaces) {
    requireThat(isRecord(surface) && Array.isArray(surface.components), '画板对象列表无效');
    for (const layer of surface.components) {
      if (layer?.kind !== 'instance') continue;
      const definition = definitions.get(layer.definitionId);
      requireThat(definition, `实例 ${layer.id} 的主组件不存在`);
      requireThat(typeof layer.variantId === 'string' && findVariant(definition, layer.variantId),
        `实例 ${layer.id} 的变体不存在`);
    }
  }
}

export function pruneVariantOverrides(definition) {
  const ids = new Set(definition.master.components.map(layer => layer.id));
  for (const variant of definition.variants) {
    for (const id of Object.keys(variant.overrides)) {
      if (!ids.has(id)) delete variant.overrides[id];
    }
  }
}

function branchOf(surface, root, requireThat) {
  const byParent = new Map();
  for (const layer of surface.components) {
    const siblings = byParent.get(layer.parentId) ?? [];
    siblings.push(layer);
    byParent.set(layer.parentId, siblings);
  }
  const layers = [];
  const seen = new Set();
  function visit(layer) {
    requireThat(!seen.has(layer.id), '容器图层的父级形成循环');
    requireThat(isOrdinaryLayer(layer) && layer.frame, '主组件只能包含带位置和尺寸的普通图层');
    seen.add(layer.id);
    layers.push(layer);
    for (const child of byParent.get(layer.id) ?? []) visit(child);
  }
  visit(root);
  return layers;
}

function selectFields(layer, keys) {
  return Object.fromEntries(keys.filter(key => Object.hasOwn(layer, key)).map(key => [key, structuredClone(layer[key])]));
}

function captureBranch(surface, branch, definitionId, componentId, actionId, partIds) {
  const [source] = branch;
  const ids = new Map(branch.map(layer => [layer.id, partIds?.[layer.id] ?? componentId()]));
  const components = branch.map(layer => {
    const copy = { id: ids.get(layer.id), ...selectFields(layer, MASTER_FIELDS) };
    if (layer === source) {
      copy.frame.x = 0;
      copy.frame.y = 0;
      delete copy.hidden;
      delete copy.locked;
    } else {
      copy.parentId = ids.get(layer.parentId);
    }
    if (copy.action) copy.action.id = actionId();
    return copy;
  });

  const instance = {
    id: source.id, kind: 'instance', text: '', definitionId, variantId: BASE_VARIANT,
    ...selectFields(source, INSTANCE_FIELDS)
  };
  const taken = new Set(branch);
  surface.components = surface.components.flatMap(layer => {
    if (layer === source) return [instance];
    return taken.has(layer) ? [] : [layer];
  });
  return components;
}

function initialFrame(master, host) {
  const { width, height } = master.canvas;
  const scale = Math.min(1, Math.max(4, host.width - 32) / width, Math.max(4, host.height - 32) / height);
  const w = Math.max(4, Math.round(width * scale * 10) / 10);
  const h = Math.max(4, Math.round(height * scale * 10) / 10);
  return { x: Math.min(24, Math.max(0, host.width - w)), y: Math.min(24, Math.max(0, host.height - h)),
    width: w, height: h };
}

export function createLibraryOperations({ requireThat, isId, findSurface, findComponent, insertLayer, componentId, actionId }) {
  function getDefinition(project, id) {
    const definition = findDefinition(project, id);
    requireThat(definition, `找不到主组件 ${id}`);
    return definition;
  }
  function getNamedVariant(definition, id) {
    const variant = definition.variants.find(item => item.id === id);
    requireThat(variant, '请选择一个可编辑的变体');
    return variant;
  }
  function getMasterLayer(definition, id) {
    const layer = definition.master.components.find(item => item.id === id);
    requireThat(layer, `找不到主组件图层 ${id}`);
    return layer;
  }
  function getAvailableId(project, id) {
    requireThat(isId(id) && !project.surfaces.some(surface => surface.components.some(layer => layer.id === id)) &&
      !project.definitions.some(definition => definition.master.components.some(layer => layer.id === id)), '图层标识无效或已存在');
    return id;
  }
  return {
    'definition.capture'(project, op) {
      const { id, name } = op;
      requireThat(isId(id) && isLabel(name) && !findDefinition(project, id) &&
        !project.surfaces.some(surface => surface.id === id), '主组件名称或标识无效');
      const { surface, component } = findComponent(project, op.componentId);
      requireThat(project.surfaces.includes(surface) && surface.layout === 'free', '请在自由画板选择要复用的图层');
      const branch = branchOf(surface, component, requireThat);
      let partIds;
      if (op.partIds !== undefined) {
        requireThat(isRecord(op.partIds), '主组件部件映射无效');
        const assigned = new Set();
        partIds = {};
        for (const layer of branch) {
          if (op.partIds[layer.id] !== undefined) {
            const nextId = getAvailableId(project, op.partIds[layer.id]);
            requireThat(!assigned.has(nextId), '主组件部件标识重复');
            assigned.add(nextId);
            partIds[layer.id] = nextId;
          }
        }
      }
      const { width, height } = component.frame;
      const components = captureBranch(surface, branch, id, componentId, actionId, partIds);
      project.definitions.push({
        id, name,
        master: { id, kind: 'component', name, layout: 'free', canvas: { width, height, background: 'transparent' },
          layers: makeDefaultLayers(), components },
        variants: []
      });
    },
    'definition.rename'(project, op) {
      const definition = getDefinition(project, op.definitionId);
      requireThat(isLabel(op.name), '主组件名称需要 1–120 个字符');
      definition.name = op.name;
      definition.master.name = op.name;
    },
    'definition.remove'(project, op) {
      const definition = getDefinition(project, op.definitionId);
      requireThat(!project.surfaces.some(surface => surface.components.some(layer =>
        layer.kind === 'instance' && layer.definitionId === definition.id)),
      '此主组件仍有实例在使用，请先删除或脱离这些实例');
      project.definitions.splice(project.definitions.indexOf(definition), 1);
    },
    'definition.addVariant'(project, op) {
      const definition = getDefinition(project, op.definitionId);
      requireThat(isId(op.id) && !findVariant(definition, op.id) && isLabel(op.name), '变体名称或标识无效');
      definition.variants.push({ id: op.id, name: op.name, overrides: {} });
    },
    'definition.renameVariant'(project, op) {
      const variant = getNamedVariant(getDefinition(project, op.definitionId), op.variantId);
      requireThat(isLabel(op.name), '变体名称需要 1–120 个字符');
      variant.name = op.name;
    },
    'definition.editVariant'(project, op) {
      const { definitionId, variantId, componentId: id, op: operation, ...changes } = op;
      const definition = getDefinition(project, definitionId);
      const variant = getNamedVariant(definition, variantId);
      const layer = getMasterLayer(definition, id);
      validateOverride(changes, layer, requireThat);
      const previous = Object.hasOwn(variant.overrides, id) ? variant.overrides[id] : {};
      const patched = { ...previous, ...changes };
      if (changes.frame) patched.frame = { ...previous.frame, ...changes.frame };
      if (changes.style) patched.style = { ...previous.style, ...changes.style };
      variant.overrides = { ...variant.overrides, [id]: patched };
    },
    'definition.resetVariantNode'(project, op) {
      const definition = getDefinition(project, op.definitionId);
      const variant = getNamedVariant(definition, op.variantId);
      getMasterLayer(definition, op.componentId);
      delete variant.overrides[op.componentId];
    },
    'definition.removeVariant'(project, op) {
      const definition = getDefinition(project, op.definitionId);
      const variant = getNamedVariant(definition, op.variantId);
      const instanceIds = new Set(project.surfaces.flatMap(surface => surface.components
        .filter(layer => layer.kind === 'instance' && layer.definitionId === definition.id)
        .map(layer => layer.id)));
      requireThat(!project.surfaces.some(surface => surface.components.some(layer => layer.kind === 'instance' &&
        layer.definitionId === definition.id && layer.variantId === variant.id)), '此变体仍有实例在使用，请先切换这些实例');
      requireThat(
        !definition.master.components.some(layer => layer.action?.kind === 'setVariant' && layer.action.targetId === 'self' && layer.action.variantId === variant.id) &&
        !project.surfaces.some(surface => surface.components.some(layer => layer.action?.kind === 'setVariant' &&
          layer.action.variantId === variant.id && (instanceIds.has(layer.action.targetId) || (layer.action.targetId === 'self' && instanceIds.has(layer.id))))),
        '仍有点击动作切换到此变体，请先修改对应交互'
      );
      definition.variants.splice(definition.variants.indexOf(variant), 1);
    },
    'instance.insert'(project, op) {
      const surface = findSurface(project, op.surfaceId);
      requireThat(project.surfaces.includes(surface), '主组件中不能嵌套链接实例');
      const definition = getDefinition(project, op.definitionId);
      const variant = findVariant(definition, op.variantId === undefined ? BASE_VARIANT : op.variantId);
      requireThat(variant, '变体不存在');
      const parent = op.parentId == null ? undefined : surface.components.find(layer => layer.id === op.parentId);
      requireThat(op.parentId == null || parent?.kind === 'group', '上级容器不存在');
      if (op.frame !== undefined) validateFramePatch(op.frame, requireThat);
      const instance = {
        id: getAvailableId(project, op.id), kind: 'instance', text: '',
        definitionId: definition.id, variantId: variant.id,
        frame: { ...initialFrame(definition.master, parent?.frame ?? surface.canvas), ...op.frame }
      };
      if (parent) instance.parentId = parent.id;
      else if (op.layerId !== undefined && op.layerId !== BASE_LAYER_ID) instance.layerId = op.layerId;
      insertLayer(surface, instance, op.index);
    },
    'instance.chooseVariant'(project, op) {
      const { component } = findComponent(project, op.componentId);
      requireThat(component.kind === 'instance', '请选择组件实例');
      const definition = getDefinition(project, component.definitionId);
      requireThat(typeof op.variantId === 'string' && findVariant(definition, op.variantId), '变体不存在');
      component.variantId = op.variantId;
    },
    'instance.detach'(project, op) {
      const { surface, component } = findComponent(project, op.componentId);
      requireThat(project.surfaces.includes(surface) && component.kind === 'instance', '请选择画板上的组件实例');
      const resolved = resolvedInstance(project, component);
      requireThat(resolved, '找不到实例关联的主组件');
      const { definition, surface: master } = resolved;
      const masterRoots = orderedRoots(master);
      requireThat(masterRoots.length > 0, '主组件没有可展开的图层');

      const singleRoot = masterRoots.length === 1;
      const rootId = op.id !== undefined ? getAvailableId(project, op.id) : componentId();
      const sx = component.frame.width / Math.max(1, master.canvas.width);
      const sy = component.frame.height / Math.max(1, master.canvas.height);
      const clampAxis = (val, [min, max]) => Math.max(min, Math.min(max, Math.round(val * 10) / 10));
      const scaleFrame = (frame, scalePos = true) => ({
        x: scalePos ? clampAxis(frame.x * sx, FRAME_LIMITS.x) : frame.x,
        y: scalePos ? clampAxis(frame.y * sy, FRAME_LIMITS.y) : frame.y,
        width: clampAxis(frame.width * sx, FRAME_LIMITS.width),
        height: clampAxis(frame.height * sy, FRAME_LIMITS.height)
      });

      const byMasterId = new Map(master.components.map(item => [item.id, item]));
      const idMap = new Map(master.components.map(item => [
        item.id, singleRoot && item.id === masterRoots[0].id ? rootId : componentId()
      ]));
      const detached = master.components.map(item => {
        const next = structuredClone(item);
        next.id = idMap.get(item.id);
        if (item.parentId != null) {
          next.parentId = idMap.get(item.parentId);
          const parent = byMasterId.get(item.parentId);
          if (!parent?.autoLayout && next.frame) next.frame = scaleFrame(next.frame, true);
        } else if (!singleRoot) {
          next.parentId = rootId;
          if (next.frame) next.frame = scaleFrame(next.frame, true);
        }
        if (next.action) {
          if (next.action.kind === 'setVariant' && next.action.targetId === 'self') {
            if (next.kind === 'button') next.action = null;
            else delete next.action;
          } else {
            next.action.id = actionId();
          }
        }
        return next;
      });

      let replacement;
      if (singleRoot) {
        const root = detached.find(item => item.id === rootId);
        root.frame = structuredClone(component.frame);
        if (component.name) root.name = component.name;
        else root.name ??= definition.name;
        if (component.parentId != null) root.parentId = component.parentId;
        if (component.layerId !== undefined) root.layerId = component.layerId;
        for (const field of ['hidden', 'locked', 'phone', 'constraints', 'layoutGrow']) {
          if (component[field] !== undefined) root[field] = structuredClone(component[field]);
        }
        if (component.action && !root.action) root.action = structuredClone(component.action);
        replacement = detached;
      } else {
        const wrapper = {
          id: rootId, kind: 'group', name: component.name ?? definition.name, text: '',
          frame: structuredClone(component.frame),
          ...(component.parentId != null ? { parentId: component.parentId } : {}),
          ...(component.layerId !== undefined ? { layerId: component.layerId } : {}),
          ...(component.hidden !== undefined ? { hidden: component.hidden } : {}),
          ...(component.locked !== undefined ? { locked: component.locked } : {}),
          ...(component.phone !== undefined ? { phone: structuredClone(component.phone) } : {}),
          ...(component.constraints !== undefined ? { constraints: structuredClone(component.constraints) } : {}),
          ...(component.layoutGrow !== undefined ? { layoutGrow: component.layoutGrow } : {}),
          ...(component.action ? { action: structuredClone(component.action) } : {})
        };
        replacement = [wrapper, ...detached];
      }
      const index = surface.components.indexOf(component);
      surface.components.splice(index, 1, ...replacement);
    },
    'definition.import'(project, op) {
      const { id, name, master, variants = [], surfaceId, instanceId, parentId, layerId, index } = op;
      requireThat(isId(id) && isLabel(name) && !findDefinition(project, id) &&
        !project.surfaces.some(surface => surface.id === id), '主组件名称或标识无效');
      requireThat(isRecord(master) && isRecord(master.canvas) && inRange(master.canvas.width, FRAME_LIMITS.width) &&
        inRange(master.canvas.height, FRAME_LIMITS.height) && Array.isArray(master.components) && master.components.length > 0,
      '导入的主组件内容无效');
      requireThat(Array.isArray(variants), '导入的变体列表无效');

      const partIdMap = new Map(master.components.map(layer => {
        requireThat(isOrdinaryLayer(layer), '导入的主组件只能包含普通图层');
        return [layer.id, componentId()];
      }));
      const remappedComponents = master.components.map(layer => {
        const next = structuredClone(layer);
        next.id = partIdMap.get(layer.id);
        if (layer.parentId != null) {
          requireThat(partIdMap.has(layer.parentId), '导入的主组件容器关系无效');
          next.parentId = partIdMap.get(layer.parentId);
        }
        if (next.action) {
          if (next.action.kind === 'navigate' || next.action.kind === 'openOverlay') {
            if (!project.surfaces.some(surface => surface.id === next.action.targetId)) {
              if (next.kind === 'button') next.action = null;
              else delete next.action;
            }
          } else if (next.action.kind === 'setVariant' && next.action.targetId !== 'self') {
            if (next.kind === 'button') next.action = null;
            else delete next.action;
          }
          if (next.action) next.action.id = actionId();
        }
        return next;
      });
      const remappedVariants = variants.map(variant => {
        requireThat(isRecord(variant) && isId(variant.id) && isLabel(variant.name) && isRecord(variant.overrides), '导入的变体信息无效');
        const overrides = {};
        for (const [oldPartId, patch] of Object.entries(variant.overrides)) {
          const mappedPartId = partIdMap.get(oldPartId);
          if (mappedPartId) overrides[mappedPartId] = structuredClone(patch);
        }
        return { id: variant.id, name: variant.name, overrides };
      });
      const importedMaster = {
        id,
        kind: 'component',
        name,
        layout: 'free',
        canvas: { width: master.canvas.width, height: master.canvas.height, background: 'transparent' },
        layers: makeDefaultLayers(),
        components: remappedComponents
      };
      project.definitions.push({ id, name, master: importedMaster, variants: remappedVariants });

      if (surfaceId !== undefined) {
        const surface = findSurface(project, surfaceId);
        requireThat(project.surfaces.includes(surface), '主组件中不能嵌套链接实例');
        const parent = parentId == null ? undefined : surface.components.find(layer => layer.id === parentId);
        requireThat(parentId == null || parent?.kind === 'group', '上级容器不存在');
        const instance = {
          id: instanceId !== undefined ? getAvailableId(project, instanceId) : componentId(),
          kind: 'instance',
          text: '',
          definitionId: id,
          variantId: BASE_VARIANT,
          frame: initialFrame(importedMaster, parent?.frame ?? surface.canvas)
        };
        if (parent) instance.parentId = parent.id;
        else if (layerId !== undefined && layerId !== BASE_LAYER_ID) instance.layerId = layerId;
        insertLayer(surface, instance, index);
      }
    }
  };
}

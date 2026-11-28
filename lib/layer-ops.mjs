export const BASE_LAYER_ID = 'base';
export const makeDefaultLayers = () => [{ id: BASE_LAYER_ID, name: '默认图层' }];

const validName = value => typeof value === 'string' && value.length <= 120 && value.trim().length > 0;
const rootLayerId = object => object.layerId ?? BASE_LAYER_ID;

export function validateLayers(surface, { requireThat, isId }) {
  requireThat(Array.isArray(surface.layers) && surface.layers.length > 0, '画板至少需要一个图层');
  const ids = new Set();
  for (const layer of surface.layers) {
    requireThat(layer && isId(layer.id) && !ids.has(layer.id), '图层标识无效或重复');
    requireThat(validName(layer.name), '图层名称需要 1–120 个字符');
    requireThat(['hidden', 'locked'].every(key => layer[key] === undefined || typeof layer[key] === 'boolean'),
      '图层状态无效');
    ids.add(layer.id);
  }
  requireThat(ids.has(BASE_LAYER_ID), '画板缺少默认图层');
  for (const object of surface.components) {
    requireThat(object && typeof object === 'object', '画板对象无效');
    if (object.parentId != null) {
      requireThat(object.layerId === undefined, '容器内的对象继承容器所在图层');
    } else {
      requireThat(ids.has(rootLayerId(object)) && (object.layerId === undefined || isId(object.layerId)),
        `对象 ${object.id} 所在图层不存在`);
    }
  }
}

export function createLayerOperations({ requireThat, isId }) {
  function findSurface(project, id) {
    const surface = project.surfaces.find(item => item.id === id);
    requireThat(surface, `找不到画板 ${id}`);
    return surface;
  }

  function findLayer(surface, id) {
    const layer = surface.layers.find(item => item.id === id);
    requireThat(layer, `找不到图层 ${id}`);
    return layer;
  }

  function assign(surface, destination, ids) {
    const positions = new Map(surface.layers.map((layer, index) => [layer.id, index]));
    const moving = surface.components.filter(object =>
      ids.has(object.id) && rootLayerId(object) !== destination);
    if (!moving.length) return;
    moving.sort((a, b) => positions.get(rootLayerId(a)) - positions.get(rootLayerId(b)));
    const moved = new Set(moving);
    surface.components = surface.components.filter(object => !moved.has(object));
    for (const object of moving) {
      if (destination === BASE_LAYER_ID) delete object.layerId;
      else object.layerId = destination;
      surface.components.push(object);
    }
  }

  return {
    'layer.add'(project, op) {
      const surface = findSurface(project, op.surfaceId);
      requireThat(isId(op.id) && !surface.layers.some(layer => layer.id === op.id), '图层标识无效或重复');
      requireThat(validName(op.name), '图层名称需要 1–120 个字符');
      surface.layers.push({ id: op.id, name: op.name });
    },
    'layer.edit'(project, op) {
      const surface = findSurface(project, op.surfaceId);
      const layer = findLayer(surface, op.layerId);
      const { name, hidden, locked } = op;
      requireThat(name === undefined || validName(name), '图层名称需要 1–120 个字符');
      requireThat(hidden === undefined || typeof hidden === 'boolean', '图层显隐状态无效');
      requireThat(locked === undefined || typeof locked === 'boolean', '图层锁定状态无效');
      if (name !== undefined) layer.name = name;
      if (hidden !== undefined) layer.hidden = hidden;
      if (locked !== undefined) layer.locked = locked;
    },
    'layer.move'(project, op) {
      const surface = findSurface(project, op.surfaceId);
      const layer = findLayer(surface, op.layerId);
      const index = op.index;
      requireThat(Number.isInteger(index) && index >= 0 && index < surface.layers.length, '目标图层顺序无效');
      surface.layers.splice(surface.layers.indexOf(layer), 1);
      surface.layers.splice(index, 0, layer);
    },
    'layer.remove'(project, op) {
      const surface = findSurface(project, op.surfaceId);
      const layer = findLayer(surface, op.layerId);
      requireThat(layer.id !== BASE_LAYER_ID, '默认图层不能移除');
      const members = surface.components.filter(object => object.parentId == null && rootLayerId(object) === layer.id);
      assign(surface, BASE_LAYER_ID, new Set(members.map(object => object.id)));
      surface.layers.splice(surface.layers.indexOf(layer), 1);
    },
    'layer.assign'(project, op) {
      const surface = findSurface(project, op.surfaceId);
      const layer = findLayer(surface, op.layerId);
      requireThat(Array.isArray(op.componentIds) && op.componentIds.length > 0, '请选择要移动到图层的对象');
      const ids = new Set(op.componentIds);
      const members = surface.components.filter(object => ids.has(object.id));
      requireThat(members.length === ids.size && members.every(object => object.parentId == null),
        '请选择画板上的顶层对象，容器内的对象随容器移动');
      assign(surface, layer.id, ids);
    }
  };
}

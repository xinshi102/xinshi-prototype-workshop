import { childrenOf } from './design.js';

export const BASE_PLANE = 'base';

export function planeOf(surface, object) {
  let root = object;
  while (root?.parentId != null) root = surface.components.find(item => item.id === root.parentId);
  return root?.layerId ?? BASE_PLANE;
}

export function objectsIn(surface, parentId = null, layerId = BASE_PLANE) {
  const children = childrenOf(surface, parentId);
  return parentId == null ? children.filter(item => (item.layerId ?? BASE_PLANE) === layerId) : children;
}

export function objectSiblings(surface, object) {
  return objectsIn(surface, object.parentId ?? null, planeOf(surface, object));
}

export function surfacePlane(surface, id) {
  return surface?.layers?.find(layer => layer.id === id);
}

export function orderedRoots(surface) {
  return surface.layers.flatMap(layer => objectsIn(surface, null, layer.id));
}

export function planePaint(surface, object) {
  if (object.parentId != null) return {};
  const index = surface.layers.findIndex(layer => layer.id === (object.layerId ?? BASE_PLANE));
  const plane = surface.layers[index];
  return {
    ...(surface.layout === 'free' ? { 'z-index': String(index) } : {}),
    ...(plane?.hidden ? { display: 'none' } : {})
  };
}

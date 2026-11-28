import { childrenOf, layerBounds } from './design.js';
import { effectiveSurface } from './responsive.js';
import { orderedRoots } from './stacking.js';

export function copyFragment(surface, componentIds, flowFrames = {}) {
  const selected = new Set(componentIds);
  const phone = surface.layout === 'free' && surface.phone ? effectiveSurface(surface, 'phone') : null;
  const frames = new Map(surface.components.map((object, index) => [object.id,
    flowFrames[object.id] ?? object.frame ?? layerBounds(object.kind === 'instance' ? 'group' : object.kind, surface.canvas, index)]));
  const phoneFrames = new Map(phone?.components.map(object => [object.id, object.frame]));
  const byId = new Map(surface.components.map(object => [object.id, object]));
  const byPhoneId = new Map(phone?.components.map(object => [object.id, object]));
  const components = [];

  function boardFrame(object, geometry, objects) {
    const frame = { ...geometry.get(object.id) };
    for (let parent = objects.get(object.parentId); parent; parent = objects.get(parent.parentId)) {
      const border = parent.style?.['border-style'] && parent.style['border-style'] !== 'none'
        ? Number.parseFloat(parent.style['border-width']) || 0 : 0;
      const parentFrame = geometry.get(parent.id);
      frame.x += parentFrame.x + border;
      frame.y += parentFrame.y + border;
    }
    return frame;
  }

  function visit(object, included) {
    const picked = selected.has(object.id);
    if (included || picked) {
      const next = structuredClone(object);
      next.frame = { ...frames.get(object.id) };
      if (!included) {
        delete next.parentId;
        delete next.layerId;
        next.frame = boardFrame(object, frames, byId);
        if (phone) next.phone = { ...next.phone, frame: boardFrame(object, phoneFrames, byPhoneId) };
      }
      components.push(next);
    }
    for (const child of childrenOf(surface, object.id)) visit(child, included || picked);
  }
  for (const root of orderedRoots(surface)) visit(root, false);
  return { version: 1, components };
}

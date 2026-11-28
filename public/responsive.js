import { FRAME_LIMITS } from './design.js';

export const DEFAULT_PHONE_BREAKPOINT = 600;
export const HORIZONTAL_CONSTRAINTS = Object.freeze(['left', 'right', 'both', 'center', 'scale']);
export const VERTICAL_CONSTRAINTS = Object.freeze(['top', 'bottom', 'both', 'center', 'scale']);
export const CONSTRAINTS = Object.freeze({ horizontal: HORIZONTAL_CONSTRAINTS, vertical: VERTICAL_CONSTRAINTS });
export const DEFAULT_CONSTRAINTS = Object.freeze({ horizontal: 'scale', vertical: 'top' });

export function defaultPhoneCanvas(surface) {
  const [width, height] = surface.kind === 'overlay' ? [360, 360] : [390, 844];
  return { width, height, background: surface.canvas.background };
}

export function hasPhoneOverrides(component) {
  const phone = component?.phone;
  return Boolean(phone && (Object.keys(phone.frame ?? {}).length ||
    Object.keys(phone.style ?? {}).length || typeof phone.hidden === 'boolean' || phone.autoLayout !== undefined));
}

function resolveAxis(offset, size, before, after, behavior) {
  const delta = after - before;
  switch (behavior) {
    case 'right':
    case 'bottom':
      return [offset + delta, size];
    case 'both':
      return [offset, size + delta];
    case 'center':
      return [offset + delta / 2, size];
    case 'scale': {
      const scale = after / before;
      return [offset * scale, size * scale];
    }
    default:
      return [offset, size];
  }
}

function fitFrame(frame) {
  const rounded = {};
  for (const [key, [min, max]] of Object.entries(FRAME_LIMITS)) {
    rounded[key] = Math.max(min, Math.min(max, Math.round(frame[key] * 100) / 100)) || 0;
  }
  return rounded;
}

function projectFrame(component, parent, phoneParent) {
  const { horizontal, vertical } = { ...DEFAULT_CONSTRAINTS, ...component.constraints };
  const { x, y, width, height } = component.frame;
  const [left, w] = resolveAxis(x, width, parent.width, phoneParent.width, horizontal);
  const [top, h] = resolveAxis(y, height, parent.height, phoneParent.height, vertical);
  return { ...fitFrame({ x: left, y: top, width: w, height: h }), ...component.phone?.frame };
}

function projectLayer(component, frame) {
  const phone = component.phone;
  const projected = { ...component, frame };
  if (phone?.style) {
    const style = { ...component.style };
    for (const [key, value] of Object.entries(phone.style)) {
      if (value === null) delete style[key];
      else style[key] = value;
    }
    projected.style = style;
  }
  if (phone?.hidden !== undefined) projected.hidden = phone.hidden;
  if (phone?.autoLayout !== undefined) {
    if (phone.autoLayout === null) delete projected.autoLayout;
    else projected.autoLayout = { ...component.autoLayout, ...phone.autoLayout };
  }
  return projected;
}

export function effectiveSurface(surface, device) {
  if (device !== 'phone' || surface.layout !== 'free' || !surface.phone) return surface;
  const canvas = { ...surface.phone.canvas };
  const components = new Map(surface.components.map(component => [component.id, component]));
  const frames = new Map();
  function frameFor(component) {
    if (frames.has(component.id)) return frames.get(component.id);
    const parent = components.get(component.parentId);
    const frame = projectFrame(component, parent?.frame ?? surface.canvas, parent ? frameFor(parent) : canvas);
    frames.set(component.id, frame);
    return frame;
  }
  return {
    ...surface, canvas,
    components: surface.components.map(component => projectLayer(component, frameFor(component)))
  };
}

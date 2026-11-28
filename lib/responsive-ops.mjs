import { ARTBOARD_LIMIT, COLOR, FRAME_LIMITS, MIN_ARTBOARD, STYLE_RULES } from '../public/design.js';
import { CONSTRAINTS, DEFAULT_CONSTRAINTS, DEFAULT_PHONE_BREAKPOINT, defaultPhoneCanvas } from '../public/responsive.js';
import { normalizeAutoLayout, validateAutoLayout } from '../public/auto-layout.js';

const record = value => value && typeof value === 'object' && !Array.isArray(value);
const inRange = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
const onlyKeys = (value, keys) => record(value) && Object.keys(value).every(key => keys.includes(key));
const canvasKeys = ['width', 'height', 'background'];
const axes = Object.keys(CONSTRAINTS);

function validateBreakpoint(value, requireThat) {
  requireThat(Number.isInteger(value) && inRange(value, MIN_ARTBOARD, ARTBOARD_LIMIT),
    `手机断点须为 ${MIN_ARTBOARD}–${ARTBOARD_LIMIT} px 的整数`);
}

function validatePhoneCanvas(canvas, requireThat) {
  requireThat(onlyKeys(canvas, canvasKeys) && ['width', 'height'].every(key =>
    Number.isInteger(canvas[key]) && inRange(canvas[key], MIN_ARTBOARD, ARTBOARD_LIMIT)),
  `手机画板宽高须在 ${MIN_ARTBOARD}–${ARTBOARD_LIMIT} px 内`);
  requireThat(typeof canvas.background === 'string' && canvas.background.length <= 80 && COLOR.test(canvas.background),
    '手机画板背景颜色无效');
}

function validateFrame(frame, requireThat) {
  requireThat(onlyKeys(frame, Object.keys(FRAME_LIMITS)), '手机图层的位置或尺寸需要 x、y、width 或 height');
  for (const [key, value] of Object.entries(frame)) {
    const [min, max] = FRAME_LIMITS[key];
    requireThat(inRange(value, min, max), `手机图层 frame.${key} 须在 ${min}–${max} px 内`);
  }
}

function validateStyle(style, requireThat) {
  requireThat(record(style), '手机样式须按属性记录');
  for (const [key, value] of Object.entries(style)) {
    requireThat(Object.hasOwn(STYLE_RULES, key) && (value === null ||
      (typeof value === 'string' && value.length <= 600 && STYLE_RULES[key].test(value))),
    `手机样式 ${key} 的值无效`);
  }
}

function validatePhoneLayer(phone, requireThat) {
  requireThat(onlyKeys(phone, ['frame', 'style', 'hidden', 'autoLayout']), '手机图层设置无效');
  if (phone.frame !== undefined) validateFrame(phone.frame, requireThat);
  if (phone.style !== undefined) validateStyle(phone.style, requireThat);
  if (phone.hidden !== undefined) requireThat(typeof phone.hidden === 'boolean', '手机图层可见性无效');
  if (phone.autoLayout !== undefined && phone.autoLayout !== null) validateAutoLayout(phone.autoLayout, requireThat);
}

function validateConstraints(constraints, requireThat) {
  requireThat(onlyKeys(constraints, axes) && axes.every(axis => CONSTRAINTS[axis].includes(constraints[axis])),
    '图层尺寸约束无效');
}

export function validateResponsive(project, { requireThat }) {
  validateBreakpoint(project.phoneBreakpoint === undefined ? DEFAULT_PHONE_BREAKPOINT : project.phoneBreakpoint, requireThat);
  for (const surface of project.surfaces) {
    if (surface.phone !== undefined) {
      requireThat(onlyKeys(surface.phone, ['canvas']), '手机画板记录无效');
      validatePhoneCanvas(surface.phone.canvas, requireThat);
    }
    for (const component of surface.components) {
      if (component.phone !== undefined) validatePhoneLayer(component.phone, requireThat);
      if (component.constraints !== undefined) validateConstraints(component.constraints, requireThat);
    }
  }
}

function patchCanvas(base, patch, requireThat) {
  requireThat(onlyKeys(patch, canvasKeys), '手机画板属性无效');
  const canvas = { ...base, ...patch };
  validatePhoneCanvas(canvas, requireThat);
  return canvas;
}

export function createResponsiveOperations({ requireThat, findSurface, findComponent }) {
  return {
    'project.setPhoneBreakpoint'(project, op) {
      validateBreakpoint(op.maxWidth, requireThat);
      project.phoneBreakpoint = op.maxWidth;
    },
    'surface.enablePhone'(project, op) {
      const surface = findSurface(project, op.surfaceId);
      requireThat(project.surfaces.includes(surface) && surface.layout === 'free', '请在页面或弹层的自由画板启用手机布局');
      const canvas = surface.phone?.canvas ?? defaultPhoneCanvas(surface);
      surface.phone = { canvas: patchCanvas(canvas, op.canvas === undefined ? {} : op.canvas, requireThat) };
    },
    'surface.editPhone'(project, op) {
      const surface = findSurface(project, op.surfaceId);
      requireThat(project.surfaces.includes(surface) && surface.phone, '请先启用手机布局');
      surface.phone.canvas = patchCanvas(surface.phone.canvas, op.canvas, requireThat);
    },
    'component.editPhone'(project, op) {
      const { surface, component } = findComponent(project, op.componentId);
      requireThat(surface.phone, '请先为所属画板启用手机布局');
      const phone = { ...component.phone };
      const { frame, style, hidden, autoLayout } = op;
      requireThat(frame !== undefined || style !== undefined || hidden !== undefined || autoLayout !== undefined, '请至少提供一项手机属性');
      if (frame !== undefined) {
        validateFrame(frame, requireThat);
        phone.frame = { ...phone.frame, ...frame };
      }
      if (style !== undefined) {
        validateStyle(style, requireThat);
        phone.style = { ...phone.style, ...style };
      }
      if (hidden !== undefined) phone.hidden = hidden;
      if (autoLayout === null) {
        phone.autoLayout = null;
      } else if (autoLayout !== undefined) {
        requireThat(component.kind === 'group', '只有容器可以设置自动布局');
        const next = normalizeAutoLayout({ ...component.autoLayout, ...phone.autoLayout, ...autoLayout });
        validateAutoLayout(next, requireThat);
        phone.autoLayout = next;
      }
      validatePhoneLayer(phone, requireThat);
      component.phone = phone;
    },
    'component.resetPhone'(project, op) {
      const { component } = findComponent(project, op.componentId);
      delete component.phone;
    },
    'component.setConstraints'(project, op) {
      const { component } = findComponent(project, op.componentId);
      if (op.constraints === null) {
        delete component.constraints;
        return;
      }
      requireThat(onlyKeys(op.constraints, axes) && Object.keys(op.constraints).length > 0, '图层尺寸约束无效');
      const constraints = { ...DEFAULT_CONSTRAINTS, ...component.constraints, ...op.constraints };
      validateConstraints(constraints, requireThat);
      component.constraints = constraints;
    }
  };
}

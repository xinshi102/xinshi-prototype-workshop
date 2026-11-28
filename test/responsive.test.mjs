import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_PHONE_BREAKPOINT, DEFAULT_CONSTRAINTS, effectiveSurface, hasPhoneOverrides
} from '../public/responsive.js';
import { createResponsiveOperations, validateResponsive } from '../lib/responsive-ops.mjs';

const board = (width, height, background = '#fafafa') => ({ width, height, background });
const frame = (x, y, width, height) => ({ x, y, width, height });
const layer = (id, geometry, fields = {}) => ({ id, kind: 'button', text: '继续', frame: geometry, ...fields });
const page = (components = []) => ({
  id: 'home', kind: 'page', name: '首页', layout: 'free',
  canvas: board(1000, 600), components
});
const phone = (surface, geometry = board(400, 800)) => ({ ...surface, phone: { canvas: geometry } });
const requireThat = (condition, message) => { if (!condition) throw new Error(message); };
const findSurface = (project, id) => project.surfaces.find(surface => surface.id === id);
const findComponent = (project, id) => {
  const surface = project.surfaces.find(item => item.components.some(component => component.id === id));
  return { surface, component: surface.components.find(component => component.id === id) };
};
const ops = createResponsiveOperations({ requireThat, findSurface, findComponent });
const validate = project => validateResponsive(project, { requireThat });

test('默认只按父宽缩放横向位置与宽度', () => {
  const surface = phone(page([layer('a', frame(100, 30, 180, 50))]));
  assert.deepEqual(DEFAULT_CONSTRAINTS, { horizontal: 'scale', vertical: 'top' });
  assert.strictEqual(effectiveSurface(surface, 'desktop'), surface);
  assert.strictEqual(effectiveSurface(surface), surface);
  assert.deepEqual(effectiveSurface(surface, 'phone').components[0].frame, frame(40, 30, 72, 50));
  assert.deepEqual(surface.components[0].frame, frame(100, 30, 180, 50));
  const missingPhone = page();
  assert.strictEqual(effectiveSurface(missingPhone, 'phone'), missingPhone);
  const flow = { ...surface, layout: 'flow' };
  assert.strictEqual(effectiveSurface(flow, 'phone'), flow);
});

test('每条约束按对应父级轴计算边距、尺寸及中心', () => {
  const cases = [
    ['left', 'top', frame(100, 30, 300, 50)],
    ['right', 'bottom', frame(-100, 230, 300, 50)],
    ['both', 'both', frame(100, 30, 100, 250)],
    ['center', 'center', frame(0, 130, 300, 50)],
    ['scale', 'scale', frame(80, 40, 240, 66.67)]
  ];
  for (const [horizontal, vertical, expected] of cases) {
    const component = layer('a', frame(100, 30, 300, 50), { constraints: { horizontal, vertical } });
    const result = effectiveSurface(phone(page([component]), board(800, 800)), 'phone');
    assert.deepEqual(result.components[0].frame, expected, horizontal + ' × ' + vertical);
  }
});

test('嵌套图层以父级投影后的真实宽高派生，显式手机属性优先', () => {
  const group = layer('group', frame(100, 40, 480, 220), {
    kind: 'group', phone: { frame: { width: 160, height: 280 } }
  });
  const child = layer('child', frame(60, 20, 200, 50), {
    parentId: group.id, hidden: true, constraints: { horizontal: 'scale', vertical: 'bottom' },
    action: { id: 'go', kind: 'navigate', targetId: 'more' },
    definitionId: 'definition', variantId: 'quiet',
    style: { color: '#111111', 'background-color': '#dddddd' },
    phone: { frame: { x: 17.125 }, style: { color: '#ff8833', 'background-color': null }, hidden: false }
  });
  // 存储数组的顺序不要求父级在前。
  const surface = phone(page([child, group]));
  const saved = structuredClone(surface);
  const [projected, container] = effectiveSurface(surface, 'phone').components;
  assert.deepEqual(projected.frame, frame(17.125, 80, 66.67, 50));
  assert.deepEqual(container.frame, frame(40, 40, 160, 280));
  assert.deepEqual(projected.style, { color: '#ff8833' });
  assert.equal(projected.hidden, false);
  for (const key of ['id', 'parentId', 'action', 'text', 'definitionId', 'variantId']) {
    assert.equal(projected[key], child[key]);
  }
  assert.ok(hasPhoneOverrides(child));
  assert.equal(hasPhoneOverrides({ constraints: DEFAULT_CONSTRAINTS, phone: { style: {} } }), false);
  assert.ok(hasPhoneOverrides({ phone: { hidden: false } }));
  assert.deepEqual(surface, saved);
});

test('手机操作保留桌面版本并以补丁维护手机属性', () => {
  const component = layer('a', frame(20, 30, 100, 50), {
    style: { color: '#000', 'background-color': '#ddd' }
  });
  const surface = page([component]);
  const project = { phoneBreakpoint: DEFAULT_PHONE_BREAKPOINT, surfaces: [surface] };
  ops['surface.enablePhone'](project, { surfaceId: 'home' });
  assert.deepEqual(surface.phone.canvas, board(390, 844));
  ops['surface.editPhone'](project, { surfaceId: 'home', canvas: { width: 360, background: '#add8e6' } });
  ops['surface.enablePhone'](project, { surfaceId: 'home' });
  assert.deepEqual(surface.phone.canvas, board(360, 844, '#add8e6'));
  ops['project.setPhoneBreakpoint'](project, { maxWidth: 640 });
  assert.equal(project.phoneBreakpoint, 640);
  ops['component.editPhone'](project, { componentId: 'a', frame: { y: 100 }, style: { color: '#333' } });
  ops['component.editPhone'](project, { componentId: 'a', frame: { width: 55 }, style: { 'background-color': null }, hidden: true });
  ops['component.setConstraints'](project, { componentId: 'a', constraints: { vertical: 'center' } });
  assert.deepEqual(component.frame, frame(20, 30, 100, 50));
  assert.deepEqual(component.style, { color: '#000', 'background-color': '#ddd' });
  assert.deepEqual(component.phone, { frame: { y: 100, width: 55 }, style: { color: '#333', 'background-color': null }, hidden: true });
  assert.deepEqual(component.constraints, { horizontal: 'scale', vertical: 'center' });
  const responsive = effectiveSurface(surface, 'phone').components[0];
  assert.deepEqual(responsive.frame, frame(7.2, 100, 55, 50));
  assert.deepEqual(responsive.style, { color: '#333' });
  assert.ok(responsive.hidden);
  validate(project);
  surface.layout = 'flow';
  validate(project);
  surface.layout = 'free';
  assert.deepEqual(effectiveSurface(surface, 'phone').components[0], responsive);
  ops['component.resetPhone'](project, { componentId: 'a' });
  ops['component.setConstraints'](project, { componentId: 'a', constraints: null });
  assert.equal(hasPhoneOverrides(component), false);
  assert.equal(component.constraints, undefined);
  validate(project);
});

test('为自由弹层启用手机画板并拒绝不合法的断点和属性', () => {
  const surface = page([layer('a', frame(8, 8, 60, 30))]);
  surface.kind = 'overlay';
  surface.layout = 'flow';
  const project = { surfaces: [surface] };
  assert.throws(() => ops['surface.enablePhone'](project, { surfaceId: 'home' }), /自由画板/);
  assert.throws(() => ops['component.editPhone'](project, { componentId: 'a', hidden: true }), /启用手机布局/);
  surface.layout = 'free';
  ops['surface.enablePhone'](project, { surfaceId: 'home', canvas: { background: '#eee' } });
  assert.deepEqual(surface.phone.canvas, board(360, 360, '#eee'));
  for (const maxWidth of [null, 80, 640.5, '600']) {
    assert.throws(() => ops['project.setPhoneBreakpoint'](project, { maxWidth }), /断点/);
  }
  for (const bad of [
    { frame: { width: -3 } }, { frame: { left: 8 } }, { style: { display: 'block' } },
    { style: { color: 'url(https://example.com/style)' } }, { hidden: 'yes' }
  ]) {
    assert.throws(() => ops['component.editPhone'](project, { componentId: 'a', ...bad }));
  }
  assert.throws(() => ops['surface.editPhone'](project, { surfaceId: 'home', canvas: { width: 5000 } }), /宽高/);
  assert.throws(() => ops['component.setConstraints'](project, { componentId: 'a', constraints: { horizontal: 'top' } }), /约束/);
  assert.equal(surface.components[0].phone, undefined);
  assert.deepEqual(surface.phone.canvas, board(360, 360, '#eee'));
  validate(project);
  assert.throws(() => validate({ ...project, phoneBreakpoint: null }), /断点/);
});

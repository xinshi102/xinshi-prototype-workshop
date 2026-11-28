import assert from 'node:assert/strict';
import test from 'node:test';
import { auditProject, inspectProject } from '../lib/agent-inspect.mjs';
import { applyOperations, blankProject } from '../lib/project.mjs';

const frame = (x, y, width, height) => ({ x, y, width, height });
const object = (id, kind, geometry, other = {}) => ({
  op: 'component.add', surfaceId: 'home', id, kind, frame: geometry, ...other
});

test('agent inspection reports stable IDs, specific phone geometry, and the resolved linked variant', () => {
  let project = applyOperations(blankProject('采集实验'), [
    { op: 'surface.add', id: 'detail', kind: 'page', name: '详情' },
    { op: 'layer.add', surfaceId: 'home', id: 'foreground', name: '前景' },
    object('header', 'group', frame(40, 20, 200, 120), { layerId: 'foreground' }),
    object('label', 'text', frame(10, 14, 90, 30), { text: '收藏标题', parentId: 'header' }),
    object('open', 'button', frame(10, 65, 90, 36), { text: '查看详情', parentId: 'header' }),
    { op: 'action.set', componentId: 'open', kind: 'navigate', targetId: 'detail' },
    { op: 'definition.capture', componentId: 'header', id: 'entry-card', name: '入口卡片' },
    { op: 'definition.addVariant', definitionId: 'entry-card', id: 'accent', name: '强调' }
  ]);
  const definition = project.definitions[0];
  const button = definition.master.components.find(item => item.kind === 'button');
  project = applyOperations(project, [
    { op: 'definition.editVariant', definitionId: 'entry-card', variantId: 'accent',
      componentId: button.id, text: '打开采集详情', style: { color: '#a11d37' } },
    { op: 'instance.chooseVariant', componentId: 'header', variantId: 'accent' },
    { op: 'surface.enablePhone', surfaceId: 'home', canvas: { width: 390, height: 600 } },
    { op: 'component.editPhone', componentId: 'header', frame: frame(18, 25, 240, 110) }
  ]);

  const summary = inspectProject(project);
  assert.equal(summary.project.title, '采集实验');
  assert.equal(summary.project.revision, project.revision);
  assert.equal(summary.surfaces[0].objectCount, 1);
  assert.equal(summary.surfaces[0].objects, undefined);
  assert.deepEqual(summary.surfaces[0].navigation.navigateTo, ['detail']);
  assert.deepEqual(summary.surfaces[0].layers.map(item => item.id), ['base', 'foreground']);
  assert.equal(summary.definitions[0].instanceCount, 1);
  assert(summary.definitions[0].variants[1].overriddenParts[0].fields.includes('text'));

  const phone = inspectProject(project, { surfaceId: 'home', device: 'phone' });
  const [theObject] = phone.surfaces[0].objects;
  assert.equal(phone.surfaces[0].canvas.width, 390);
  assert.equal(theObject.id, 'header');
  assert.equal(theObject.layerId, 'foreground');
  assert.equal(theObject.kind, 'instance');
  assert.deepEqual(theObject.frame, frame(18, 25, 240, 110));
  assert.equal(theObject.geometryScope, 'phone');
  assert.equal(theObject.instance.variantId, 'accent');
  assert.deepEqual(theObject.instance.visibleText.map(item => item.text), ['收藏标题', '打开采集详情']);
  assert.equal(phone.links[0].componentId, 'header');
  assert.equal(phone.links[0].partId, button.id);
  assert.equal(phone.links[0].targetId, 'detail');
  assert.equal(inspectProject(project, { surfaceId: 'entry-card' }).surfaces[0].objects[0].kind, 'group');
});

test('geometry audit distinguishes nested clipping from canvas overflow and skips hidden or rotated geometry', () => {
  const project = applyOperations(blankProject(), [
    { op: 'surface.edit', surfaceId: 'home', canvas: { width: 520, height: 400 } },
    object('clipping-parent', 'group', frame(21, 25, 100, 100), {
      style: { overflow: 'hidden', 'border-style': 'solid', 'border-width': '2px' }
    }),
    object('clipped', 'shape', frame(87, 15, 32, 18), { parentId: 'clipping-parent' }),
    object('floating-parent', 'group', frame(410, 200, 110, 110)),
    object('offboard-child', 'shape', frame(90, 16, 38, 22), { parentId: 'floating-parent' }),
    object('invisible-overflow', 'shape', frame(500, 6, 40, 30), { hidden: true }),
    object('rotated-overflow', 'shape', frame(500, 5, 40, 30), { style: { rotate: '15deg' } }),
    { op: 'surface.enablePhone', surfaceId: 'home', canvas: { width: 390, height: 540 } },
    { op: 'component.editPhone', componentId: 'clipping-parent', frame: frame(15, 25, 135, 105) },
    { op: 'component.editPhone', componentId: 'clipped', frame: frame(15, 18, 37, 26) },
    { op: 'component.editPhone', componentId: 'floating-parent', frame: frame(15, 165, 120, 95) },
    { op: 'component.editPhone', componentId: 'offboard-child', frame: frame(7, 15, 35, 20) }
  ]);
  const audit = auditProject(project);
  const desktop = audit.findings.filter(issue => issue.device === 'desktop');
  assert.deepEqual(desktop.map(issue => [issue.code, issue.componentId]), [
    ['CLIPPED_BY_CONTAINER', 'clipped'], ['OFF_CANVAS', 'offboard-child']
  ]);
  assert.deepEqual(desktop[0].expected, frame(23, 27, 96, 96));
  assert.deepEqual(desktop[0].actual, frame(110, 42, 32, 18));
  assert.equal(desktop[0].overflow.right, 23);
  assert.deepEqual(desktop[1].expected, frame(0, 0, 520, 400));
  assert.equal(audit.findings.some(issue => issue.device === 'phone'), false);
});

test('reachability follows nested linked buttons and only flags visible missing navigation and close actions', () => {
  const project = applyOperations(blankProject(), [
    { op: 'surface.add', id: 'detail', kind: 'page', name: '现有详情' },
    { op: 'surface.add', id: 'orphan', kind: 'page', name: '孤立画板' },
    { op: 'surface.add', id: 'dialog', kind: 'overlay', name: '采集弹层' },
    object('routes', 'group', frame(20, 20, 220, 200)),
    object('open-details', 'button', frame(10, 15, 125, 45), { parentId: 'routes' }),
    object('open-overlay', 'button', frame(10, 85, 125, 45), { parentId: 'routes' }),
    { op: 'action.set', componentId: 'open-details', kind: 'navigate', targetId: 'detail' },
    { op: 'action.set', componentId: 'open-overlay', kind: 'openOverlay', targetId: 'dialog' },
    { op: 'definition.capture', componentId: 'routes', id: 'nav-buttons', name: '导航按钮' },
    object('hidden-link', 'button', frame(25, 250, 140, 40), { hidden: true }),
    { op: 'action.set', componentId: 'hidden-link', kind: 'navigate', targetId: 'orphan' }
  ]);
  const desktop = auditProject(project, { device: 'desktop' });
  assert.equal(desktop.findings.some(issue => issue.code === 'UNREACHABLE_PAGE' && issue.surfaceId === 'detail'), false);
  assert(desktop.findings.some(issue => issue.code === 'UNREACHABLE_PAGE' && issue.surfaceId === 'orphan'));
  assert(desktop.findings.some(issue => issue.code === 'OVERLAY_NO_CLOSE_ACTION' && issue.surfaceId === 'dialog'));

  const phone = auditProject(project, { surfaceId: 'dialog', device: 'phone' });
  assert.equal(phone.findings.length, 2);
  assert(phone.findings.every(issue => issue.surfaceId === 'dialog'));
  assert(phone.findings.some(issue => issue.code === 'PHONE_USES_SCALED_DESKTOP'));
  assert(phone.findings.some(issue => issue.code === 'OVERLAY_NO_CLOSE_ACTION'));
});

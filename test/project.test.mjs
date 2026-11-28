import assert from 'node:assert/strict';
import test from 'node:test';
import { applyOperations, assertProject, blankProject, upgradeProject } from '../lib/project.mjs';
import { copyFragment } from '../public/clipboard.js';
import { effectiveSurface } from '../public/responsive.js';

const find = (project, id) => project.surfaces.flatMap(surface => surface.components).find(layer => layer.id === id);
const add = (id, kind, x, y, extra = {}) => ({
  op: 'component.add', surfaceId: 'home', id, kind, frame: { x, y, width: 100, height: 50 }, ...extra
});

test('v1 projects keep their IDs, actions and flow layout on read', () => {
  const old = { ...blankProject(), schemaVersion: 1, surfaces: [{ id: 'home', kind: 'page', name: '首页',
    components: [{ id: 'button', kind: 'button', text: '收藏', action: { id: 'back', kind: 'back', targetId: null } }]
  }] };
  const next = upgradeProject(old);
  assert.equal(next.schemaVersion, 3);
  assert.equal(next.surfaces[0].layout, 'flow');
  assert.deepEqual(next.surfaces[0].components, old.surfaces[0].components);
  assert.equal(next.revision, old.revision);
  assert.equal(old.surfaces[0].canvas, undefined);
  assert.equal(assertProject(next), next);
});

test('grouping/ungrouping and cross-container moves preserve absolute positions', () => {
  let project = applyOperations(blankProject(), [add('a', 'text', 55, 70), add('b', 'shape', 270, 99)]);
  const original = project.surfaces[0].components.map(layer => layer.frame);
  project = applyOperations(project, [{ op: 'component.group', surfaceId: 'home', id: 'group', componentIds: ['a', 'b'] }]);
  assert.deepEqual(find(project, 'group').frame, { x: 55, y: 70, width: 315, height: 79 });
  assert.deepEqual(find(project, 'b').frame, { x: 215, y: 29, width: 100, height: 50 });
  project = applyOperations(project, [{ op: 'component.ungroup', componentId: 'group' }]);
  assert.deepEqual(project.surfaces[0].components.map(layer => layer.frame), original);
  project = applyOperations(project, [
    add('outer', 'group', 32, 40),
    { op: 'component.move', surfaceId: 'home', componentId: 'a', parentId: 'outer', index: 0 }
  ]);
  assert.deepEqual(find(project, 'a').frame, { x: 23, y: 30, width: 100, height: 50 });
});

test('duplicated containers mint new component and action identities', () => {
  let project = applyOperations(blankProject(), [
    add('outer', 'group', 20, 30), add('button', 'button', 7, 9, { parentId: 'outer' }),
    { op: 'action.set', componentId: 'button', kind: 'back', targetId: null }
  ]);
  project = applyOperations(project, [{ op: 'component.duplicate', componentId: 'outer', id: 'copy' }]);
  const copy = find(project, 'copy');
  const original = find(project, 'button');
  const child = project.surfaces[0].components.find(layer => layer.parentId === copy.id);
  assert.equal(copy.frame.x, 36);
  assert.notEqual(child.id, original.id);
  assert.notEqual(child.action.id, original.action.id);
  assert.equal(child.action.targetId, original.action.targetId);
  assert.deepEqual(child.frame, original.frame);
});

test('cyclic/malformed operations cannot leak a partial edit into the original project', () => {
  const project = applyOperations(blankProject(), [add('outer', 'group', 20, 30), add('inner', 'group', 9, 11, { parentId: 'outer' })]);
  assert.throws(() => applyOperations(project, [
    { op: 'project.rename', name: '只应批量提交' },
    { op: 'component.move', surfaceId: 'home', componentId: 'outer', parentId: 'inner' }
  ]), /子层/);
  assert.throws(() => applyOperations(project, [
    { op: 'component.edit', componentId: 'inner', style: { 'background-color': 'url(https://example.invalid/)' } }
  ]), /样式/);
  assert.equal(project.name, '未命名原型');
  assert.equal(find(project, 'outer').parentId, undefined);
  assert.equal(find(project, 'inner').style, undefined);
});

test('cross-page paste keeps group geometry, action targets and asset references and mints fresh copy IDs', () => {
  const base = blankProject();
  base.assets.push({ id: 'local-img', name: '图.png', mime: 'image/png', bytes: 42, sha256: 'ab'.repeat(32) });
  const project = applyOperations(base, [
    { op: 'surface.add', id: 'route', kind: 'page', name: '路线' },
    { op: 'surface.add', id: 'sheet', kind: 'overlay', name: '弹层' },
    { op: 'surface.enablePhone', surfaceId: 'home' },
    { op: 'surface.enablePhone', surfaceId: 'route' },
    add('group', 'group', 150, 110, { phone: { frame: { x: 20, y: 100, width: 90, height: 90 } } }),
    add('button', 'button', 7, 9, { parentId: 'group', phone: { style: { color: '#334455' } } }),
    add('picture', 'image', 35, 40, { parentId: 'group', assetId: 'local-img' }),
    add('master-source', 'text', 50, 300),
    { op: 'definition.capture', componentId: 'master-source', id: 'shared', name: '可复用文字' },
    { op: 'definition.addVariant', definitionId: 'shared', id: 'alternate', name: '强调' },
    { op: 'instance.insert', id: 'nested-instance', surfaceId: 'home', parentId: 'group', definitionId: 'shared',
      variantId: 'alternate', frame: { x: 2, y: 5, width: 36, height: 28 } },
    { op: 'action.set', componentId: 'button', actionId: 'original-action', kind: 'openOverlay', targetId: 'sheet' }
  ]);
  const copied = applyOperations(project, [{ op: 'component.paste', sourceSurfaceId: 'home', componentIds: ['group'],
    surfaceId: 'route', device: 'phone', point: { x: 48, y: 210 }, rootIds: ['replica'] }]);
  const route = copied.surfaces.find(surface => surface.id === 'route');
  const copy = route.components.find(object => object.id === 'replica');
  assert.deepEqual(copy.phone.frame, { x: 48, y: 210, width: 90, height: 90 });
  const phone = effectiveSurface(route, 'phone');
  assert.equal(phone.components.find(object => object.kind === 'button').style.color, '#334455');
  const button = route.components.find(object => object.kind === 'button');
  assert.equal(button.parentId, copy.id);
  assert.deepEqual(button.frame, find(project, 'button').frame);
  assert.equal(button.action.targetId, 'sheet');
  assert.notEqual(button.action.id, 'original-action');
  assert.equal(route.components.find(object => object.kind === 'image').assetId, 'local-img');
  const instance = route.components.find(object => object.kind === 'instance');
  assert.equal(instance.definitionId, 'shared');
  assert.equal(instance.variantId, 'alternate');
  assert.equal(instance.parentId, copy.id);
  assert.equal(find(copied, 'group').frame.x, 150);
});

test('a cut fragment can keep identities after removing the source, and invalid paste is atomic', () => {
  const project = applyOperations(blankProject(), [
    { op: 'surface.add', id: 'route', kind: 'page', name: '路线' },
    add('button', 'button', 21, 26),
    { op: 'action.set', componentId: 'button', actionId: 'back-action', kind: 'back' }
  ]);
  const fragment = copyFragment(project.surfaces[0], ['button']);
  const op = { op: 'component.paste', fragment, surfaceId: 'route', point: { x: 85, y: 120 }, keepIds: true };
  assert.throws(() => applyOperations(project, [op]), /已存在/);
  assert.equal(project.surfaces[1].components.length, 0);
  const moved = applyOperations(project, [{ op: 'component.remove', componentId: 'button' }, op]);
  assert.equal(moved.surfaces[0].components.length, 0);
  assert.equal(moved.surfaces[1].components[0].id, 'button');
  assert.equal(moved.surfaces[1].components[0].action.id, 'back-action');
  assert.deepEqual(find(moved, 'button').frame, { x: 85, y: 120, width: 100, height: 50 });
});

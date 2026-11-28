import assert from 'node:assert/strict';
import test from 'node:test';
import { createLayerOperations, makeDefaultLayers, validateLayers } from '../lib/layer-ops.mjs';

const predicates = {
  requireThat(value, message) { if (!value) throw new Error(message); },
  isId(value) { return typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(value); }
};
const layerOps = createLayerOperations(predicates);
const makeSurface = components => ({ id: 'home', layers: makeDefaultLayers(), components });
function edit(surface, operation, args) {
  return layerOps[operation]({ surfaces: [surface] }, { surfaceId: surface.id, ...args });
}

test('stacking changes the layer order independently from object order', () => {
  const objects = [{ id: 'title' }, { id: 'art' }];
  const surface = makeSurface(objects);
  edit(surface, 'layer.add', { id: 'overlay', name: '覆盖' });
  edit(surface, 'layer.assign', { layerId: 'overlay', componentIds: ['art'] });
  edit(surface, 'layer.move', { layerId: 'overlay', index: 0 });
  edit(surface, 'layer.edit', { layerId: 'overlay', hidden: true, locked: true });
  validateLayers(surface, predicates);
  assert.deepEqual(surface.layers.map(layer => layer.id), ['overlay', 'base']);
  assert.deepEqual(surface.components.map(object => object.id), ['title', 'art']);
  assert.equal(surface.components[1].layerId, 'overlay');
  assert.equal(surface.layers[0].hidden, true);
  assert.equal(surface.layers[0].locked, true);
  assert.throws(() => edit(surface, 'layer.remove', { layerId: 'base' }), /默认图层/);
});

test('removing a layer returns the root group to base and preserves children and object state', () => {
  const frame = { x: 8, y: 14, width: 100, height: 32 };
  const surface = makeSurface([
    { id: 'comp', kind: 'group', frame },
    { id: 'child', parentId: 'comp', action: { id: 'link', kind: 'back', targetId: null } }
  ]);
  edit(surface, 'layer.add', { id: 'header', name: '页边' });
  edit(surface, 'layer.assign', { layerId: 'header', componentIds: ['comp'] });
  assert.throws(() => edit(surface, 'layer.assign', { layerId: 'header', componentIds: ['child'] }), /容器内/);
  edit(surface, 'layer.remove', { layerId: 'header' });
  validateLayers(surface, predicates);
  assert.deepEqual(surface.layers, makeDefaultLayers());
  assert.deepEqual(surface.components.find(object => object.id === 'comp'), { id: 'comp', kind: 'group', frame });
  assert.deepEqual(surface.components.find(object => object.id === 'child').action, { id: 'link', kind: 'back', targetId: null });
});

test('moving visible objects from several layers preserves their existing stack order', () => {
  const surface = makeSurface([{ id: 'existing' }, { id: 'upper' }, { id: 'lower' }]);
  edit(surface, 'layer.add', { id: 'a', name: '下层' });
  edit(surface, 'layer.add', { id: 'b', name: '上层' });
  edit(surface, 'layer.assign', { layerId: 'a', componentIds: ['lower'] });
  edit(surface, 'layer.assign', { layerId: 'b', componentIds: ['upper'] });
  edit(surface, 'layer.assign', { layerId: 'base', componentIds: ['upper', 'lower', 'existing'] });
  validateLayers(surface, predicates);
  assert.deepEqual(surface.components, [{ id: 'existing' }, { id: 'lower' }, { id: 'upper' }]);
  assert.throws(() => validateLayers({ ...surface, layers: [{ id: 'a', name: '某层' }] }, predicates), /默认图层/);
  assert.throws(() => validateLayers({ ...surface, components: [{ id: 'object', layerId: 'removed' }] }, predicates), /不存在/);
});

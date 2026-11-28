import assert from 'node:assert/strict';
import test from 'node:test';
import { createLibraryOperations, pruneVariantOverrides, validateLibrary } from '../lib/component-library.mjs';
import { BASE_VARIANT, effectiveMaster, percentFrame, resolvedInstance } from '../public/component-library.js';

const requireThat = (condition, message) => assert.ok(condition, message);
const isId = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(value);
const geometry = (x, y, width, height) => ({ x, y, width, height });

function fixture() {
  let layerSerial = 0;
  let actionSerial = 0;
  const group = {
    id: 'card-root', kind: 'group', text: '', name: '联系卡片', hidden: true, layerId: 'foreground',
    frame: geometry(41, 33, 200.5, 84.25), phone: { frame: geometry(9, 20, 177, 83) },
    constraints: { horizontal: 'left', vertical: 'top' }
  };
  const button = {
    id: 'contact', kind: 'button', text: '查看', parentId: group.id, frame: geometry(11, 9, 110, 36),
    action: { id: 'action-contact', kind: 'navigate', targetId: 'detail' },
    style: { 'background-color': '#225542', color: '#ffffff' }
  };
  const text = {
    id: 'card-title', kind: 'text', text: '联系人', variant: 'heading', parentId: group.id,
    frame: geometry(0, 0, 120, 21), phone: { frame: geometry(0, 0, 79, 21) }
  };
  const image = {
    id: 'card-photo', kind: 'image', text: '头像', parentId: group.id,
    frame: geometry(120, 0, 64, 64), assetId: 'photo-1'
  };
  const surfaces = [
    {
      id: 'home', kind: 'page', layout: 'free', canvas: { width: 1024, height: 768 }, components: [
        { id: 'background', kind: 'shape', text: '', shape: 'rect', frame: geometry(0, 0, 400, 400) },
        button, group, text, image
      ]
    },
    { id: 'detail', kind: 'page', layout: 'free', canvas: { width: 390, height: 844 }, components: [] }
  ];
  const project = { definitions: [], surfaces, assets: [{ id: 'photo-1' }] };
  const deps = {
    requireThat, isId,
    findSurface(current, id) {
      return [...current.surfaces, ...current.definitions.map(item => item.master)].find(surface => surface.id === id);
    },
    findComponent(current, id) {
      for (const surface of current.surfaces) {
        const component = surface.components.find(item => item.id === id);
        if (component) return { surface, component };
      }
      throw new Error('missing test component');
    },
    insertLayer(surface, layer, index = surface.components.length) { surface.components.splice(index, 0, layer); },
    componentId: () => 'c-library-' + ++layerSerial,
    actionId: () => 'a-library-' + ++actionSerial
  };
  const operations = createLibraryOperations(deps);
  const edit = (operation, fields) => operations[operation](project, { op: operation, ...fields });
  const capture = () => {
    edit('definition.capture', { id: 'contact-card', name: '联系人卡片', componentId: group.id });
    return project.definitions[0];
  };
  const validate = () => validateLibrary(project, {
    ...deps,
    validateLayerProperties(layer, layout) {
      assert.equal(layout, 'free');
      if (layer.hidden !== undefined) assert.equal(typeof layer.hidden, 'boolean');
      if (layer.variant !== undefined) assert.equal(layer.variant, 'heading');
    }
  });
  return { project, group, button, text, image, edit, capture, validate };
}

test('capture preserves page identity and device geometry while remapping master descendants and actions', () => {
  const { group, button, text, image, project, capture, validate } = fixture();
  const definition = capture();
  assert.deepEqual(definition.master.canvas, { width: 200.5, height: 84.25, background: 'transparent' });
  const [root, cta, heading, photo] = definition.master.components;
  assert.deepEqual(root.frame, geometry(0, 0, 200.5, 84.25));
  assert(!root.hidden && !root.layerId && !root.phone && !root.constraints);
  assert(cta.parentId === root.id && heading.parentId === root.id && photo.parentId === root.id);
  assert.notEqual(cta.id, button.id);
  assert.notEqual(heading.id, text.id);
  assert.notEqual(cta.action.id, button.action.id);
  assert.equal(cta.action.targetId, button.action.targetId);
  assert.equal(photo.assetId, image.assetId);
  assert.equal(heading.phone, undefined);
  const [background, instance] = project.surfaces[0].components;
  assert.equal(background.id, 'background');
  assert.equal(instance.id, group.id);
  assert.equal(instance.kind, 'instance');
  assert.equal(instance.hidden, group.hidden);
  assert.equal(instance.layerId, group.layerId);
  assert.deepEqual(instance.frame, group.frame);
  assert.deepEqual(instance.phone, group.phone);
  assert.deepEqual(instance.constraints, group.constraints);
  validate();
});

test('named variants independently override selected fields and inherit later master changes', () => {
  const { project, edit, capture, validate } = fixture();
  const definition = capture();
  const [, baseButton, baseTitle, baseImage] = definition.master.components;
  edit('definition.rename', { definitionId: definition.id, name: '联系人' });
  assert.equal(definition.master.name, '联系人');
  edit('definition.addVariant', { definitionId: definition.id, id: 'emphasis', name: '强调' });
  edit('definition.renameVariant', { definitionId: definition.id, variantId: 'emphasis', name: '醒目' });
  const variant = { definitionId: definition.id, variantId: 'emphasis' };
  const target = { ...variant, componentId: baseButton.id };
  edit('definition.editVariant', { ...target, text: '打开详情', frame: { x: 22 }, style: { color: null } });
  edit('definition.editVariant', { ...target, frame: { width: 124 }, style: { opacity: '0.7' } });
  edit('definition.editVariant', { ...variant, componentId: baseTitle.id, variant: null });
  edit('definition.editVariant', { ...variant, componentId: baseImage.id, assetId: null });
  edit('instance.insert', { ...variant, surfaceId: 'detail', id: 'second-instance', frame: { x: 12 } });
  baseButton.style['background-color'] = '#123456';
  baseButton.frame.height = 48;

  const base = resolvedInstance(project, project.surfaces[0].components[1]);
  const linked = resolvedInstance(project, project.surfaces[1].components[0]);
  assert.equal(base.variant.id, BASE_VARIANT);
  assert.equal(linked.variant.name, '醒目');
  const [, linkButton, linkTitle, linkImage] = linked.surface.components;
  assert.equal(base.surface.components[1].text, '查看');
  assert.equal(linkButton.text, '打开详情');
  assert.deepEqual(linkButton.frame, geometry(22, 9, 124, 48));
  assert.deepEqual(linkButton.style, { 'background-color': '#123456', opacity: '0.7' });
  assert.equal(linkTitle.variant, undefined);
  assert.equal(linkImage.assetId, null);
  linkButton.frame.height = 400;
  assert.equal(baseButton.frame.height, 48);
  assert.equal(project.surfaces[1].components[0].frame.x, 12);
  validate();

  assert.throws(() => edit('definition.removeVariant', variant), /仍有实例/);
  edit('instance.chooseVariant', { componentId: 'second-instance', variantId: BASE_VARIANT });
  edit('definition.resetVariantNode', target);
  assert.equal(effectiveMaster(definition, 'emphasis').components[1].text, '查看');
  edit('definition.removeVariant', variant);
  assert.equal(definition.variants.length, 0);
  validate();
});

test('invalid or stale variant fields and nested instance capture are rejected', () => {
  const { edit, capture, validate, project } = fixture();
  const definition = capture();
  edit('definition.addVariant', { definitionId: definition.id, id: 'v', name: '强调' });
  const base = definition.master.components[1];
  const fields = { definitionId: definition.id, variantId: 'v', componentId: base.id };
  assert.throws(() => edit('definition.editVariant', { ...fields, assetId: null }), /类型不符/);
  assert.throws(() => edit('definition.editVariant', { ...fields, frame: { diagonal: 7 } }), /尺寸或位置/);
  assert.throws(() => edit('definition.editVariant', { ...fields, style: { unknown: null } }), /样式/);
  edit('definition.editVariant', { ...fields, text: '覆盖文字' });
  definition.master.components.splice(1, 1);
  assert.throws(validate, /不存在/);
  pruneVariantOverrides(definition);
  validate();

  const instance = project.surfaces[0].components.at(-1);
  const group = { id: 'outer', kind: 'group', text: '', frame: geometry(0, 0, 300, 200) };
  project.surfaces[0].components.push(group);
  instance.parentId = group.id;
  assert.throws(() => edit('definition.capture', { id: 'nested', name: '嵌套主组件', componentId: group.id }), /普通图层/);
  assert.deepEqual(percentFrame(geometry(12, 5, 20, 25), { width: 120, height: 50 }),
    { left: '10%', top: '10%', width: '16.666666666666664%', height: '50%' });
});

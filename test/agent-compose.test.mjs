import assert from 'node:assert/strict';
import test from 'node:test';
import { composePrototype } from '../lib/agent-compose.mjs';
import { applyOperations, blankProject } from '../lib/project.mjs';
import { effectiveSurface } from '../public/responsive.js';

const frame = (x, y, width, height) => ({ x, y, width, height });

test('compose creates native controls, actions, and a reflowed phone layout in one transaction', () => {
  const before = blankProject('原型试验');
  const brief = {
    theme: 'studio', accent: '#395ad4', brand: '阅览厅',
    screens: [
      {
        id: 'home', name: '首页', hero: { title: '发现附近的阅读活动', summary: '挑一次阅读活动。',
          actions: [
            { text: '阅读详情', action: { kind: 'navigate', targetId: 'detail' } },
            { text: '预约', action: { kind: 'openOverlay', targetId: 'reservation' } }
          ] },
        sections: [{ kind: 'cards', title: '活动', cards: [
          { title: '海边书会', body: '读一页当前的书。' }, { title: '与同伴交换旧书', body: '带来一本愿意送人的书。' }
        ] }]
      },
      { id: 'detail', name: '活动详情', hero: { title: '周六的书会', actions: [{ text: '返回', action: { kind: 'back' } }] } },
      { id: 'reservation', name: '预约活动', kind: 'overlay', sections: [{ kind: 'form', fields: [
        { kind: 'text', label: '你的名字', placeholder: '输入你的称呼' }, { kind: 'check', label: '希望靠窗', checked: true }
      ] }] }
    ]
  };
  const composed = composePrototype(before, brief);
  assert.deepEqual(composePrototype(before, brief), composed);
  const project = applyOperations(before, composed.operations);
  assert.equal(project.revision, before.revision + 1);
  assert.equal(project.startPageId, 'home');
  assert.equal(before.surfaces[0].components.length, 0);
  const [home, detail, overlay] = project.surfaces;
  assert.equal(home.canvas.width, 1200);
  assert.equal(home.phone.canvas.width, 390);
  const mobile = effectiveSurface(home, 'phone');
  const at = (surface, key) => surface.components.find(item => item.id === 'home-' + key);
  assert.equal(at(home, 'hero-title').text, '发现附近的阅读活动');
  assert.equal(at(home, 'hero-action-1').action.targetId, detail.id);
  assert.equal(at(home, 'hero-action-2').action.targetId, overlay.id);
  assert.equal(at(home, 'section-1-card-1').frame.y, at(home, 'section-1-card-2').frame.y);
  assert.equal(at(mobile, 'section-1-card-1').frame.x, at(mobile, 'section-1-card-2').frame.x);
  assert(at(mobile, 'section-1-card-2').frame.y > at(mobile, 'section-1-card-1').frame.y);
  assert(at(mobile, 'hero-visual').frame.y > at(home, 'hero-visual').frame.y);
  assert(mobile.components.every(layer => layer.frame.width <= 390));
  assert(overlay.components.some(item => item.kind === 'input' && item.name === '你的名字'));
  assert(overlay.components.some(item => item.kind === 'check' && item.checked));
  assert(overlay.components.some(item => item.action?.kind === 'closeOverlay'));
});

test('compose uses only registered picture assets and preserves existing content and start page', () => {
  let current = blankProject();
  current.assets.push({ id: 'local-photo', name: '本地图', mime: 'image/png', bytes: 67, sha256: '1'.repeat(64) });
  current = applyOperations(current, [
    { op: 'component.add', surfaceId: 'home', kind: 'text', id: 'existing-copy', text: '原文', frame: frame(0, 0, 50, 27) }
  ]);
  const photos = { screens: [{ id: 'work', name: '影像', hero: { title: '一个晴天', assetId: 'local-photo', imageAlt: '树下长椅' } }] };
  const variation = composePrototype(current, photos);
  const after = applyOperations(current, variation.operations);
  assert.deepEqual(after.surfaces[0], current.surfaces[0]);
  assert.equal(after.startPageId, current.startPageId);
  const image = after.surfaces[1].components.find(layer => layer.kind === 'image');
  assert.equal(image.assetId, 'local-photo');
  assert.equal(image.text, '树下长椅');
  assert.throws(() => composePrototype(current, { screens: [{ id: 'home', name: '覆盖尝试' }] }), /已有内容/);
  assert.throws(() => composePrototype(current, { screens: [{ id: 'bad-photo', name: '图片',
    hero: { title: '没有图片', assetId: 'missing' } }] }), /assetId.*找不到/);
  assert.throws(() => composePrototype(current, { screens: [{ id: 'broken', name: '无效跳转',
    hero: { title: '目标缺失', actions: [{ text: '打开', action: { kind: 'openOverlay', targetId: 'home' } }] } }] }), /targetId.*目标弹层不存在/);
});

test('long semantic IDs stay deterministic, globally unique, and valid', () => {
  const p = blankProject();
  const first = 'reference-'.repeat(7) + 'north';
  const second = 'reference-'.repeat(7) + 'south';
  const brief = { screens: [{ id: first, name: '第一张' }, { id: second, name: '第二张' }] };
  const result = composePrototype(p, brief);
  const project = applyOperations(p, result.operations);
  assert.equal(project.startPageId, first);
  const ids = project.surfaces.flatMap(surface => surface.components.map(item => item.id));
  assert(ids.every(id => id.length <= 80));
  assert.equal(new Set(ids).size, ids.length);
});

test('a locked hidden base layer is preserved while a new design remains visible', () => {
  const before = applyOperations(blankProject(), [
    { op: 'layer.edit', surfaceId: 'home', layerId: 'base', hidden: true, locked: true }
  ]);
  const result = composePrototype(before, { screens: [{ id: 'home', name: '可见的设计' }] });
  const home = applyOperations(before, result.operations).surfaces[0];
  assert.deepEqual(home.layers[0], before.surfaces[0].layers[0]);
  assert.equal(home.layers[1].id, 'composition');
  assert(home.components.filter(item => !item.parentId).every(item => item.layerId === 'composition'));
});

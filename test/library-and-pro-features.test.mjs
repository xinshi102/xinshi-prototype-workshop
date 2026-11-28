import assert from 'node:assert/strict';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { applyOperations, blankProject } from '../lib/project.mjs';
import { composePrototype } from '../lib/agent-compose.mjs';
import { renderPrototype } from '../lib/render.mjs';
import { makeStore } from '../lib/store.mjs';
import { DEFAULT_FILL } from '../public/design.js';
import { ICONS, renderIcon } from '../public/icons.js';
import { UI_PATTERNS, PATTERN_CATEGORIES, insertPattern, paletteFor, patternThumbnail } from '../public/patterns.js';
import { PROJECT_TEMPLATES, PAGE_TEMPLATES } from '../public/templates.js';

const app = fileURLToPath(new URL('../', import.meta.url));
const frame = (x, y, width, height) => ({ x, y, width, height });

test('white-paper defaults and paper compose theme produce clean monochrome geometry', () => {
  assert.equal(DEFAULT_FILL, '#ffffff');
  const p = applyOperations(blankProject('白纸检验'), [
    { op: 'component.add', surfaceId: 'home', id: 'btn1', kind: 'button', frame: frame(20, 20, 120, 40) },
    { op: 'component.add', surfaceId: 'home', id: 'crd1', kind: 'card', frame: frame(20, 80, 240, 90) }
  ]);
  const btn = p.surfaces[0].components.find(c => c.id === 'btn1');
  const crd = p.surfaces[0].components.find(c => c.id === 'crd1');
  assert.equal(btn.style['background-color'], '#18181b');
  assert.equal(crd.style['background-color'], '#fafafa');

  const compiled = composePrototype(blankProject('Paper Brief'), {
    theme: 'paper',
    brand: 'Graphite',
    screens: [{
      id: 'dash',
      name: '总览',
      hero: { title: '白纸黑字', summary: '高对比排版' },
      sections: [{ kind: 'metrics', title: '指标', items: [{ label: '完成', value: '12', delta: '+2', tone: 'up' }] }]
    }]
  });
  const next = applyOperations(blankProject('Paper Brief'), compiled.operations);
  const dash = next.surfaces.find(s => s.id === 'dash');
  assert.equal(dash.canvas.background, '#ffffff');
});

test('icons library exceeds 80 entries and preserves all 31 core keys', () => {
  const keys = Object.keys(ICONS);
  assert.ok(keys.length >= 80, `expected >= 80 icons, got ${keys.length}`);
  const required = [
    'spark', 'arrow-right', 'home', 'bookmark', 'image', 'check', 'plus', 'info', 'layers', 'close',
    'chevron-down', 'lock', 'unlock', 'undo', 'redo', 'sidebar', 'inspector', 'frame', 'copy', 'external-link',
    'palette', 'search', 'settings', 'bell', 'calendar', 'filter', 'chart', 'user', 'folder', 'sun', 'moon'
  ];
  for (const key of required) {
    assert.ok(Object.hasOwn(ICONS, key), `missing icon key ${key}`);
    assert.match(renderIcon(key), /^<svg /);
  }
});

test('patterns library has 20+ entries across categories and adapts to dark canvas backgrounds', () => {
  assert.ok(Object.keys(UI_PATTERNS).length >= 20);
  assert.ok(PATTERN_CATEGORIES.includes('全部'));
  for (const key of ['signIn', 'cards', 'confirmation', 'metricsRow', 'filterBar', 'dataRow', 'sideNav']) {
    assert.ok(Object.hasOwn(UI_PATTERNS, key), `missing pattern ${key}`);
  }
  const lightPalette = paletteFor({ canvas: { background: '#ffffff' } });
  const darkPalette = paletteFor({ canvas: { background: '#111111' } });
  assert.equal(lightPalette.surface, '#ffffff');
  assert.equal(darkPalette.surface, '#141417');

  let seq = 0;
  const makeId = () => 'pat-' + (++seq);
  const base = blankProject('区块检验');
  for (const pattern of [UI_PATTERNS.signIn, UI_PATTERNS.dataTable, UI_PATTERNS.mobileTabBar]) {
    assert.match(patternThumbnail(pattern.preview), /^<svg /);
    const { operations } = insertPattern(pattern, base.surfaces[0], makeId);
    const updated = applyOperations(base, operations);
    assert.ok(updated.surfaces[0].components.length > 0);
  }
});

test('project and page templates compile cleanly to valid operations', () => {
  assert.ok(PROJECT_TEMPLATES.length >= 4);
  for (const tpl of PROJECT_TEMPLATES) {
    if (!tpl.brief) continue;
    const base = blankProject(tpl.name);
    const compiled = composePrototype(base, tpl.brief);
    const result = applyOperations(base, compiled.operations);
    assert.ok(result.surfaces.length >= 2);
  }
  assert.ok(PAGE_TEMPLATES.length >= 5);
  let seq = 0;
  const makeId = (p = 'c') => p + '-' + (++seq);
  for (const pt of PAGE_TEMPLATES) {
    const base = blankProject('页面模板');
    const ops = pt.build(makeId('pg'), makeId);
    const result = applyOperations(base, ops);
    assert.equal(result.surfaces.length, 2);
  }
});

test('surface.duplicate, definition.import, and annotations work atomically and render cleanly', () => {
  let proj = applyOperations(blankProject('工程扩展'), [
    { op: 'component.add', surfaceId: 'home', id: 'grp1', kind: 'group', frame: frame(20, 20, 220, 120) },
    { op: 'component.add', surfaceId: 'home', id: 'btn1', parentId: 'grp1', kind: 'button', text: '点我', frame: frame(12, 12, 100, 40) },
    { op: 'definition.capture', componentId: 'grp1', id: 'def_card', name: '标准卡片' },
    { op: 'definition.addVariant', definitionId: 'def_card', id: 'v_hover', name: '高亮' },
    { op: 'annotation.add', surfaceId: 'home', id: 'note1', x: 60, y: 40, title: '主按钮说明', body: '点击弹出提示' },
    { op: 'annotation.edit', surfaceId: 'home', id: 'note1', body: '已更新批注内容' },
    { op: 'surface.duplicate', surfaceId: 'home', id: 'home_copy', name: '首页备份' }
  ]);
  assert.equal(proj.surfaces.length, 2);
  assert.equal(proj.surfaces[1].id, 'home_copy');
  assert.equal(proj.surfaces[1].annotations.length, 1);
  assert.notEqual(proj.surfaces[1].annotations[0].id, 'note1');

  const second = applyOperations(blankProject('跨项目导入'), [
    {
      op: 'definition.import',
      id: 'imported_card',
      name: '标准卡片',
      master: proj.definitions[0].master,
      variants: proj.definitions[0].variants,
      surfaceId: 'home',
      instanceId: 'inst_1'
    }
  ]);
  assert.equal(second.definitions.length, 1);
  assert.equal(second.surfaces[0].components[0].kind, 'instance');

  const html = renderPrototype(proj, new Map(), { editorHref: '/?project=' + proj.id });
  assert.match(html, /ws-preview-tools/);
  assert.match(html, /data-ws-hotspots/);
  assert.match(html, /data-ws-pins-toggle/);
  assert.match(html, /ws-pin-layer/);

  const reviewHtml = renderPrototype(proj, new Map(), { review: true });
  assert.doesNotMatch(reviewHtml, /<nav class="ws-preview-tools"/);
  assert.doesNotMatch(reviewHtml, /<div class="ws-pin-layer"/);

  proj = applyOperations(proj, [{ op: 'annotation.remove', surfaceId: 'home', id: 'note1' }]);
  assert.equal(proj.surfaces[0].annotations, undefined);
});

test('store and HTTP /api/library support cross-project library persistence', async () => {
  const storage = await mkdtemp(join(tmpdir(), 'workshop-lib-'));
  const store = makeStore(storage);
  await store.start();
  const sampleMaster = {
    id: 'm1', kind: 'component', name: '通用按钮', layout: 'free',
    canvas: { width: 120, height: 40, background: 'transparent' },
    layers: [],
    components: [{ id: 'p1', kind: 'button', text: '确定', frame: frame(0, 0, 120, 40) }]
  };

  const server = spawn(process.execPath, ['server.mjs'], {
    cwd: app,
    env: { ...process.env, WORKSHOP_DATA_DIR: storage, WORKSHOP_PORT: '0' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  const lines = createInterface({ input: server.stdout });
  const exited = once(server, 'exit');
  try {
    const first = await new Promise((resolve, reject) => {
      server.once('error', reject);
      lines.once('line', resolve);
    });
    const base = /http:\/\/127\.0\.0\.1:\d+\//.exec(first)[0];

    const createdRes = await fetch(base + 'api/library', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '通用主按钮', master: sampleMaster, variants: [] })
    });
    assert.equal(createdRes.status, 201);
    const saved = await createdRes.json();

    const list = await (await fetch(base + 'api/library')).json();
    assert.equal(list.length, 1);
    assert.equal(list[0].id, saved.id);

    const delRes = await fetch(base + 'api/library/' + saved.id, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
    assert.deepEqual(await (await fetch(base + 'api/library')).json(), []);
  } finally {
    lines.close();
    server.kill();
    await exited;
    await rm(storage, { recursive: true, force: true });
  }
});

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
import { chromeCandidates } from '../lib/agent-preview.mjs';
import { computeSnap } from '../public/snap-guides.js';

const app = fileURLToPath(new URL('../', import.meta.url));
const frame = (x, y, width, height) => ({ x, y, width, height });

test('instance.detach expands variant overrides, clears self setVariant, and allows definition.remove', () => {
  let project = applyOperations(blankProject('组件脱离测试'), [
    { op: 'component.add', surfaceId: 'home', id: 'card-root', kind: 'group', frame: frame(40, 40, 200, 100) },
    { op: 'component.add', surfaceId: 'home', id: 'card-title', kind: 'text', parentId: 'card-root', text: '默认标题', frame: frame(10, 10, 180, 30) },
    { op: 'component.add', surfaceId: 'home', id: 'card-btn', kind: 'button', parentId: 'card-root', text: '切换', frame: frame(10, 50, 90, 36) },
    { op: 'action.set', componentId: 'card-btn', kind: 'setVariant', targetId: 'self', variantId: 'active' },
    { op: 'definition.capture', componentId: 'card-root', id: 'card-def', name: '卡片组件' },
    { op: 'definition.addVariant', definitionId: 'card-def', id: 'active', name: '激活态' }
  ]);
  const masterText = project.definitions[0].master.components.find(c => c.kind === 'text');
  project = applyOperations(project, [
    { op: 'definition.editVariant', definitionId: 'card-def', variantId: 'active', componentId: masterText.id, text: '激活标题' },
    { op: 'instance.chooseVariant', componentId: 'card-root', variantId: 'active' },
    { op: 'component.edit', componentId: 'card-root', frame: frame(60, 80, 400, 200) }
  ]);

  // Cannot remove definition while instance still exists.
  assert.throws(() => applyOperations(project, [
    { op: 'definition.remove', definitionId: 'card-def' }
  ]), /仍有实例在使用/);

  // Detach instance into standalone editable group with scaled children and cleared self-setVariant.
  project = applyOperations(project, [
    { op: 'instance.detach', componentId: 'card-root', id: 'detached-card' }
  ]);
  const detached = project.surfaces[0].components.find(c => c.id === 'detached-card');
  assert.equal(detached.kind, 'group');
  assert.deepEqual(detached.frame, frame(60, 80, 400, 200));
  const detachedText = project.surfaces[0].components.find(c => c.parentId === 'detached-card' && c.kind === 'text');
  assert.equal(detachedText.text, '激活标题');
  assert.deepEqual(detachedText.frame, frame(20, 20, 360, 60));
  const detachedBtn = project.surfaces[0].components.find(c => c.parentId === 'detached-card' && c.kind === 'button');
  assert.equal(detachedBtn.action, null);

  // Now definition.remove succeeds cleanly.
  project = applyOperations(project, [{ op: 'definition.remove', definitionId: 'card-def' }]);
  assert.equal(project.definitions.length, 0);
});

test('computeSnap snaps edges and centers within threshold and generates guide lines', () => {
  const candidates = [
    { x: 0, y: 0, width: 1000, height: 800 },
    { x: 100, y: 50, width: 200, height: 80 }
  ];
  // Near left edge of candidate (103 vs 100 -> dx = -3) and top (54 vs 50 -> dy = -4).
  const snapped = computeSnap({ x: 103, y: 54, width: 120, height: 60 }, candidates, { threshold: 5 });
  assert.equal(snapped.dx, -3);
  assert.equal(snapped.dy, -4);
  assert.equal(snapped.guides.length, 2);

  // Outside threshold -> no snap.
  const freeMove = computeSnap({ x: 350, y: 310, width: 80, height: 40 }, candidates, { threshold: 5 });
  assert.equal(freeMove.dx, 0);
  assert.equal(freeMove.dy, 0);
  assert.equal(freeMove.guides.length, 0);
});

test('server supports duplicate, audit, delete, and pushes SSE project-updated and project-removed events', { timeout: 15000 }, async () => {
  const storage = await mkdtemp(join(tmpdir(), 'workshop-sse-test-'));
  const server = spawn(process.execPath, ['server.mjs'], {
    cwd: app, stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, WORKSHOP_DATA_DIR: storage, WORKSHOP_PORT: '0' }
  });
  const exited = once(server, 'exit');
  const lines = createInterface({ input: server.stdout });
  const abort = new AbortController();
  try {
    const [started] = await once(lines, 'line');
    const base = started.match(/http:\/\/127\.0\.0\.1:\d+\//)[0];

    const sseRes = await fetch(base + 'api/events', { signal: abort.signal });
    assert.equal(sseRes.status, 200);
    const reader = sseRes.body.getReader();
    const decoder = new TextDecoder();
    const events = [];
    const pump = (async () => {
      let buf = '';
      while (true) {
        const { value, done } = await reader.read().catch(() => ({ done: true }));
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        for (const chunk of buf.split('\n\n')) {
          if (chunk.startsWith('data: ')) events.push(JSON.parse(chunk.slice(6)));
        }
        buf = buf.slice(buf.lastIndexOf('\n\n') + 2);
      }
    })();

    const created = await (await fetch(base + 'api/projects', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'SSE 验证工程' })
    })).json();
    const updated = await (await fetch(`${base}api/projects/${created.id}/operations`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision: 0, operations: [
        { op: 'component.add', surfaceId: 'home', id: 'box-off', kind: 'shape', frame: frame(1000, 10, 80, 40) }
      ] })
    })).json();
    assert.equal(updated.revision, 1);

    const audit = await (await fetch(`${base}api/projects/${created.id}/audit?device=desktop`)).json();
    assert.ok(audit.findings.some(f => f.code === 'OFF_CANVAS' && f.componentId === 'box-off'));

    const dupRes = await fetch(`${base}api/projects/${created.id}/duplicate`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}'
    });
    assert.equal(dupRes.status, 201);
    const copy = await dupRes.json();
    assert.match(copy.name, /副本/);

    const delRes = await fetch(`${base}api/projects/${copy.id}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
    assert.equal((await fetch(`${base}api/projects/${copy.id}`)).status, 404);

    await new Promise(resolve => setTimeout(resolve, 120));
    assert.ok(events.some(e => e.type === 'project-updated' && e.projectId === created.id && e.revision === 1));
    assert.ok(events.some(e => e.type === 'project-removed' && e.projectId === copy.id));
    abort.abort();
    await pump.catch(() => {});
  } finally {
    abort.abort();
    lines.close();
    server.kill();
    await exited;
    await rm(storage, { recursive: true, force: true });
  }
});

test('chromeCandidates resolves win32, darwin, linux and explicit override paths', () => {
  const custom = chromeCandidates({
    platform: 'win32',
    env: { WORKSHOP_CHROME_PATH: ' D:\\Custom\\chrome.exe ' }
  });
  assert.deepEqual(custom, ['D:\\Custom\\chrome.exe']);

  const win = chromeCandidates({
    platform: 'win32',
    env: { LOCALAPPDATA: 'C:\\Local', PROGRAMFILES: 'C:\\Program Files' }
  });
  assert.ok(win.includes('C:\\Local\\Google\\Chrome\\Application\\chrome.exe'));
  assert.ok(win.includes('C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'));

  const mac = chromeCandidates({ platform: 'darwin', env: {}, home: '/Users/demo' });
  assert.ok(mac.includes('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'));
  assert.ok(mac.includes('/Users/demo/Applications/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'));

  const linux = chromeCandidates({ platform: 'linux', env: {} });
  assert.ok(linux.includes('/usr/bin/google-chrome'));
  assert.ok(linux.includes('/usr/bin/chromium'));
});

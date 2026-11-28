import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const app = fileURLToPath(new URL('../', import.meta.url));

test('MCP discovery, shared revisions and atomic draft editing via a separate client', { timeout: 15000 }, async () => {
  const storage = await mkdtemp(join(tmpdir(), 'workshop-mcp-test-'));
  const server = spawn(process.execPath, ['server.mjs'], {
    cwd: app, stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, WORKSHOP_DATA_DIR: storage, WORKSHOP_PORT: '0' }
  });
  const exited = once(server, 'exit');
  const lines = createInterface({ input: server.stdout });
  const client = new Client({ name: 'independent-contract-test', version: '1.0.0' });
  try {
    const [started] = await once(lines, 'line');
    const base = new URL(started.match(/http:\/\/127\.0\.0\.1:\d+\//)[0]);
    await client.connect(new StdioClientTransport({
      command: process.execPath, args: [join(app, 'agent-mcp.mjs')], env: { WORKSHOP_URL: base.href }, stderr: 'inherit'
    }));
    const tools = (await client.listTools()).tools;
    assert.ok(tools.some(tool => tool.name === 'workshop_compose' && tool.inputSchema.properties.brief.properties.screens));
    const guide = await client.readResource({ uri: 'workshop://agent-guide' });
    assert.match(guide.contents[0].text, /workshop_review/);
    async function call(name, args) {
      const result = await client.callTool({ name, arguments: args });
      assert.equal(result.isError ?? false, false, JSON.stringify(result.structuredContent));
      return result.structuredContent;
    }

    const { id: projectId, revision } = await call('workshop_new', { name: '相同工程读写' });
    const brief = { screens: [
      { id: 'home', name: '首页', hero: { title: '出发',
        actions: [{ text: '看看路线', action: { kind: 'navigate', targetId: 'route' } }] }, sections: [
        { kind: 'cards', title: '路线信息', cards: [{ eyebrow: '时间', title: '周日', body: '上午九时' },
          { eyebrow: '地点', title: '城北', body: '沿河东走' }] },
        { kind: 'note', title: '提示', body: '带水' }
      ] },
      { id: 'route', name: '路线' },
      { id: 'signup', name: '报名', kind: 'overlay', hero: { title: '一起走',
        actions: [{ text: '关闭', action: { kind: 'closeOverlay' } }] } }
    ] };
    const projected = await call('workshop_compose', { projectId, revision, brief, dryRun: true });
    assert.equal(projected.revision, revision);
    assert.equal(projected.previewRevision, 1);
    assert.equal((await call('workshop_inspect', { projectId })).surfaces.length, 1);
    assert.equal((await call('workshop_compose', { projectId, revision, brief })).revision, 1);
    const inspect = await call('workshop_inspect', { projectId, surfaceId: 'home', device: 'phone' });
    const action = inspect.links.find(link => link.targetId === 'route');
    assert.ok(action.componentId);
    const patch = { op: 'action.set', componentId: action.componentId, kind: 'openOverlay', targetId: 'signup' };
    const stale = await client.callTool({ name: 'workshop_apply', arguments: { projectId, revision, operations: [patch] } });
    assert.equal(stale.isError, true);
    assert.equal(stale.structuredContent.status, 409);
    const badTarget = await client.callTool({ name: 'workshop_apply', arguments: {
      projectId, revision: 1, operations: [{ ...patch, targetId: 'missing' }]
    } });
    assert.equal(badTarget.isError, true);
    assert.equal(badTarget.structuredContent.details[0].code, 'INVALID_TARGET');
    const saved = await call('workshop_apply', { projectId, revision: 1, operations: [patch] });
    const readBack = await call('workshop_inspect', { projectId, surfaceId: 'home' });
    assert.equal(readBack.project.revision, 2);
    const updated = readBack.links.find(link => link.targetId === 'signup');
    assert.equal(updated.actionId, action.actionId);
    const html = await (await fetch(saved.links.desktop)).text();
    assert.match(html, /data-workshop-revision="2"/);
    assert.match(html, /data-action="openOverlay" data-target="signup"/);
    const request = { projectId, surfaceId: 'home', device: 'both', componentIds: ['home-section-2'] };
    const before = await call('workshop_inspect', request);
    const badSize = await client.callTool({ name: 'workshop_apply', arguments: { projectId, revision: 2, operations: [
      { op: 'component.edit', componentId: action.componentId, text: '原子失败' },
      { op: 'component.editPhone', componentId: 'home-section-1-rule', frame: { height: 1 } }
    ] } });
    assert.equal(badSize.structuredContent.details.operationNumber, 2);
    assert.equal(badSize.structuredContent.details.componentId, 'home-section-1-rule');
    assert.match(badSize.structuredContent.error, /frame\.height.*4/);
    const reflow = await call('workshop_reflow_cards', { projectId, revision: 2, surfaceId: 'home', sectionId: 'home-section-1' });
    assert.equal(reflow.revision, 3);
    assert.equal(reflow.cards, 2);
    assert.ok(reflow.heightChange < 0);
    const after = await call('workshop_inspect', request);
    const desktopOnly = ({ phoneCanvas, ...board }) => board;
    assert.deepEqual(after.views.desktop.surfaces.map(desktopOnly), before.views.desktop.surfaces.map(desktopOnly));
    assert.deepEqual(after.views.desktop.links, before.views.desktop.links);
    assert.equal(after.views.phone.surfaces[0].objects[0].frame.y,
      before.views.phone.surfaces[0].objects[0].frame.y + reflow.heightChange);
  } finally {
    try {
      await client.close();
    } finally {
      lines.close();
      server.kill();
      await exited;
      await rm(storage, { recursive: true, force: true });
    }
  }
});

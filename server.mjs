import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyOperations, ASSET_LIMIT, assertProject, blankProject, validateProject, WorkshopError } from './lib/project.mjs';
import { relativeAssetUrls, renderPrototype } from './lib/render.mjs';
import { makeStore, packLimit } from './lib/store.mjs';
import { composePrototype, reflowPhoneFacts } from './lib/agent-compose.mjs';
import { auditProject } from './lib/agent-inspect.mjs';

const directory = dirname(fileURLToPath(import.meta.url));
const storage = resolve(process.env.WORKSHOP_DATA_DIR ?? join(directory, '.local'));
const port = Number(process.env.WORKSHOP_PORT ?? 4367);
const store = makeStore(storage);
await store.start();

const mime = { html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8',
  png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
const staticFiles = new Map([
  ['/', 'public/editor.html'], ['/editor.js', 'public/editor.js'], ['/editor.css', 'public/editor.css'],
  ['/canvas.js', 'public/canvas.js'], ['/stacking.js', 'public/stacking.js'], ['/layer-panel.js', 'public/layer-panel.js'],
  ['/responsive.js', 'public/responsive.js'], ['/component-library.js', 'public/component-library.js'],
  ['/auto-layout.js', 'public/auto-layout.js'], ['/theme.js', 'public/theme.js'],
  ['/context-menu.js', 'public/context-menu.js'], ['/snap-guides.js', 'public/snap-guides.js'], ['/audit-panel.js', 'public/audit-panel.js'],
  ['/icon-picker.js', 'public/icon-picker.js'], ['/templates.js', 'public/templates.js'],
  ['/tokens-panel.js', 'public/tokens-panel.js'], ['/annotations.js', 'public/annotations.js'],
  ['/flow-map.js', 'public/flow-map.js'], ['/compose-drawer.js', 'public/compose-drawer.js'],
  ['/prototype.css', 'public/prototype.css'], ['/icons.js', 'public/icons.js'],
  ['/design.js', 'public/design.js'], ['/inspector.js', 'public/inspector.js'], ['/clipboard.js', 'public/clipboard.js'],
  ['/patterns.js', 'public/patterns.js'],
  ['/grapes.min.js', 'node_modules/grapesjs/dist/grapes.min.js'],
  ['/grapes.min.css', 'node_modules/grapesjs/dist/css/grapes.min.css']
]);
const send = (response, status, content, type, headers = {}) => {
  response.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
  response.end(content);
};
const json = (response, status, value) => send(response, status, JSON.stringify(value), 'application/json; charset=utf-8');

async function readBody(request, maxBytes, contentType) {
  if (request.headers['content-type']?.split(';', 1)[0] !== contentType) {
    throw new WorkshopError(`请求类型须为 ${contentType}`, 415);
  }
  if (Number(request.headers['content-length']) > maxBytes) throw new WorkshopError('上传的数据超过大小限制', 413);
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxBytes) {
      request.resume();
      throw new WorkshopError('上传的数据超过大小限制', 413);
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}
async function readJson(request) {
  const body = await readBody(request, 2 * 1024 * 1024, 'application/json');
  try {
    const value = JSON.parse(body);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value;
  } catch {
    throw new WorkshopError('需要一个 JSON 对象');
  }
}

let writes = Promise.resolve();
function enqueue(write) {
  const next = writes.then(write);
  writes = next.catch(() => {});
  return next;
}
const histories = new Map();
const MAX_HISTORY = 32;
const MAX_HISTORY_PROJECTS = 12;
const eventClients = new Set();

function notifyClients(payload) {
  const frame = `data: ${JSON.stringify(payload)}\n\n`;
  for (const client of eventClients) {
    try {
      client.write(frame);
    } catch {
      eventClients.delete(client);
    }
  }
}

const eventHeartbeat = setInterval(() => {
  for (const client of eventClients) {
    try {
      client.write(': ping\n\n');
    } catch {
      eventClients.delete(client);
    }
  }
}, 25000);
eventHeartbeat.unref();

function remember(id) {
  const history = histories.get(id) ?? { undo: [], redo: [] };
  histories.delete(id);
  histories.set(id, history);
  if (histories.size > MAX_HISTORY_PROJECTS) histories.delete(histories.keys().next().value);
  return history;
}
async function saveEdit(before, next) {
  const saved = await store.save(next);
  const history = remember(saved.id);
  history.undo.push(before);
  if (history.undo.length > MAX_HISTORY) history.undo.shift();
  history.redo.length = 0;
  notifyClients({ type: 'project-updated', projectId: saved.id, revision: saved.revision });
  return saved;
}
async function travelHistory(project, direction) {
  const history = histories.get(project.id);
  const source = history?.[direction];
  if (!source?.length) throw new WorkshopError(direction === 'undo' ? '没有可以撤销的改动' : '没有可以重做的改动', 404);
  const destination = history[direction === 'undo' ? 'redo' : 'undo'];
  const next = await store.save({ ...source.at(-1), revision: project.revision + 1 });
  source.pop();
  destination.push(project);
  notifyClients({ type: 'project-updated', projectId: next.id, revision: next.revision });
  return next;
}

async function currentRevision(id, revision) {
  if (!Number.isSafeInteger(revision) || revision < 0) throw new WorkshopError('需要当前项目的 revision');
  const project = await store.read(id);
  if (project.revision !== revision) {
    throw new WorkshopError('工程已更新，已保存的改动可以重新读取。请重新操作一次。', 409,
      { expected: revision, current: project.revision });
  }
  return assertProject(project);
}
function download(response, payload, format) {
  const names = { html: 'prototype.html', zip: 'prototype-offline.zip', project: 'prototype.workshop.zip' };
  send(response, 200, payload, format === 'html' ? mime.html : 'application/zip',
    { 'Content-Disposition': 'attachment; filename="' + names[format] + '"' });
}

const server = createServer(async (request, response) => {
  try {
    const host = request.headers.host ?? '';
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) throw new WorkshopError('仅可从本机访问', 403);
    if (request.headers.origin && request.headers.origin !== 'http://' + host) throw new WorkshopError('仅接受工坊本机页面或命令行请求', 403);
    const url = new URL(request.url, 'http://' + host);
    const path = url.pathname;
    if (request.method === 'GET' && staticFiles.has(path)) {
      const file = staticFiles.get(path);
      return send(response, 200, await readFile(join(directory, file)), mime[file.split('.').at(-1)]);
    }
    if (request.method === 'GET' && path.startsWith('/assets/')) {
      const filename = path.slice(8);
      return send(response, 200, await store.readAsset(filename), mime[filename.split('.').at(-1)]);
    }
    if (request.method === 'GET' && path.startsWith('/preview/')) {
      const project = assertProject(await store.read(path.slice(9)));
      const urls = new Map([...relativeAssetUrls(project)].map(([id, relative]) => [id, '/' + relative]));
      const surfaceId = url.searchParams.get('surface');
      if (surfaceId && !project.surfaces.some(surface => surface.id === surfaceId)) {
        throw new WorkshopError(`找不到要预览的页面或弹层 ${surfaceId}`, 404);
      }
      return send(response, 200, renderPrototype(project, urls, {
        editorHref: '/?project=' + project.id, device: url.searchParams.get('device'), surfaceId,
        review: url.searchParams.get('review') === '1'
      }), mime.html);
    }
    if (path === '/api/events' && request.method === 'GET') {
      response.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store',
        Connection: 'keep-alive',
        'X-Content-Type-Options': 'nosniff'
      });
      response.write(': connected\n\n');
      eventClients.add(response);
      request.on('close', () => eventClients.delete(response));
      return;
    }
    if (path === '/api/status' && request.method === 'GET') return json(response, 200, { app: 'xinshi-prototype-workshop' });
    if (path === '/api/library' && request.method === 'GET') return json(response, 200, await store.listLibrary());
    if (path === '/api/library' && request.method === 'POST') {
      const body = await readJson(request);
      const saved = await enqueue(() => store.saveLibraryItem(body));
      notifyClients({ type: 'library-changed', itemId: saved.id });
      return json(response, 201, saved);
    }
    const libMatch = /^\/api\/library\/([a-zA-Z0-9_-]+)$/.exec(path);
    if (libMatch && request.method === 'DELETE') {
      await enqueue(() => store.removeLibraryItem(libMatch[1]));
      notifyClients({ type: 'library-changed', itemId: libMatch[1] });
      return json(response, 200, { ok: true, id: libMatch[1] });
    }
    if (path === '/api/projects' && request.method === 'GET') return json(response, 200, await store.list());
    if (path === '/api/projects' && request.method === 'POST') {
      const { name } = await readJson(request);
      const saved = await enqueue(() => store.save(blankProject(name)));
      notifyClients({ type: 'projects-changed', projectId: saved.id });
      return json(response, 201, saved);
    }
    if (path === '/api/import' && request.method === 'POST') {
      const bytes = await readBody(request, packLimit, 'application/zip');
      const saved = await enqueue(() => store.importPack(bytes));
      notifyClients({ type: 'projects-changed', projectId: saved.id });
      return json(response, 201, saved);
    }
    const match = /^\/api\/projects\/([a-zA-Z0-9_-]+)(?:\/([a-z]+))?$/.exec(path);
    if (!match) throw new WorkshopError('找不到这个入口', 404);
    const [, id, endpoint] = match;
    if (request.method === 'DELETE' && !endpoint) {
      await enqueue(async () => {
        await store.remove(id);
        histories.delete(id);
      });
      notifyClients({ type: 'project-removed', projectId: id });
      return json(response, 200, { ok: true, id });
    }
    if (request.method === 'POST' && endpoint === 'duplicate') {
      const copy = await enqueue(() => store.duplicate(id));
      notifyClients({ type: 'projects-changed', projectId: copy.id });
      return json(response, 201, copy);
    }
    if (request.method === 'GET') {
      const project = await store.read(id);
      if (!endpoint) return json(response, 200, project);
      if (endpoint === 'history') {
        const history = histories.get(id);
        return json(response, 200, { undo: Boolean(history?.undo.length), redo: Boolean(history?.redo.length) });
      }
      if (endpoint === 'validate') {
        const issues = validateProject(project);
        return json(response, issues.length ? 422 : 200, { ok: !issues.length, issues, revision: project.revision });
      }
      if (endpoint === 'audit') {
        const device = url.searchParams.get('device') ?? 'both';
        const surfaceId = url.searchParams.get('surface') || undefined;
        return json(response, 200, auditProject(project, { device, surfaceId }));
      }
      if (endpoint === 'export') {
        const format = url.searchParams.get('format');
        if (!['html', 'zip', 'project'].includes(format)) throw new WorkshopError('导出格式须为 html、zip 或 project');
        return download(response, await store.export(project, format), format);
      }
    }
    if (request.method === 'POST' && ['operations', 'compose', 'reflow'].includes(endpoint)) {
      const { revision, operations, brief, surfaceId, sectionId, dryRun = false } = await readJson(request);
      if (typeof dryRun !== 'boolean') throw new WorkshopError('dryRun 需要布尔值');
      const composition = endpoint === 'compose';
      const reflow = endpoint === 'reflow';
      const result = await enqueue(async () => {
        const current = await currentRevision(id, revision);
        const compiled = composition ? composePrototype(current, brief)
          : reflow ? reflowPhoneFacts(current, { surfaceId, sectionId }) : { operations };
        const next = applyOperations(current, compiled.operations);
        // A dry run returns the projected state and does not advance the saved revision or undo history.
        const project = dryRun ? next : await saveEdit(current, next);
        if (composition || reflow || dryRun) {
          return { project, dryRun, savedRevision: dryRun ? current.revision : project.revision,
            operationCount: compiled.operations.length, surfaces: compiled.surfaces, reflow: compiled.reflow };
        }
        return project;
      });
      return json(response, 200, result);
    }
    if (request.method === 'POST' && ['undo', 'redo'].includes(endpoint)) {
      const { revision } = await readJson(request);
      const project = await enqueue(async () => travelHistory(await currentRevision(id, revision), endpoint));
      return json(response, 200, project);
    }
    if (request.method === 'POST' && endpoint === 'asset') {
      const bytes = await readBody(request, ASSET_LIMIT, 'application/octet-stream');
      const revisionParam = url.searchParams.get('revision');
      const componentId = url.searchParams.get('component');
      const asset = store.describeAsset(bytes, url.searchParams.get('name') ?? '图片');
      const project = await enqueue(async () => {
        const before = await currentRevision(id, revisionParam === null ? undefined : Number(revisionParam));
        let next = structuredClone(before);
        next.assets.push(asset);
        if (componentId) {
          next = applyOperations(next, [{ op: 'component.edit', componentId, assetId: asset.id }]);
        } else {
          next.revision += 1;
          assertProject(next);
        }
        await store.saveAsset(asset, bytes);
        return saveEdit(before, next);
      });
      return json(response, 200, project);
    }
    throw new WorkshopError('找不到这个入口', 404);
  } catch (error) {
    if (error.status) return json(response, error.status, { error: error.message, details: error.details });
    console.error(error);
    json(response, 500, { error: '本地工程读写失败，详情见启动终端' });
  }
});

server.on('close', () => {
  clearInterval(eventHeartbeat);
  for (const client of eventClients) {
    try { client.end(); } catch {}
  }
  eventClients.clear();
});

function openBrowser(url) {
  const onError = error => { if (error) console.error(`在浏览器打开 ${url}`); };
  if (process.platform === 'darwin') {
    execFile('/usr/bin/open', [url], onError);
    return;
  }
  if (process.platform === 'win32') {
    execFile('cmd.exe', ['/c', 'start', '', url], onError);
    return;
  }
  execFile('xdg-open', [url], onError);
}

server.listen(port, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${server.address().port}/`;
  console.log(`xinshi 原型工坊  ${url}`);
  console.log(`项目与本地图片  ${storage}`);
  if (process.argv.includes('--open')) openBrowser(url);
});

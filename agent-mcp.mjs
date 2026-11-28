import { readFile } from 'node:fs/promises';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListResourcesRequestSchema, ListToolsRequestSchema, ReadResourceRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { ASSET_LIMIT, MAX_OPERATIONS, OPERATION_NAMES } from './lib/project.mjs';
import { requestWorkshop, workshopBase } from './lib/local-api.mjs';
import { composeSchema } from './lib/agent-compose.mjs';
import { inspectProject, auditProject } from './lib/agent-inspect.mjs';
import { capturePrototype } from './lib/agent-preview.mjs';
import { ARTBOARD_LIMIT, FRAME_LIMITS, MIN_ARTBOARD, STYLE_RULES } from './public/design.js';

const base = workshopBase(undefined, { localOnly: true });
const post = (path, value, type) => requestWorkshop(base, path, value, type).then(response => response.json());
const get = path => requestWorkshop(base, path).then(response => response.json());
const projectPath = id => '/api/projects/' + encodeURIComponent(id);
const projectAt = id => get(projectPath(id));
const fullUrl = path => new URL(path, base).href;

function links(id) {
  const preview = '/preview/' + id;
  const exports = projectPath(id) + '/export?format=';
  return {
    editor: fullUrl('/?project=' + id),
    desktop: fullUrl(preview + '?device=desktop'),
    phone: fullUrl(preview + '?device=phone'),
    responsive: fullUrl(preview),
    html: fullUrl(exports + 'html'),
    zip: fullUrl(exports + 'zip'),
    editablePack: fullUrl(exports + 'project')
  };
}

const text = description => ({ type: 'string', description, minLength: 1 });
const id = description => ({ ...text(description), pattern: '^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$' });
const revision = { type: 'integer', minimum: 0, description: '当前工程的已保存 revision。冲突时重新读取。' };
const projectId = id('从工坊创建或读取的工程 ID');
const surfaceId = id('画板或弹层 ID。省略时使用起始页或全部页面，取决于工具。');
const device = (options = ['desktop', 'phone']) => ({ type: 'string', enum: options });
const dryRun = { type: 'boolean', description: 'true 只验证并返回拟议结果，不写工程或推进版本。' };
const tools = new Map();

function register(name, description, specification, handler, { write = false, destructive = false } = {}) {
  const { properties, required = [] } = specification;
  tools.set(name, {
    info: { name, description, inputSchema: {
      type: 'object', properties, required, additionalProperties: false
    }, annotations: { readOnlyHint: !write, destructiveHint: destructive, idempotentHint: !write, openWorldHint: false } },
    handler
  });
}

register('workshop_list', '列出本机的工程名称、ID 和已保存版本。用于打开已有工坊工程。', { properties: {} },
  () => get('/api/projects').then(projects => ({ projects })));
register('workshop_new', '创建一个有空白首页 home 的独立工坊工程。创建后使用其 ID 和 revision。', {
  properties: { name: { ...text('工程名称'), maxLength: 120 } }, required: ['name']
}, async ({ name }) => {
  const project = await post('/api/projects', { name });
  return { id: project.id, name: project.name, revision: project.revision, startPageId: project.startPageId, links: links(project.id) };
}, { write: true });
register('workshop_inspect', '读画板、对象 ID、动作和实例。detail=objects 返回坐标、样式与文本。可按 componentIds 精确过滤，device=both 一次比较两个设备。', {
  properties: { projectId, surfaceId, device: device(['desktop', 'phone', 'both']),
    componentIds: { type: 'array', items: id('对象 ID'), minItems: 1, maxItems: 60, description: '只返回这些对象的精确属性' },
    detail: { type: 'string', enum: ['summary', 'objects'] } },
  required: ['projectId']
}, async ({ projectId, ...selected }) => {
  const project = await projectAt(projectId);
  ensureSurfaceExists(project, selected.surfaceId, { includeDefinitions: true });
  const urls = links(project.id);
  if (selected.device === 'both') {
    const desktop = inspectProject(project, { ...selected, device: 'desktop' });
    const phone = inspectProject(project, { ...selected, device: 'phone' });
    const { project: info, definitions, assets } = desktop;
    return { project: info, device: 'both', definitions, assets, urls,
      views: { desktop: inspectionView(desktop), phone: inspectionView(phone) } };
  }
  return { ...inspectProject(project, selected), urls };
});

function inspectionView({ surfaces, links, limits, missingComponentIds }) {
  return { surfaces, links, limits, missingComponentIds };
}
register('workshop_compose', '把多页简报排成可编辑原型，支持桌面与手机布局、导航框架（topbar/sidebar/tabbar）、指标卡、工具栏、表格、可切换标签页、时间线、双栏工作区与抽屉弹层，并自动沉淀可复用主组件。适用于空白画板；已有非空画板受保护。', {
  properties: { projectId, revision, dryRun, brief: composeSchema }, required: ['projectId', 'revision', 'brief']
}, async ({ projectId, revision, brief, dryRun = false }) => {
  const result = await post(projectPath(projectId) + '/compose', { revision, brief, dryRun });
  return {
    projectId, revision: result.savedRevision, previewRevision: result.project.revision, dryRun,
    operationCount: result.operationCount, surfaces: result.surfaces, links: links(projectId),
    audit: auditProject(result.project, { device: 'both' })
  };
}, { write: true });

register('workshop_reflow_cards', '把已有卡片区在手机排成紧凑的标签与内容行。保留文案、ID、桌面布局，自动收紧后续区块与手机画板。先 inspect 获取卡片区容器的 ID。', {
  properties: { projectId, revision, surfaceId, sectionId: id('简报生成的卡片区容器 ID'), dryRun },
  required: ['projectId', 'revision', 'surfaceId', 'sectionId']
}, async ({ projectId, revision, surfaceId, sectionId, dryRun = false }) => {
  const result = await post(projectPath(projectId) + '/reflow', { revision, surfaceId, sectionId, dryRun });
  return { projectId, revision: result.savedRevision, previewRevision: result.project.revision, dryRun,
    operationCount: result.operationCount, ...result.reflow, links: links(projectId) };
}, { write: true });

register('workshop_apply', '原子执行一批编辑，与人工画布共享操作。先 inspect 取 ID 和 revision。只检查用 dryRun。workshop_operations 列出操作示例。', {
  properties: {
    projectId, revision, dryRun,
    operations: { type: 'array', items: { type: 'object', required: ['op'], properties: { op: { type: 'string' } } },
      minItems: 1, maxItems: MAX_OPERATIONS, description: '按顺序执行的工坊操作，例如 component.edit、component.setAutoLayout、action.set' }
  }, required: ['projectId', 'revision', 'operations']
}, async ({ projectId, revision, operations, dryRun = false }) => {
  const result = await post(projectPath(projectId) + '/operations', { revision, operations, dryRun });
  const next = dryRun ? result.project : result;
  return { projectId, revision: dryRun ? result.savedRevision : next.revision, previewRevision: next.revision,
    dryRun, operationCount: operations.length, links: links(projectId) };
}, { write: true, destructive: true });

function ensureSurfaceExists(project, surfaceId, { includeDefinitions = false } = {}) {
  const surfaces = includeDefinitions ? [...project.surfaces, ...project.definitions] : project.surfaces;
  if (surfaceId && !surfaces.some(surface => surface.id === surfaceId)) {
    const error = new Error('找不到画板或弹层 ' + surfaceId);
    error.status = 404;
    error.details = { code: 'SURFACE_NOT_FOUND', surfaceId };
    throw error;
  }
}

const stepRole = { type: 'string', enum: ['button', 'link', 'checkbox', 'heading', 'dialog', 'textbox', 'img'] };
const roleName = { type: 'object', properties: { name: text('界面上完整的可访问名称'),
  role: { type: 'string', enum: ['button', 'link', 'checkbox'] } },
  required: ['name'], additionalProperties: false };
register('workshop_review', '在本机浏览器渲染已保存版本，返回真实 PNG，可同时看桌面和手机。可点击一个控件再验证下一页或弹层。这个工具只修改一次性预览里的状态。', {
  properties: {
    projectId, surfaceId, device: device(['desktop', 'phone', 'both']),
    expectedRevision: { ...revision, description: '可选。只接受该版截图，以检测同时编辑。' },
    steps: { type: 'array', maxItems: 8, items: {
      type: 'object', additionalProperties: false, minProperties: 1, maxProperties: 1,
      properties: {
        click: roleName,
        fill: { type: 'object', additionalProperties: false, required: ['name', 'value'], properties: {
          name: text('输入框的完整可访问名称'), value: { type: 'string', maxLength: 300 }
        } },
        expectVisible: { type: 'object', additionalProperties: false, properties: {
          name: text('元素的完整可访问名称'), role: stepRole, text: text('或者验证完整可见文本')
        } }
      }
    } }
  }, required: ['projectId']
}, async ({ projectId, surfaceId, device = 'desktop', expectedRevision, steps = [] }) => {
  const project = await projectAt(projectId);
  ensureSurfaceExists(project, surfaceId);
  checkRevision(project.revision, expectedRevision);
  const devices = device === 'both' ? ['desktop', 'phone'] : [device];
  const renders = await Promise.all(devices.map(current => capturePrototype({
    baseUrl: base.href, projectId, surfaceId, device: current, steps
  })));
  for (const actual of renders) checkRevision(actual.revision, project.revision);
  return {
    payload: { projectId, revision: project.revision, previews: renders.map(({ png, ...metadata }) => metadata) },
    images: renders.map(({ png }) => ({ type: 'image', data: png.toString('base64'), mimeType: 'image/png' }))
  };
});

function checkRevision(actual, expected) {
  if (expected === undefined || expected === actual) return;
  const error = new Error('预览期间工程版本发生变化，请重新读取并截图');
  error.status = 409;
  error.details = { expected, current: actual };
  throw error;
}

register('workshop_audit', '用工程数据找可定位的问题，例如画板越界、裁切、无法抵达的页面或缺少关闭操作的弹层。视觉品质用 review 的真实截图复核。', {
  properties: { projectId, surfaceId, device: device(['desktop', 'phone', 'both']) }, required: ['projectId']
}, async ({ projectId, ...scope }) => {
  const project = await projectAt(projectId);
  ensureSurfaceExists(project, scope.surfaceId);
  return auditProject(project, scope);
});

register('workshop_asset', '将本来就可访问的一张 PNG/JPEG/WebP/GIF 作为本地工程资产上传。传 base64 后返回 assetId，compose 的 hero.assetId 或 component.edit 可引用。', {
  properties: {
    projectId, revision, name: text('图片文件名'), data: text('文件内容的标准 base64 字符串，不含 data: 前缀')
  }, required: ['projectId', 'revision', 'name', 'data']
}, async ({ projectId, revision, name, data }) => {
  const maxEncoded = 4 * Math.ceil(ASSET_LIMIT / 3);
  if (data.length > maxEncoded || data.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
    throw new Error('图片内容需要标准 base64 格式，上传上限为 8 MiB');
  }
  const bytes = Buffer.from(data, 'base64');
  const query = new URLSearchParams({ revision: String(revision), name });
  const result = await post(projectPath(projectId) + '/asset?' + query, bytes, 'application/octet-stream');
  return { projectId, revision: result.revision, asset: result.assets.at(-1) };
}, { write: true });

register('workshop_history', '撤销或重做工坊最近一笔保存，传当前 revision。编辑器和 AI 使用同一份历史。', {
  properties: { projectId, revision, direction: { type: 'string', enum: ['undo', 'redo'] } },
  required: ['projectId', 'revision', 'direction']
}, async ({ projectId, revision, direction }) => {
  const project = await post(projectPath(projectId) + '/' + direction, { revision });
  return { projectId, revision: project.revision, links: links(projectId) };
}, { write: true, destructive: true });

register('workshop_operations', '返回可写字段、坐标限制、样式要求、操作示例和完整参考资源。先读项目 revision，再调用 workshop_apply。', {
  properties: {}
}, () => ({
  guide: 'workshop://agent-guide',
  reference: 'workshop://operation-reference',
  names: OPERATION_NAMES,
  limits: { operationsPerBatch: MAX_OPERATIONS, artboard: [MIN_ARTBOARD, ARTBOARD_LIMIT], frame: FRAME_LIMITS },
  coordinates: 'frame 单位为 px，相对直接的父容器。自由画板通过 frame 调尺寸，手机的 frame、style 和 autoLayout 可单独覆盖。',
  style: Object.fromEntries(Object.entries(STYLE_RULES).map(([key, rule]) => [key, { pattern: rule.source, flags: rule.flags }])),
  examples: [
    { op: 'component.edit', componentId: 'object-id', text: '新文案', frame: { width: 200 }, style: { 'background-color': '#385e47' }, hoverStyle: { opacity: '0.9' } },
    { op: 'component.setAutoLayout', componentId: 'group-id', autoLayout: { direction: 'row', gap: 12, paddingX: 16, paddingY: 12, align: 'center', justify: 'start', wrap: false } },
    { op: 'component.editPhone', componentId: 'object-id', frame: { x: 20, width: 350 }, style: { 'font-size': '26px' } },
    { op: 'surface.edit', surfaceId: 'drawer-overlay', presentation: 'drawer' },
    { op: 'surface.editPhone', surfaceId: 'home', canvas: { height: 840, background: '#f7f3ea' } },
    { op: 'action.set', componentId: 'card-or-button-id', kind: 'openOverlay', targetId: 'details-overlay' },
    { op: 'action.set', componentId: 'tab-button-id', kind: 'setVariant', targetId: 'self', variantId: 'tab-2' },
    { op: 'action.set', componentId: 'save-button-id', kind: 'showToast', targetId: null, message: '已保存设置', tone: 'success' },
    { op: 'component.paste', sourceSurfaceId: 'home', componentIds: ['card-group-id'], surfaceId: 'route',
      device: 'phone', point: { x: 24, y: 420 }, rootIds: ['route-copy-id'] },
    { op: 'definition.editVariant', definitionId: 'shared-component-id', variantId: 'variant-id', componentId: 'template-object-id', text: '变体文案' },
    { op: 'instance.detach', componentId: 'instance-id' },
    { op: 'definition.remove', definitionId: 'unused-component-id' },
    { op: 'layer.assign', surfaceId: 'home', layerId: 'base', componentIds: ['object-id'] }
  ]
}));

function assertArgs(argumentsValue, schema) {
  if (!argumentsValue || typeof argumentsValue !== 'object' || Array.isArray(argumentsValue)) {
    throw new Error('工具参数需要 JSON 对象');
  }
  for (const key of schema.required) {
    if (!Object.hasOwn(argumentsValue, key)) throw new Error('缺少参数 ' + key);
  }
  for (const [key, value] of Object.entries(argumentsValue)) {
    if (!Object.hasOwn(schema.properties, key)) throw new Error('未知参数 ' + key);
    const field = schema.properties[key];
    const matching = field.type === 'object' ? value && typeof value === 'object' && !Array.isArray(value) :
      field.type === 'array' ? Array.isArray(value) :
        field.type === 'integer' ? Number.isSafeInteger(value) : typeof value === field.type;
    if (!matching || (field.enum && !field.enum.includes(value))) throw new Error('参数类型或选项无效 ' + key);
    if (field.type === 'integer' && field.minimum !== undefined && value < field.minimum) throw new Error('参数超出范围 ' + key);
    if ((field.pattern && !new RegExp(field.pattern).test(value)) ||
        (field.minLength !== undefined && value.length < field.minLength) ||
        (field.maxLength !== undefined && value.length > field.maxLength) ||
        (field.minItems !== undefined && value.length < field.minItems) ||
        (field.maxItems !== undefined && value.length > field.maxItems)) throw new Error('参数格式或长度无效 ' + key);
  }
}

function reply(payload, images = []) {
  return { structuredContent: payload, content: [{ type: 'text', text: JSON.stringify(payload) }, ...images] };
}

const server = new Server({ name: 'xinshi-workshop', version: '0.5.0' }, {
  capabilities: { tools: {}, resources: {} },
  instructions: '本机原型编辑器。新稿用 workshop_compose，已有工程先 inspect。review 返回真实截图，audit 只检查可以量化的问题。写入需要版本号，与人工画布共用数据。'
});
const guide = { uri: 'workshop://agent-guide', name: '原型工坊使用指南', mimeType: 'text/markdown',
  description: '从任务简报到编辑、截图审阅和精确修订的完整路径' };
const reference = { uri: 'workshop://operation-reference', name: '原型工坊操作参考', mimeType: 'text/markdown',
  description: '画板、手机断点、对象、动作、图层和组件实例的字段参考' };
const documentation = new Map([[guide.uri, { info: guide, file: './AGENT.md' }],
  [reference.uri, { info: reference, file: './README.md' }]]);
server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: [...tools.values()].map(tool => tool.info) }));
server.setRequestHandler(ListResourcesRequestSchema, () => ({ resources: [guide, reference] }));
server.setRequestHandler(ReadResourceRequestSchema, async ({ params: { uri } }) => {
  const resource = documentation.get(uri);
  if (!resource) throw new Error('未知资源 ' + uri);
  const text = await readFile(new URL(resource.file, import.meta.url), 'utf8');
  return { contents: [{ ...resource.info, text }] };
});
server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
  try {
    const tool = tools.get(params.name);
    if (!tool) throw new Error('未知工具 ' + params.name);
    const args = params.arguments ?? {};
    assertArgs(args, tool.info.inputSchema);
    const result = await tool.handler(args);
    return result.images ? reply(result.payload, result.images) : reply(result);
  } catch (error) {
    return { ...reply({ error: error.message, status: error.status ?? 400, details: error.details }), isError: true };
  }
});
await server.connect(new StdioServerTransport());

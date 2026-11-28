import assert from 'node:assert/strict';
import test from 'node:test';
import { applyOperations, assertProject, blankProject } from '../lib/project.mjs';
import { composePrototype, reflowPhoneFacts } from '../lib/agent-compose.mjs';
import { auditProject, inspectProject } from '../lib/agent-inspect.mjs';
import { renderPrototype } from '../lib/render.mjs';
import { effectiveSurface } from '../public/responsive.js';
import { computeAutoChildBoxes } from '../public/auto-layout.js';

const frame = (x, y, width, height) => ({ x, y, width, height });

test('auto-layout validates, projects per-device overrides, and drives inspect geometry audit', () => {
  let project = applyOperations(blankProject('自动布局试验'), [
    { op: 'surface.enablePhone', surfaceId: 'home' },
    {
      op: 'component.add', surfaceId: 'home', id: 'row-box', kind: 'group',
      frame: frame(20, 20, 320, 120),
      autoLayout: { direction: 'row', gap: 12, paddingX: 16, paddingY: 16, align: 'center', justify: 'start', wrap: false }
    },
    { op: 'component.add', surfaceId: 'home', id: 'child-1', kind: 'card', parentId: 'row-box', frame: frame(0, 0, 140, 60) },
    { op: 'component.add', surfaceId: 'home', id: 'child-2', kind: 'card', parentId: 'row-box', frame: frame(0, 0, 160, 60), layoutGrow: true }
  ]);

  project = applyOperations(project, [
    { op: 'component.setAutoLayout', componentId: 'row-box', device: 'phone', autoLayout: { direction: 'column', gap: 8 } }
  ]);

  const phone = effectiveSurface(project.surfaces[0], 'phone');
  assert.equal(project.surfaces[0].components[0].autoLayout.direction, 'row');
  assert.equal(phone.components[0].autoLayout.direction, 'column');
  assert.equal(phone.components[0].autoLayout.gap, 8);

  const autoBoxes = computeAutoChildBoxes(
    { x: 0, y: 0, width: 320, height: 120 },
    project.surfaces[0].components[0].autoLayout,
    project.surfaces[0].components.slice(1)
  );
  assert.equal(autoBoxes.get('child-1').x, 16);
  assert.equal(autoBoxes.get('child-2').x, 168);
  assert.equal(autoBoxes.get('child-2').width, 136);

  // Add an overflowing child inside a clipping auto-layout group to verify inspect audit uses flex coordinates.
  project = applyOperations(project, [
    { op: 'component.edit', componentId: 'row-box', style: { overflow: 'hidden' } },
    { op: 'component.add', surfaceId: 'home', id: 'child-3', kind: 'card', parentId: 'row-box', frame: frame(0, 0, 200, 60) }
  ]);
  const audit = auditProject(project, { device: 'desktop' });
  assert.ok(audit.findings.some(f => f.code === 'CLIPPED_BY_CONTAINER' && f.componentId === 'child-3'));
});

test('non-button clickables, setVariant, showToast, hoverStyle, and drawer overlays render cleanly', () => {
  let project = applyOperations(blankProject('交互表达力'), [
    { op: 'surface.add', id: 'detail-drawer', kind: 'overlay', name: '侧边详情', presentation: 'drawer' },
    {
      op: 'component.add', surfaceId: 'home', id: 'toggle-root', kind: 'group', frame: frame(20, 20, 240, 80),
      autoLayout: { direction: 'row', gap: 8, paddingX: 8, paddingY: 8, align: 'center', justify: 'start', wrap: false }
    },
    {
      op: 'component.add', surfaceId: 'home', id: 'toggle-label', kind: 'text', parentId: 'toggle-root',
      text: '状态：未开启', frame: frame(0, 0, 120, 32)
    },
    {
      op: 'component.add', surfaceId: 'home', id: 'toggle-btn', kind: 'button', parentId: 'toggle-root',
      text: '切换', frame: frame(0, 0, 80, 36)
    },
    { op: 'action.set', componentId: 'toggle-btn', kind: 'setVariant', targetId: 'self', variantId: 'on' },
    { op: 'definition.capture', componentId: 'toggle-root', id: 'toggle-def', name: '状态开关' },
    { op: 'definition.addVariant', definitionId: 'toggle-def', id: 'on', name: '已开启' }
  ]);

  const masterLabel = project.definitions[0].master.components.find(c => c.kind === 'text');
  project = applyOperations(project, [
    { op: 'definition.editVariant', definitionId: 'toggle-def', variantId: 'on', componentId: masterLabel.id, text: '状态：已开启' },
    {
      op: 'component.add', surfaceId: 'home', id: 'clickable-card', kind: 'card', text: '点击打开右侧抽屉',
      frame: frame(20, 120, 260, 90), hoverStyle: { 'border-color': '#245e4a', opacity: '0.92' }
    },
    { op: 'action.set', componentId: 'clickable-card', kind: 'openOverlay', targetId: 'detail-drawer' },
    { op: 'component.add', surfaceId: 'home', id: 'toast-card', kind: 'icon', iconKey: 'bell', iconSize: 'md', frame: frame(300, 120, 48, 48) },
    { op: 'action.set', componentId: 'toast-card', kind: 'showToast', targetId: null, message: '已同步最新状态', tone: 'success' },
    { op: 'component.add', surfaceId: 'detail-drawer', id: 'drawer-close', kind: 'button', text: '收起', frame: frame(20, 20, 100, 40) },
    { op: 'action.set', componentId: 'drawer-close', kind: 'closeOverlay', targetId: null }
  ]);

  // Removing a variant referenced by a setVariant action must be rejected.
  assert.throws(() => applyOperations(project, [
    { op: 'definition.removeVariant', definitionId: 'toggle-def', variantId: 'on' }
  ]), /点击动作/);

  // Referencing missing variant fails validation with 422.
  assert.throws(() => applyOperations(project, [
    { op: 'action.set', componentId: 'clickable-card', kind: 'setVariant', targetId: 'toggle-root', variantId: 'missing' }
  ]), /变体无效/);

  const html = renderPrototype(project, new Map());
  assert.match(html, /data-presentation="drawer"/);
  assert.match(html, /class="ws-card ws-clickable"/);
  assert.match(html, /class="ws-variant-layer" data-variant-layer="on"/);
  assert.match(html, /data-toast="已同步最新状态"/);
  assert.match(html, /:hover \{border-color:#245e4a;opacity:0\.92\}/);

  const inspected = inspectProject(project, { surfaceId: 'home', detail: 'objects' });
  assert.equal(inspected.links.length, 3);
  assert.equal(auditProject(project, { device: 'desktop' }).counts.warning, 0);
});

test('compose builds workbench product prototype with extracted nav/tabs, metrics, table, timeline, split, and drawer', () => {
  const base = blankProject('效能工作台');
  const brief = {
    theme: 'workbench',
    brand: '信使工作台',
    navigation: {
      mode: 'sidebar',
      items: [
        { label: '总览', targetId: 'home' },
        { label: '任务队列', targetId: 'tasks' }
      ]
    },
    screens: [
      {
        id: 'home',
        name: '总览',
        hero: {
          eyebrow: '本周节奏',
          title: '产品与研发协同看板',
          summary: '集中查看关键指标、里程碑与近期动态。',
          actions: [
            { text: '打开侧栏详情', action: { kind: 'openOverlay', targetId: 'task-drawer' } },
            { text: '保存快照', weight: 'secondary', action: { kind: 'showToast', targetId: null, message: '已保存当前看板快照', tone: 'success' } }
          ]
        },
        sections: [
          {
            kind: 'metrics',
            title: '核心指标',
            items: [
              { label: '本周交付', value: '18', delta: '+12%', tone: 'up' },
              { label: '待评审', value: '5', delta: '-2', tone: 'down' },
              { label: '线上稳定性', value: '99.9%', delta: '持平', tone: 'neutral' }
            ]
          },
          {
            kind: 'tabs',
            title: '视图切换',
            tabs: [
              {
                id: 'active', label: '进行中', summary: '当前正在推进的重点事项。',
                items: [{ title: '原型工坊 v0.5', body: '补齐交互表达与主题系统' }, { title: '离线导出校验', body: '验证双端无溢出' }]
              },
              {
                id: 'done', label: '已完成', summary: '本周已通过验收的交付物。',
                items: [{ title: '自动布局引擎', body: '前后端共享 Flex 计算与审计' }]
              }
            ]
          },
          {
            kind: 'timeline',
            title: '最近动态',
            items: [
              { time: '10:30', title: '完成方案评审', body: '确认个人主题预设与抽屉交互', badge: '已确认' },
              { time: '14:00', title: '提交集成验证', body: '运行浏览器真渲染与离线包检查' }
            ]
          }
        ]
      },
      {
        id: 'tasks',
        name: '任务队列',
        hero: { title: '任务与工作区' },
        sections: [
          {
            kind: 'toolbar',
            searchPlaceholder: '搜索任务名称或负责人',
            filters: ['全部', '进行中', '高优'],
            actions: [{ text: '新建任务', action: { kind: 'openOverlay', targetId: 'task-drawer' } }]
          },
          {
            kind: 'table',
            title: '迭代清单',
            columns: ['任务', '负责人', '排期'],
            rows: [
              { cells: ['重构属性面板', '信使', '周四'], badge: '进行中', badgeTone: 'warning', action: { kind: 'openOverlay', targetId: 'task-drawer' } },
              { cells: ['补全 MCP 示例', 'Codex', '周五'], badge: '已完成', badgeTone: 'success' }
            ]
          },
          {
            kind: 'split',
            title: '评审笔记',
            ratio: '35-65',
            left: { title: '验收要点', items: [{ title: '桌面与手机双端', body: '侧栏在手机端自动收起为顶部导航' }] },
            right: { title: '补充记录', fields: [{ kind: 'text', label: '结论摘要', placeholder: '输入本次结论' }],
              actions: [{ text: '提交记录', action: { kind: 'showToast', targetId: null, message: '评审记录已提交', tone: 'success' } }] }
          }
        ]
      },
      {
        id: 'task-drawer',
        name: '任务详情',
        kind: 'overlay',
        presentation: 'drawer',
        hero: { title: '任务详情抽屉', summary: '支持查看并更新当前任务状态。' },
        sections: [{ kind: 'detail', title: '说明', body: '右侧抽屉可脱离网络在静态 HTML 中直接开关。' }]
      }
    ]
  };

  const composed = composePrototype(base, brief);
  const project = applyOperations(base, composed.operations);
  assertProject(project);

  // Extracted linked definitions: sidebar desktop, mobile nav, and interactive tabs.
  const defIds = project.definitions.map(d => d.id);
  assert.ok(defIds.includes('nav-sidebar-def'));
  assert.ok(defIds.includes('nav-mobile-def'));
  assert.ok(defIds.some(id => id.endsWith('-tabs-def')));

  const audit = auditProject(project, { device: 'both' });
  const warnings = audit.findings.filter(f => f.severity === 'warning');
  assert.deepEqual(warnings, []);

  // Generic card reflow fallback works even if card text layers were renamed.
  const cardsProject = applyOperations(blankProject(), [
    { op: 'surface.enablePhone', surfaceId: 'home' },
    { op: 'component.add', surfaceId: 'home', id: 'sec', kind: 'group', frame: frame(20, 20, 600, 200) },
    { op: 'component.add', surfaceId: 'home', id: 'c1', kind: 'group', parentId: 'sec', frame: frame(0, 0, 320, 120) },
    { op: 'component.add', surfaceId: 'home', id: 'c1-t', kind: 'text', parentId: 'c1', name: '自定义标题', text: '标题', frame: frame(10, 10, 280, 30) },
    { op: 'component.add', surfaceId: 'home', id: 'c1-b', kind: 'text', parentId: 'c1', name: '自定义正文', text: '正文内容说明', frame: frame(10, 48, 280, 40) }
  ]);
  const reflow = reflowPhoneFacts(cardsProject, { surfaceId: 'home', sectionId: 'sec' });
  assert.equal(reflow.reflow.cards, 1);
  assert.ok(reflow.operations.length >= 3);
});

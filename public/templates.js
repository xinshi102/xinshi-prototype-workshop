import { paletteFor } from './patterns.js';

export const PROJECT_TEMPLATES = Object.freeze([
  {
    id: 'blank',
    name: '空白自由画板',
    description: '白纸黑字的纯净起点，随时拖放组件绘制。',
    badge: '默认'
  },
  {
    id: 'workbench',
    name: '极简工作台',
    description: '含侧边导航、指标卡组、数据表格、Tabs 与详情抽屉。',
    badge: '桌面 2页+抽屉',
    brief: {
      theme: 'paper',
      brand: '信使工作台',
      navigation: {
        mode: 'sidebar',
        items: [
          { label: '总览看板', targetId: 'home', icon: 'home' },
          { label: '任务队列', targetId: 'tasks', icon: 'list' }
        ]
      },
      screens: [
        {
          id: 'home',
          name: '总览看板',
          hero: {
            eyebrow: 'WORKBENCH · OVERVIEW',
            title: '项目概览与核心指标',
            summary: '白纸铅字高对比排版，支持桌面与手机双向微调。',
            actions: [
              { text: '打开详情抽屉', action: { kind: 'openOverlay', targetId: 'detailDrawer' }, weight: 'primary' },
              { text: '任务队列', action: { kind: 'navigate', targetId: 'tasks' }, weight: 'secondary' }
            ]
          },
          sections: [
            {
              kind: 'metrics',
              title: '本周运行概览',
              items: [
                { label: '进行中需求', value: '18', delta: '+4', tone: 'up' },
                { label: '待评审原型', value: '5', delta: '稳定', tone: 'neutral' },
                { label: '组件复用率', value: '88%', delta: '+9%', tone: 'up' }
              ]
            },
            {
              kind: 'tabs',
              title: '视图切换',
              tabs: [
                {
                  id: 'tab-active',
                  label: '活跃任务',
                  summary: '当前迭代重点推进事项。',
                  items: [
                    { title: '原型资源库厚实度升级', body: '85+ 图标、23 套白纸铅字区块与跨项目常备库' },
                    { title: '全局流程鸟瞰图', body: '一览所有页面与弹层的跳转连线结构' }
                  ]
                },
                {
                  id: 'tab-review',
                  label: '待验收项',
                  summary: '待交互复查与批注确认的功能。',
                  items: [
                    { title: '热点闪烁提醒', body: '预览空白处点击高亮所有可交互触发器' }
                  ]
                }
              ]
            }
          ]
        },
        {
          id: 'tasks',
          name: '任务队列',
          hero: { title: '任务队列', summary: '筛选与状态管理列表。' },
          sections: [
            { kind: 'toolbar', title: '筛选', searchPlaceholder: '搜索任务标题...', filters: ['全部', '进行中', '已完成'] },
            {
              kind: 'table',
              title: '迭代清单',
              columns: ['任务名称', '负责人', '优先级'],
              rows: [
                { cells: ['框选与空格平移', '系统画布', 'P0'], badge: '进行中', badgeTone: 'neutral', action: { kind: 'openOverlay', targetId: 'detailDrawer' } },
                { cells: ['Design Tokens 调色预设', '设计器', 'P1'], badge: '已完成', badgeTone: 'success' }
              ]
            }
          ]
        },
        {
          id: 'detailDrawer',
          name: '详情抽屉',
          kind: 'overlay',
          presentation: 'drawer',
          hero: {
            eyebrow: 'DETAIL DRAWER',
            title: '需求详情面板',
            summary: '右侧滑出抽屉展示完整上下文与操作确认。',
            actions: [
              { text: '完成确认', action: { kind: 'closeOverlay', targetId: null }, weight: 'primary' }
            ]
          }
        }
      ]
    }
  },
  {
    id: 'mobile',
    name: '移动端 App',
    description: '顶部标题栏 + 卡片列表 + 底部 TabBar 与底部抽屉。',
    badge: '移动 2页+Sheet',
    brief: {
      theme: 'paper',
      brand: '随行笔记',
      navigation: {
        mode: 'tabbar',
        items: [
          { label: '首页', targetId: 'home', icon: 'home' },
          { label: '清单', targetId: 'list', icon: 'bookmark' }
        ]
      },
      screens: [
        {
          id: 'home',
          name: '首页',
          hero: {
            eyebrow: 'TODAY',
            title: '今日聚焦',
            summary: '轻盈专注的白纸界面骨架，直接点选微调文字和跳转。',
            actions: [
              { text: '快速记一笔', action: { kind: 'openOverlay', targetId: 'quickSheet' }, weight: 'primary' }
            ]
          },
          sections: [
            {
              kind: 'cards',
              title: '最近条目',
              cards: [
                { eyebrow: '构思', title: '工作台视觉改版笔记', body: '去除杂色干扰，保留白纸与铅字留白。', action: { kind: 'navigate', targetId: 'list' } },
                { eyebrow: '待办', title: '整理常用跨项目组件', body: '抽成个人常备库随用随插。', action: { kind: 'openOverlay', targetId: 'quickSheet' } }
              ]
            }
          ]
        },
        {
          id: 'list',
          name: '清单',
          hero: { title: '全部清单', summary: '按状态分组浏览记录。' },
          sections: [
            {
              kind: 'timeline',
              title: '变更记录',
              items: [
                { time: '14:00', title: '完成方案确认', body: '进入实现阶段', badge: '已确认' },
                { time: '10:30', title: '补充批注说明', body: '标明交互边界条件', badge: '待核对' }
              ]
            }
          ]
        },
        {
          id: 'quickSheet',
          name: '快速记录',
          kind: 'overlay',
          presentation: 'sheet',
          hero: { title: '新增记录', summary: '输入标题并保存。' },
          sections: [
            {
              kind: 'form',
              title: '内容',
              fields: [
                { kind: 'text', label: '标题', placeholder: '输入一条灵感...' },
                { kind: 'check', label: '置顶到今日聚焦', checked: true }
              ],
              actions: [{ text: '保存关闭', action: { kind: 'closeOverlay', targetId: null }, weight: 'primary' }]
            }
          ]
        }
      ]
    }
  },
  {
    id: 'landing',
    name: '产品落地页',
    description: '顶部导航 + 大标题首屏 + 核心特性 + 方案对照与预约弹窗。',
    badge: '展示页 2页+弹窗',
    brief: {
      theme: 'paper',
      brand: 'Graphite Studio',
      navigation: {
        mode: 'topbar',
        items: [
          { label: '产品概览', targetId: 'home', icon: 'compass' },
          { label: '功能细节', targetId: 'features', icon: 'layers' }
        ]
      },
      screens: [
        {
          id: 'home',
          name: '产品首页',
          hero: {
            eyebrow: 'PROTOTYPE WORKSHOP',
            title: '白纸黑字，让灵感直达可交互原型',
            summary: '没有花哨冗余装饰，专注信息结构、排版节奏与可交付原型。',
            actions: [
              { text: '立即预约体验', action: { kind: 'openOverlay', targetId: 'reserveModal' }, weight: 'primary' },
              { text: '查看功能细节', action: { kind: 'navigate', targetId: 'features' }, weight: 'secondary' }
            ]
          },
          sections: [
            {
              kind: 'cards',
              title: '核心优势',
              cards: [
                { eyebrow: '01 · 表达力', title: '原生自动布局与变体', body: '容器伸缩自适应，一套主组件衍生多种交互态。' },
                { eyebrow: '02 · 跨项目复用', title: '个人常备资产库', body: '沉淀自己的常用导航、表单和列表范式。' }
              ]
            }
          ]
        },
        {
          id: 'features',
          name: '功能细节',
          hero: { title: '双向同步与离线交付', summary: '手工精修与 AI 生成共享同一份结构化工程。' },
          sections: [
            {
              kind: 'split',
              title: '双栏说明',
              ratio: '50-50',
              left: {
                title: '手工画布体验',
                items: [
                  { title: '框选与平移', body: '空格抓手、Option 拖复制与智能参考线。' },
                  { title: 'Design Tokens', body: '一键套用纸笔中性色板与字号阶梯。' }
                ]
              },
              right: {
                title: '交付与协同',
                items: [
                  { title: '全局流程总览', body: '缩略画板连线一览无遗。' },
                  { title: '独立 HTML 导出', body: '带热点闪烁与批注开关的演示包。' }
                ]
              }
            }
          ]
        },
        {
          id: 'reserveModal',
          name: '预约弹窗',
          kind: 'overlay',
          presentation: 'modal',
          hero: { title: '预约产品演示', summary: '填写邮箱后我们会在工作日内联系你。' },
          sections: [
            {
              kind: 'form',
              title: '联系信息',
              fields: [{ kind: 'text', label: '工作邮箱', placeholder: 'name@company.com' }],
              actions: [{ text: '提交预约', action: { kind: 'closeOverlay', targetId: null }, weight: 'primary' }]
            }
          ]
        }
      ]
    }
  }
]);

export const PAGE_TEMPLATES = Object.freeze([
  {
    id: 'blank',
    name: '空白自由画板',
    description: '960 × 680 纯白自由画板',
    build(surfaceId) {
      return [{ op: 'surface.add', id: surfaceId, kind: 'page', name: '新页面' }];
    }
  },
  {
    id: 'dashboard',
    name: '数据看板页',
    description: '页头 + 指标卡组 + 数据列表框架',
    build(surfaceId, makeId) {
      const p = paletteFor(null);
      const wrapId = makeId();
      const headId = makeId();
      const cardRowId = makeId();
      return [
        { op: 'surface.add', id: surfaceId, kind: 'page', name: '数据看板', canvas: { width: 1080, height: 760, background: p.surface } },
        { op: 'component.add', surfaceId, id: headId, kind: 'text', variant: 'heading', text: '运营概览看板',
          frame: { x: 40, y: 32, width: 420, height: 48 }, style: { color: p.ink, 'font-size': '28px', 'font-weight': '700' } },
        { op: 'component.add', surfaceId, id: cardRowId, kind: 'group', name: '指标区',
          frame: { x: 40, y: 104, width: 1000, height: 112 },
          autoLayout: { direction: 'row', gap: 14, paddingX: 0, paddingY: 0, align: 'stretch', justify: 'start', wrap: true },
          style: { 'background-color': 'transparent' } },
        ...['总访问量', '活跃转化', '平均停留'].map(label => ({
          op: 'component.add', surfaceId, id: makeId(), parentId: cardRowId, kind: 'card',
          text: `${label}\n--`, layoutGrow: true, frame: { x: 0, y: 0, width: 320, height: 112 },
          style: { 'background-color': p.subtle, color: p.ink, 'border-width': '1px', 'border-style': 'solid', 'border-color': p.line, 'border-radius': '12px' }
        })),
        { op: 'component.add', surfaceId, id: wrapId, kind: 'card', name: '明细区域',
          text: '明细列表区域\n从左侧区块插入表格或卡片', frame: { x: 40, y: 240, width: 1000, height: 420 },
          style: { 'background-color': p.surface, color: p.quiet, 'border-width': '1px', 'border-style': 'solid', 'border-color': p.line, 'border-radius': '14px' } }
      ];
    }
  },
  {
    id: 'listFilter',
    name: '列表筛选页',
    description: '标题 + 搜索筛选栏 + 数据列表骨架',
    build(surfaceId, makeId) {
      const p = paletteFor(null);
      const barId = makeId();
      return [
        { op: 'surface.add', id: surfaceId, kind: 'page', name: '列表筛选页', canvas: { width: 1040, height: 760, background: p.surface } },
        { op: 'component.add', surfaceId, id: makeId(), kind: 'text', variant: 'heading', text: '条目列表',
          frame: { x: 40, y: 32, width: 320, height: 46 }, style: { color: p.ink, 'font-size': '26px', 'font-weight': '700' } },
        { op: 'component.add', surfaceId, id: barId, kind: 'group', name: '搜索栏',
          frame: { x: 40, y: 96, width: 960, height: 56 },
          autoLayout: { direction: 'row', gap: 10, paddingX: 10, paddingY: 8, align: 'center', justify: 'between', wrap: false },
          style: { 'background-color': p.subtle, 'border-width': '1px', 'border-style': 'solid', 'border-color': p.line, 'border-radius': '10px' } },
        { op: 'component.add', surfaceId, id: makeId(), parentId: barId, kind: 'input', placeholder: '输入关键词筛选...',
          frame: { x: 0, y: 0, width: 320, height: 38 }, style: { 'background-color': p.surface, 'border-color': p.inputLine } },
        { op: 'component.add', surfaceId, id: makeId(), parentId: barId, kind: 'button', text: '新建记录',
          frame: { x: 0, y: 0, width: 104, height: 38 } },
        { op: 'component.add', surfaceId, id: makeId(), kind: 'card', text: '第一条记录\n点击右侧设计面板可替换为结构化行或表格',
          frame: { x: 40, y: 172, width: 960, height: 96 },
          style: { 'background-color': p.surface, color: p.ink, 'border-width': '1px', 'border-style': 'solid', 'border-color': p.line, 'border-radius': '12px' } }
      ];
    }
  },
  {
    id: 'settingsForm',
    name: '表单设置页',
    description: '居中设置卡片 + 输入框与确认保存',
    build(surfaceId, makeId) {
      const p = paletteFor(null);
      const cardId = makeId();
      return [
        { op: 'surface.add', id: surfaceId, kind: 'page', name: '系统设置', canvas: { width: 960, height: 720, background: p.surface } },
        { op: 'component.add', surfaceId, id: cardId, kind: 'group', name: '设置表单卡',
          frame: { x: 180, y: 64, width: 600, height: 420 },
          autoLayout: { direction: 'column', gap: 14, paddingX: 24, paddingY: 24, align: 'stretch', justify: 'start', wrap: false },
          style: { 'background-color': p.surface, 'border-width': '1px', 'border-style': 'solid', 'border-color': p.line, 'border-radius': '14px' } },
        { op: 'component.add', surfaceId, id: makeId(), parentId: cardId, kind: 'text', text: '工作区配置',
          frame: { x: 0, y: 0, width: 300, height: 32 }, style: { color: p.ink, 'font-size': '20px', 'font-weight': '700' } },
        { op: 'component.add', surfaceId, id: makeId(), parentId: cardId, kind: 'input', placeholder: '显示名称',
          frame: { x: 0, y: 0, width: 552, height: 42 } },
        { op: 'component.add', surfaceId, id: makeId(), parentId: cardId, kind: 'check', text: '允许团队成员查看实时批注', checked: true,
          frame: { x: 0, y: 0, width: 320, height: 28 }, style: { color: p.ink } },
        { op: 'component.add', surfaceId, id: makeId(), parentId: cardId, kind: 'button', text: '保存配置',
          frame: { x: 0, y: 0, width: 120, height: 40 } }
      ];
    }
  },
  {
    id: 'heroLanding',
    name: '产品首屏页',
    description: '居中大标题 + 副文案 + 双行动按钮',
    build(surfaceId, makeId) {
      const p = paletteFor(null);
      const wrapId = makeId();
      const ctaId = makeId();
      return [
        { op: 'surface.add', id: surfaceId, kind: 'page', name: '产品介绍', canvas: { width: 1200, height: 760, background: p.surface } },
        { op: 'component.add', surfaceId, id: wrapId, kind: 'group', name: 'Hero 区域',
          frame: { x: 200, y: 120, width: 800, height: 320 },
          autoLayout: { direction: 'column', gap: 18, paddingX: 20, paddingY: 20, align: 'center', justify: 'center', wrap: false },
          style: { 'background-color': 'transparent' } },
        { op: 'component.add', surfaceId, id: makeId(), parentId: wrapId, kind: 'text', variant: 'heading', text: '以白纸与铅字的克制，构建清晰的产品结构',
          frame: { x: 0, y: 0, width: 720, height: 96 }, style: { color: p.ink, 'font-size': '38px', 'font-weight': '750', 'text-align': 'center', 'line-height': '1.22' } },
        { op: 'component.add', surfaceId, id: makeId(), parentId: wrapId, kind: 'text', text: '聚焦核心交互、文案逻辑与页面流转，让团队评审直奔重点。',
          frame: { x: 0, y: 0, width: 560, height: 48 }, style: { color: p.quiet, 'font-size': '16px', 'text-align': 'center' } },
        { op: 'component.add', surfaceId, id: ctaId, parentId: wrapId, kind: 'group', name: '行动按钮',
          frame: { x: 0, y: 0, width: 268, height: 44 },
          autoLayout: { direction: 'row', gap: 12, paddingX: 0, paddingY: 0, align: 'center', justify: 'center', wrap: false },
          style: { 'background-color': 'transparent' } },
        { op: 'component.add', surfaceId, id: makeId(), parentId: ctaId, kind: 'button', text: '立即体验', frame: { x: 0, y: 0, width: 124, height: 42 } },
        { op: 'component.add', surfaceId, id: makeId(), parentId: ctaId, kind: 'button', text: '了解更多',
          frame: { x: 0, y: 0, width: 124, height: 42 }, style: { 'background-color': p.surface, 'border-color': p.line, color: p.ink } }
      ];
    }
  },
  {
    id: 'mobileHome',
    name: '移动端页面 (390)',
    description: '390 × 844 手机画板骨架含内容卡片与按钮',
    build(surfaceId, makeId) {
      const p = paletteFor(null);
      return [
        { op: 'surface.add', id: surfaceId, kind: 'page', name: '移动页面', canvas: { width: 390, height: 844, background: p.surface } },
        { op: 'component.add', surfaceId, id: makeId(), kind: 'text', variant: 'heading', text: '移动页标题',
          frame: { x: 20, y: 36, width: 350, height: 40 }, style: { color: p.ink, 'font-size': '24px', 'font-weight': '700' } },
        { op: 'component.add', surfaceId, id: makeId(), kind: 'card', text: '主信息卡片\n适配 390 px 移动端宽度',
          frame: { x: 20, y: 96, width: 350, height: 140 },
          style: { 'background-color': p.subtle, color: p.ink, 'border-width': '1px', 'border-style': 'solid', 'border-color': p.line, 'border-radius': '14px' } },
        { op: 'component.add', surfaceId, id: makeId(), kind: 'button', text: '主要操作',
          frame: { x: 20, y: 760, width: 350, height: 46 } }
      ];
    }
  }
]);

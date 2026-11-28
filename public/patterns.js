const frame = (x, y, width, height) => ({ x, y, width, height });

function isDarkHex(color) {
  if (typeof color !== 'string') return false;
  const hex = color.trim();
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex);
  if (!match) return false;
  const raw = match[1].length === 3 ? [...match[1]].map(c => c + c).join('') : match[1];
  const r = Number.parseInt(raw.slice(0, 2), 16);
  const g = Number.parseInt(raw.slice(2, 4), 16);
  const b = Number.parseInt(raw.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.45;
}

export function paletteFor(surface) {
  const darkBg = isDarkHex(surface?.canvas?.background);
  if (darkBg) {
    return {
      surface: '#141417',
      subtle: '#1c1c20',
      ink: '#f4f4f5',
      quiet: '#a1a1aa',
      line: '#27272a',
      accent: '#f4f4f5',
      onAccent: '#09090b',
      mild: '#27272a',
      inputLine: '#3f3f46',
      shadow: '0px 12px 32px 0px rgba(0,0,0,0.45)'
    };
  }
  return {
    surface: '#ffffff',
    subtle: '#fafafa',
    ink: '#111111',
    quiet: '#666666',
    line: '#e4e4e7',
    accent: '#18181b',
    onAccent: '#ffffff',
    mild: '#f4f4f5',
    inputLine: '#d4d4d8',
    shadow: '0px 10px 28px 0px rgba(9,9,11,0.08)'
  };
}

const textNode = (p, label, x, y, width, height, style = {}, extra = {}) => ({
  kind: 'text', text: label, frame: frame(x, y, width, height), style: { color: p.ink, ...style }, ...extra
});
const inputNode = (p, placeholder, x, y, width) => ({
  kind: 'input', placeholder, name: placeholder, frame: frame(x, y, width, 40),
  style: { 'background-color': p.surface, color: p.ink, 'border-color': p.inputLine, 'border-width': '1px', 'border-style': 'solid', 'border-radius': '8px' }
});
const buttonNode = (p, label, x, y, width, style = {}, close = false, extra = {}) => ({
  kind: 'button', text: label, frame: frame(x, y, width, 40),
  style: { 'background-color': p.accent, color: p.onAccent, 'border-color': p.accent, 'border-width': '1px', 'border-style': 'solid', 'border-radius': '8px', 'font-weight': '600', ...style },
  close, ...extra
});
const boxStyle = p => ({
  'background-color': p.surface,
  'border-radius': '14px',
  'border-width': '1px',
  'border-color': p.line,
  'border-style': 'solid'
});

export const PATTERN_CATEGORIES = Object.freeze(['全部', '导航与结构', '数据与展示', '表单与输入', '反馈与弹层', '移动端']);

export const UI_PATTERNS = Object.freeze({
  topNav: {
    label: '顶部导航栏', category: '导航与结构', preview: 'topNav', width: 960, height: 60,
    autoLayout: { direction: 'row', gap: 16, paddingX: 20, paddingY: 10, align: 'center', justify: 'between', wrap: false },
    style: p => ({ 'background-color': p.surface, 'border-width': '1px', 'border-style': 'solid', 'border-color': p.line, 'border-radius': '10px' }),
    build: p => [
      textNode(p, 'Workspace', 0, 0, 120, 26, { 'font-size': '16px', 'font-weight': '700' }),
      { kind: 'group', name: '导航菜单', frame: frame(0, 0, 320, 34),
        autoLayout: { direction: 'row', gap: 8, paddingX: 0, paddingY: 0, align: 'center', justify: 'start', wrap: false },
        style: { 'background-color': 'transparent' },
        children: [
          buttonNode(p, '概览', 0, 0, 74, { 'background-color': p.mild, 'border-color': 'transparent', color: p.ink, 'font-size': '13px' }, false, { frame: frame(0, 0, 74, 34) }),
          buttonNode(p, '项目', 0, 0, 74, { 'background-color': 'transparent', 'border-color': 'transparent', color: p.quiet, 'font-size': '13px' }, false, { frame: frame(0, 0, 74, 34) }),
          buttonNode(p, '团队', 0, 0, 74, { 'background-color': 'transparent', 'border-color': 'transparent', color: p.quiet, 'font-size': '13px' }, false, { frame: frame(0, 0, 74, 34) })
        ]
      },
      buttonNode(p, '新建项目', 0, 0, 98, { 'font-size': '13px' }, false, { frame: frame(0, 0, 98, 34) })
    ]
  },
  sideNav: {
    label: '侧边导航栏', category: '导航与结构', preview: 'sideNav', width: 224, height: 420,
    autoLayout: { direction: 'column', gap: 6, paddingX: 14, paddingY: 16, align: 'stretch', justify: 'start', wrap: false },
    style: p => boxStyle(p),
    build: p => [
      textNode(p, '工作台导航', 0, 0, 190, 28, { 'font-size': '15px', 'font-weight': '700' }),
      buttonNode(p, '总览看板', 0, 0, 196, { 'background-color': p.mild, 'border-color': 'transparent', color: p.ink, 'text-align': 'left', 'font-size': '13px' }, false, { frame: frame(0, 0, 196, 36) }),
      buttonNode(p, '任务队列', 0, 0, 196, { 'background-color': 'transparent', 'border-color': 'transparent', color: p.quiet, 'text-align': 'left', 'font-size': '13px' }, false, { frame: frame(0, 0, 196, 36) }),
      buttonNode(p, '组件资产', 0, 0, 196, { 'background-color': 'transparent', 'border-color': 'transparent', color: p.quiet, 'text-align': 'left', 'font-size': '13px' }, false, { frame: frame(0, 0, 196, 36) }),
      buttonNode(p, '系统设置', 0, 0, 196, { 'background-color': 'transparent', 'border-color': 'transparent', color: p.quiet, 'text-align': 'left', 'font-size': '13px' }, false, { frame: frame(0, 0, 196, 36) })
    ]
  },
  pageHeader: {
    label: '页头与面包屑', category: '导航与结构', preview: 'pageHeader', width: 760, height: 84,
    autoLayout: { direction: 'row', gap: 12, paddingX: 16, paddingY: 14, align: 'center', justify: 'between', wrap: true },
    style: p => boxStyle(p),
    build: p => [
      { kind: 'group', name: '页头标题', frame: frame(0, 0, 420, 52), layoutGrow: true,
        autoLayout: { direction: 'column', gap: 4, paddingX: 0, paddingY: 0, align: 'start', justify: 'start', wrap: false },
        style: { 'background-color': 'transparent' },
        children: [
          textNode(p, '项目 / 迭代管理 / 需求列表', 0, 0, 260, 18, { 'font-size': '11.5px', color: p.quiet }),
          textNode(p, 'Q4 版本发布看板', 0, 0, 320, 28, { 'font-size': '20px', 'font-weight': '700' })
        ]
      },
      { kind: 'group', name: '页头操作', frame: frame(0, 0, 196, 36),
        autoLayout: { direction: 'row', gap: 8, paddingX: 0, paddingY: 0, align: 'center', justify: 'end', wrap: false },
        style: { 'background-color': 'transparent' },
        children: [
          buttonNode(p, '导出', 0, 0, 74, { 'background-color': p.surface, 'border-color': p.line, color: p.ink, 'font-size': '12.5px' }, false, { frame: frame(0, 0, 74, 34) }),
          buttonNode(p, '新增需求', 0, 0, 98, { 'font-size': '12.5px' }, false, { frame: frame(0, 0, 98, 34) })
        ]
      }
    ]
  },
  tabBar: {
    label: '标签切换条', category: '导航与结构', preview: 'tabBar', width: 460, height: 48,
    autoLayout: { direction: 'row', gap: 4, paddingX: 4, paddingY: 4, align: 'center', justify: 'start', wrap: false },
    style: p => ({ 'background-color': p.mild, 'border-radius': '10px', 'border-width': '1px', 'border-style': 'solid', 'border-color': p.line }),
    build: p => [
      buttonNode(p, '全部动态', 0, 0, 108, { 'background-color': p.surface, 'border-color': p.line, color: p.ink, 'border-radius': '7px', 'font-size': '13px' }, false, { frame: frame(0, 0, 108, 38), layoutGrow: true }),
      buttonNode(p, '我负责的', 0, 0, 108, { 'background-color': 'transparent', 'border-color': 'transparent', color: p.quiet, 'border-radius': '7px', 'font-size': '13px' }, false, { frame: frame(0, 0, 108, 38), layoutGrow: true }),
      buttonNode(p, '待评审', 0, 0, 108, { 'background-color': 'transparent', 'border-color': 'transparent', color: p.quiet, 'border-radius': '7px', 'font-size': '13px' }, false, { frame: frame(0, 0, 108, 38), layoutGrow: true }),
      buttonNode(p, '已归档', 0, 0, 108, { 'background-color': 'transparent', 'border-color': 'transparent', color: p.quiet, 'border-radius': '7px', 'font-size': '13px' }, false, { frame: frame(0, 0, 108, 38), layoutGrow: true })
    ]
  },
  divider: {
    label: '分隔线区域', category: '导航与结构', preview: 'divider', width: 560, height: 24,
    autoLayout: { direction: 'row', gap: 12, paddingX: 0, paddingY: 4, align: 'center', justify: 'start', wrap: false },
    style: { 'background-color': 'transparent' },
    build: p => [
      { kind: 'shape', name: '左分隔线', frame: frame(0, 0, 220, 1), layoutGrow: true, style: { 'background-color': p.line } },
      textNode(p, '以下为高级选项', 0, 0, 104, 18, { 'font-size': '11.5px', color: p.quiet, 'text-align': 'center' }),
      { kind: 'shape', name: '右分隔线', frame: frame(0, 0, 220, 1), layoutGrow: true, style: { 'background-color': p.line } }
    ]
  },
  metricsRow: {
    label: '指标卡组', category: '数据与展示', preview: 'metrics', width: 640, height: 112,
    autoLayout: { direction: 'row', gap: 12, paddingX: 0, paddingY: 0, align: 'stretch', justify: 'start', wrap: true },
    style: { 'background-color': 'transparent' },
    build: p => [
      ['本周完成', '24', '+18%'],
      ['进行中', '7', '正常'],
      ['复用率', '86%', '+6%']
    ].map(([k, v, delta]) => ({
      kind: 'group', name: k, frame: frame(0, 0, 204, 112), layoutGrow: true,
      autoLayout: { direction: 'column', gap: 6, paddingX: 16, paddingY: 14, align: 'start', justify: 'start', wrap: false },
      style: boxStyle(p),
      children: [
        textNode(p, k, 0, 0, 140, 20, { 'font-size': '12px', color: p.quiet, 'font-weight': '600' }),
        textNode(p, v, 0, 0, 140, 34, { 'font-size': '26px', 'font-weight': '720', 'line-height': '1.2' }),
        textNode(p, delta, 0, 0, 62, 22, { 'font-size': '11.5px', color: p.ink, 'background-color': p.mild, 'border-radius': '999px',
          'font-weight': '620', 'text-align': 'center', 'padding-top': '2px', 'padding-bottom': '2px' })
      ]
    }))
  },
  filterBar: {
    label: '筛选工具栏', category: '数据与展示', preview: 'toolbar', width: 680, height: 58,
    autoLayout: { direction: 'row', gap: 10, paddingX: 12, paddingY: 9, align: 'center', justify: 'between', wrap: true },
    style: p => ({ ...boxStyle(p), 'border-radius': '12px' }),
    build: p => [
      { ...inputNode(p, '搜索关键词...', 0, 0, 220), frame: frame(0, 0, 220, 36) },
      buttonNode(p, '全部', 0, 0, 68, { 'background-color': p.mild, 'border-color': p.accent, color: p.ink, 'font-size': '12.5px', 'border-radius': '999px' }, false, { frame: frame(0, 0, 68, 32) }),
      buttonNode(p, '进行中', 0, 0, 76, { 'background-color': p.subtle, 'border-color': p.line, color: p.quiet, 'font-size': '12.5px', 'border-radius': '999px' }, false, { frame: frame(0, 0, 76, 32) }),
      buttonNode(p, '新建条目', 0, 0, 102, { 'font-size': '12.5px' }, false, { frame: frame(0, 0, 102, 34) })
    ]
  },
  dataRow: {
    label: '数据列表卡', category: '数据与展示', preview: 'list', width: 560, height: 156,
    autoLayout: { direction: 'column', gap: 8, paddingX: 14, paddingY: 14, align: 'stretch', justify: 'start', wrap: false },
    style: p => boxStyle(p),
    build: p => [
      ['接口联调与验收', '负责人：信使 · 今日截止', '进行中'],
      ['补全交互说明文档', '负责人：协作助手 · 周五', '待评审']
    ].map(([itemTitle, sub, badge]) => ({
      kind: 'group', name: itemTitle, frame: frame(0, 0, 530, 58),
      autoLayout: { direction: 'row', gap: 10, paddingX: 12, paddingY: 10, align: 'center', justify: 'between', wrap: false },
      hoverStyle: { 'background-color': p.mild, 'border-color': p.accent },
      style: { 'background-color': p.subtle, 'border-radius': '10px', 'border-width': '1px', 'border-color': p.line, 'border-style': 'solid' },
      children: [
        textNode(p, itemTitle + '\n' + sub, 0, 0, 380, 38, { 'font-size': '13px', 'line-height': '1.45' }, { layoutGrow: true }),
        textNode(p, badge, 0, 0, 68, 24, { 'font-size': '11.5px', color: p.ink, 'background-color': p.mild, 'border-radius': '999px',
          'font-weight': '600', 'text-align': 'center', 'padding-top': '3px', 'padding-bottom': '3px' })
      ]
    }))
  },
  dataTable: {
    label: '标准数据表格', category: '数据与展示', preview: 'table', width: 680, height: 220,
    autoLayout: { direction: 'column', gap: 0, paddingX: 0, paddingY: 0, align: 'stretch', justify: 'start', wrap: false },
    style: p => ({ ...boxStyle(p), overflow: 'hidden' }),
    build: p => [
      { kind: 'group', name: '表头', frame: frame(0, 0, 680, 42),
        autoLayout: { direction: 'row', gap: 12, paddingX: 16, paddingY: 10, align: 'center', justify: 'between', wrap: false },
        style: { 'background-color': p.subtle, 'border-width': '1px', 'border-style': 'solid', 'border-color': p.line },
        children: [
          textNode(p, '名称', 0, 0, 220, 20, { 'font-size': '12px', color: p.quiet, 'font-weight': '650' }, { layoutGrow: true }),
          textNode(p, '负责人', 0, 0, 120, 20, { 'font-size': '12px', color: p.quiet, 'font-weight': '650' }),
          textNode(p, '状态', 0, 0, 90, 20, { 'font-size': '12px', color: p.quiet, 'font-weight': '650' })
        ]
      },
      ...[['设计规范体系', '林木', '已上线'], ['登录与权限中心', '信使', '评审中'], ['导出离线压缩包', '小夏', '待排期']].map(([n, owner, st]) => ({
        kind: 'group', name: n, frame: frame(0, 0, 680, 56),
        autoLayout: { direction: 'row', gap: 12, paddingX: 16, paddingY: 12, align: 'center', justify: 'between', wrap: false },
        style: { 'background-color': p.surface },
        children: [
          textNode(p, n, 0, 0, 220, 22, { 'font-size': '13px', 'font-weight': '560' }, { layoutGrow: true }),
          textNode(p, owner, 0, 0, 120, 22, { 'font-size': '12.5px', color: p.quiet }),
          textNode(p, st, 0, 0, 90, 24, { 'font-size': '11.5px', color: p.ink, 'background-color': p.mild, 'border-radius': '999px', 'text-align': 'center', 'padding-top': '3px' })
        ]
      }))
    ]
  },
  cards: {
    label: '内容列表', category: '数据与展示', preview: 'cards', width: 440, height: 320,
    autoLayout: { direction: 'column', gap: 10, paddingX: 20, paddingY: 18, align: 'stretch', justify: 'start', wrap: false },
    style: p => ({ ...boxStyle(p), 'box-shadow': p.shadow }),
    build: p => [
      textNode(p, '我的收藏', 0, 0, 380, 32, { 'font-size': '22px', 'font-weight': '700' }),
      { ...inputNode(p, '搜索收藏', 0, 0, 400), frame: frame(0, 0, 400, 38) },
      { kind: 'card', text: '灵感收纳\n整理周末记录与素材', frame: frame(0, 0, 400, 76), style: {
        'background-color': p.mild, 'border-color': p.line, color: p.ink, 'border-radius': '10px', 'padding-top': '11px', 'padding-left': '14px'
      } },
      { kind: 'card', text: '待办清单\n查看下一步行动', frame: frame(0, 0, 400, 76), style: {
        'background-color': p.subtle, 'border-color': p.line, color: p.ink, 'border-radius': '10px', 'padding-top': '11px', 'padding-left': '14px'
      } }
    ]
  },
  timeline: {
    label: '动态时间线', category: '数据与展示', preview: 'timeline', width: 460, height: 224,
    autoLayout: { direction: 'column', gap: 10, paddingX: 16, paddingY: 16, align: 'stretch', justify: 'start', wrap: false },
    style: p => boxStyle(p),
    build: p => [
      textNode(p, '最新动态', 0, 0, 200, 24, { 'font-size': '15px', 'font-weight': '700' }),
      ...[['今天 14:20', '完成首页白纸主题改版'], ['今天 10:05', '更新组件库跨项目持久化方案'], ['昨天 18:30', '新增 80+ 矢量业务图标']].map(([t, desc]) => ({
        kind: 'group', name: desc, frame: frame(0, 0, 428, 46),
        autoLayout: { direction: 'row', gap: 10, paddingX: 10, paddingY: 8, align: 'center', justify: 'start', wrap: false },
        style: { 'background-color': p.subtle, 'border-radius': '8px', 'border-width': '1px', 'border-style': 'solid', 'border-color': p.line },
        children: [
          textNode(p, t, 0, 0, 86, 20, { 'font-size': '11.5px', color: p.quiet }),
          textNode(p, desc, 0, 0, 280, 20, { 'font-size': '12.5px', 'font-weight': '540' }, { layoutGrow: true })
        ]
      }))
    ]
  },
  profileCard: {
    label: '用户信息卡', category: '数据与展示', preview: 'profile', width: 340, height: 112,
    autoLayout: { direction: 'row', gap: 14, paddingX: 16, paddingY: 16, align: 'center', justify: 'start', wrap: false },
    style: p => boxStyle(p),
    build: p => [
      { kind: 'shape', name: '头像', shape: 'ellipse', frame: frame(0, 0, 52, 52), style: { 'background-color': p.mild, 'border-width': '1px', 'border-style': 'solid', 'border-color': p.line } },
      { kind: 'group', name: '资料', frame: frame(0, 0, 160, 48), layoutGrow: true,
        autoLayout: { direction: 'column', gap: 4, paddingX: 0, paddingY: 0, align: 'start', justify: 'start', wrap: false },
        style: { 'background-color': 'transparent' },
        children: [
          textNode(p, '信使设计师', 0, 0, 160, 22, { 'font-size': '14.5px', 'font-weight': '700' }),
          textNode(p, '产品架构与交互体验', 0, 0, 160, 20, { 'font-size': '12px', color: p.quiet })
        ]
      },
      buttonNode(p, '编辑', 0, 0, 62, { 'background-color': p.subtle, 'border-color': p.line, color: p.ink, 'font-size': '12px' }, false, { frame: frame(0, 0, 62, 32) })
    ]
  },
  pricingRow: {
    label: '方案对比卡', category: '数据与展示', preview: 'pricing', width: 640, height: 224,
    autoLayout: { direction: 'row', gap: 14, paddingX: 0, paddingY: 0, align: 'stretch', justify: 'start', wrap: true },
    style: { 'background-color': 'transparent' },
    build: p => [
      { name: '基础版', price: '¥0 / 月', desc: '个人原型设计与本地离线导出', primary: false },
      { name: '专业协作版', price: '¥98 / 月', desc: '跨项目组件库、流程总览与团队批注', primary: true }
    ].map(plan => ({
      kind: 'group', name: plan.name, frame: frame(0, 0, 310, 220), layoutGrow: true,
      autoLayout: { direction: 'column', gap: 10, paddingX: 20, paddingY: 20, align: 'stretch', justify: 'between', wrap: false },
      style: { ...boxStyle(p), ...(plan.primary ? { 'border-color': p.accent, 'border-width': '1.5px' } : {}) },
      children: [
        textNode(p, plan.name, 0, 0, 220, 24, { 'font-size': '15px', 'font-weight': '700' }),
        textNode(p, plan.price, 0, 0, 220, 36, { 'font-size': '26px', 'font-weight': '750' }),
        textNode(p, plan.desc, 0, 0, 260, 44, { 'font-size': '13px', color: p.quiet }),
        buttonNode(p, '选择此方案', 0, 0, 260, plan.primary ? {} : { 'background-color': p.subtle, 'border-color': p.line, color: p.ink }, false, { frame: frame(0, 0, 260, 38) })
      ]
    }))
  },
  signIn: {
    label: '登录表单', category: '表单与输入', preview: 'form', width: 380, height: 356,
    style: p => ({ ...boxStyle(p), 'border-radius': '16px', 'box-shadow': p.shadow }),
    build: p => [
      textNode(p, '登录', 24, 24, 332, 38, { 'font-size': '26px', 'font-weight': '700' }),
      textNode(p, '继续访问你的工作区。', 24, 68, 332, 26, { 'font-size': '13.5px', color: p.quiet }),
      textNode(p, '邮箱', 24, 112, 100, 22, { 'font-size': '13px', 'font-weight': '600' }),
      inputNode(p, 'you@example.com', 24, 140, 332),
      textNode(p, '访问密码', 24, 198, 100, 22, { 'font-size': '13px', 'font-weight': '600' }),
      inputNode(p, '输入密码', 24, 226, 332),
      buttonNode(p, '继续', 24, 288, 332)
    ]
  },
  settingsForm: {
    label: '设置表单块', category: '表单与输入', preview: 'settings', width: 520, height: 280,
    autoLayout: { direction: 'column', gap: 12, paddingX: 20, paddingY: 18, align: 'stretch', justify: 'start', wrap: false },
    style: p => boxStyle(p),
    build: p => [
      textNode(p, '基本设置', 0, 0, 200, 26, { 'font-size': '16px', 'font-weight': '700' }),
      textNode(p, '空间名称', 0, 0, 120, 20, { 'font-size': '12px', color: p.quiet, 'font-weight': '600' }),
      inputNode(p, '输入名称', 0, 0, 480),
      { kind: 'check', text: '保存后自动同步跨设备预览', checked: true, frame: frame(0, 0, 320, 28), style: { color: p.ink } },
      { kind: 'group', name: '表单动作', frame: frame(0, 0, 480, 38),
        autoLayout: { direction: 'row', gap: 8, paddingX: 0, paddingY: 0, align: 'center', justify: 'end', wrap: false },
        style: { 'background-color': 'transparent' },
        children: [
          buttonNode(p, '重置', 0, 0, 74, { 'background-color': p.subtle, 'border-color': p.line, color: p.ink }, false, { frame: frame(0, 0, 74, 36) }),
          buttonNode(p, '保存设置', 0, 0, 108, {}, false, { frame: frame(0, 0, 108, 36) })
        ]
      }
    ]
  },
  toggleRow: {
    label: '开关选项行', category: '表单与输入', preview: 'toggle', width: 460, height: 68,
    autoLayout: { direction: 'row', gap: 12, paddingX: 16, paddingY: 12, align: 'center', justify: 'between', wrap: false },
    style: p => boxStyle(p),
    build: p => [
      { kind: 'group', name: '选项说明', frame: frame(0, 0, 320, 40), layoutGrow: true,
        autoLayout: { direction: 'column', gap: 2, paddingX: 0, paddingY: 0, align: 'start', justify: 'start', wrap: false },
        style: { 'background-color': 'transparent' },
        children: [
          textNode(p, '启用自动保存快照', 0, 0, 260, 20, { 'font-size': '13.5px', 'font-weight': '600' }),
          textNode(p, '每次操作完成后写入本地版本历史', 0, 0, 280, 18, { 'font-size': '11.5px', color: p.quiet })
        ]
      },
      { kind: 'check', text: '开启', checked: true, frame: frame(0, 0, 68, 28), style: { color: p.ink } }
    ]
  },
  selectField: {
    label: '带标签输入组', category: '表单与输入', preview: 'field', width: 340, height: 74,
    autoLayout: { direction: 'column', gap: 6, paddingX: 0, paddingY: 0, align: 'stretch', justify: 'start', wrap: false },
    style: { 'background-color': 'transparent' },
    build: p => [
      textNode(p, '字段标题', 0, 0, 120, 20, { 'font-size': '12.5px', 'font-weight': '600' }),
      inputNode(p, '请选择或输入值...', 0, 0, 340)
    ]
  },
  tagGroup: {
    label: '标签胶囊组', category: '表单与输入', preview: 'tags', width: 380, height: 42,
    autoLayout: { direction: 'row', gap: 8, paddingX: 0, paddingY: 4, align: 'center', justify: 'start', wrap: true },
    style: { 'background-color': 'transparent' },
    build: p => [
      buttonNode(p, '设计系统', 0, 0, 82, { 'background-color': p.accent, color: p.onAccent, 'border-radius': '999px', 'font-size': '12px' }, false, { frame: frame(0, 0, 82, 30) }),
      buttonNode(p, '交互原型', 0, 0, 82, { 'background-color': p.mild, 'border-color': p.line, color: p.ink, 'border-radius': '999px', 'font-size': '12px' }, false, { frame: frame(0, 0, 82, 30) }),
      buttonNode(p, '移动端', 0, 0, 72, { 'background-color': p.mild, 'border-color': p.line, color: p.ink, 'border-radius': '999px', 'font-size': '12px' }, false, { frame: frame(0, 0, 72, 30) }),
      buttonNode(p, '+ 标签', 0, 0, 68, { 'background-color': 'transparent', 'border-color': p.inputLine, 'border-style': 'dashed', color: p.quiet, 'border-radius': '999px', 'font-size': '12px' }, false, { frame: frame(0, 0, 68, 30) })
    ]
  },
  confirmation: {
    label: '确认对话框', category: '反馈与弹层', preview: 'dialog', width: 366, height: 200,
    style: p => ({ ...boxStyle(p), 'border-radius': '16px', 'box-shadow': p.shadow }),
    build: p => [
      textNode(p, '保存更改？', 22, 20, 320, 36, { 'font-size': '22px', 'font-weight': '700' }),
      textNode(p, '保存后，你可以继续编辑这份原型。', 22, 66, 322, 46, { 'font-size': '13.5px', color: p.quiet }),
      buttonNode(p, '取消', 150, 134, 88, { 'background-color': p.subtle, 'border-color': p.line, color: p.ink }, true),
      buttonNode(p, '确定', 248, 134, 96, {}, true)
    ]
  },
  emptyState: {
    label: '空状态缺省页', category: '反馈与弹层', preview: 'empty', width: 420, height: 228,
    autoLayout: { direction: 'column', gap: 10, paddingX: 24, paddingY: 28, align: 'center', justify: 'center', wrap: false },
    style: p => boxStyle(p),
    build: p => [
      { kind: 'icon', iconKey: 'inbox', iconSize: 'lg', frame: frame(0, 0, 48, 48), style: { color: p.quiet } },
      textNode(p, '暂无待处理数据', 0, 0, 240, 26, { 'font-size': '16px', 'font-weight': '700', 'text-align': 'center' }),
      textNode(p, '创建一条新记录或导入工程包后，内容将显示在这里。', 0, 0, 340, 38, { 'font-size': '13px', color: p.quiet, 'text-align': 'center' }),
      buttonNode(p, '立即创建', 0, 0, 120, {}, false, { frame: frame(0, 0, 120, 38) })
    ]
  },
  drawerLayout: {
    label: '右侧详情抽屉', category: '反馈与弹层', preview: 'drawer', width: 400, height: 520,
    autoLayout: { direction: 'column', gap: 14, paddingX: 20, paddingY: 20, align: 'stretch', justify: 'between', wrap: false },
    style: p => ({ ...boxStyle(p), 'box-shadow': p.shadow }),
    build: p => [
      { kind: 'group', name: '抽屉头部', frame: frame(0, 0, 360, 34),
        autoLayout: { direction: 'row', gap: 8, paddingX: 0, paddingY: 0, align: 'center', justify: 'between', wrap: false },
        style: { 'background-color': 'transparent' },
        children: [
          textNode(p, '任务详情', 0, 0, 220, 28, { 'font-size': '17px', 'font-weight': '700' }),
          buttonNode(p, '关闭', 0, 0, 62, { 'background-color': p.subtle, 'border-color': p.line, color: p.ink, 'font-size': '12px' }, true, { frame: frame(0, 0, 62, 30) })
        ]
      },
      { kind: 'card', text: '摘要说明\n这里可以承载关联需求、交付物或审批意见。', frame: frame(0, 0, 360, 120), style: {
        'background-color': p.subtle, 'border-color': p.line, color: p.ink, 'border-radius': '10px', 'padding-top': '12px', 'padding-left': '14px'
      } },
      buttonNode(p, '确认提交', 0, 0, 360, {}, true, { frame: frame(0, 0, 360, 40) })
    ]
  },
  mobileHeader: {
    label: '移动顶部标题栏', category: '移动端', preview: 'mobileHeader', width: 390, height: 56,
    autoLayout: { direction: 'row', gap: 8, paddingX: 16, paddingY: 10, align: 'center', justify: 'between', wrap: false },
    style: p => ({ 'background-color': p.surface, 'border-width': '1px', 'border-style': 'solid', 'border-color': p.line }),
    build: p => [
      { kind: 'icon', iconKey: 'arrow-left', iconSize: 'sm', frame: frame(0, 0, 32, 32), style: { color: p.ink } },
      textNode(p, '页面标题', 0, 0, 160, 24, { 'font-size': '15px', 'font-weight': '650', 'text-align': 'center' }, { layoutGrow: true }),
      { kind: 'icon', iconKey: 'more-horizontal', iconSize: 'sm', frame: frame(0, 0, 32, 32), style: { color: p.ink } }
    ]
  },
  mobileTabBar: {
    label: '移动底部 TabBar', category: '移动端', preview: 'mobileTabBar', width: 390, height: 64,
    autoLayout: { direction: 'row', gap: 4, paddingX: 12, paddingY: 8, align: 'center', justify: 'between', wrap: false },
    style: p => ({ 'background-color': p.surface, 'border-width': '1px', 'border-style': 'solid', 'border-color': p.line }),
    build: p => [
      ['home', '首页', true],
      ['grid', '发现', false],
      ['bell', '消息', false],
      ['user', '我的', false]
    ].map(([iconKey, label, active]) => ({
      kind: 'group', name: label, frame: frame(0, 0, 84, 46), layoutGrow: true,
      autoLayout: { direction: 'column', gap: 2, paddingX: 4, paddingY: 2, align: 'center', justify: 'center', wrap: false },
      style: { 'background-color': 'transparent' },
      children: [
        { kind: 'icon', iconKey, iconSize: 'sm', frame: frame(0, 0, 24, 24), style: { color: active ? p.ink : p.quiet } },
        textNode(p, label, 0, 0, 64, 16, { 'font-size': '10.5px', color: active ? p.ink : p.quiet, 'text-align': 'center', 'font-weight': active ? '650' : '450' })
      ]
    }))
  }
});

export function patternThumbnail(preview) {
  const specs = {
    topNav: '<rect x="3" y="8" width="58" height="14" rx="2" stroke="currentColor" stroke-width="1.3"/><line x1="8" y1="15" x2="18" y2="15" stroke="currentColor" stroke-width="2"/><line x1="25" y1="15" x2="43" y2="15" stroke="currentColor" stroke-width="1.2" opacity=".5"/><rect x="47" y="12" width="10" height="6" rx="1.5" fill="currentColor"/>',
    sideNav: '<rect x="6" y="4" width="18" height="32" rx="2" stroke="currentColor" stroke-width="1.3"/><rect x="9" y="10" width="12" height="5" rx="1" fill="currentColor" opacity=".8"/><line x1="9" y1="19" x2="19" y2="19" stroke="currentColor" stroke-width="1.4" opacity=".45"/><line x1="9" y1="24" x2="19" y2="24" stroke="currentColor" stroke-width="1.4" opacity=".45"/><rect x="28" y="4" width="30" height="32" rx="2" stroke="currentColor" stroke-width="1" stroke-dasharray="2 2" opacity=".4"/>',
    pageHeader: '<line x1="6" y1="11" x2="26" y2="11" stroke="currentColor" stroke-width="1.2" opacity=".5"/><line x1="6" y1="18" x2="36" y2="18" stroke="currentColor" stroke-width="2.4"/><rect x="44" y="13" width="14" height="7" rx="1.5" fill="currentColor"/>',
    tabBar: '<rect x="5" y="13" width="54" height="14" rx="3" stroke="currentColor" stroke-width="1.2"/><rect x="8" y="15.5" width="14" height="9" rx="2" fill="currentColor"/><line x1="28" y1="20" x2="38" y2="20" stroke="currentColor" stroke-width="1.4" opacity=".5"/><line x1="44" y1="20" x2="54" y2="20" stroke="currentColor" stroke-width="1.4" opacity=".5"/>',
    divider: '<line x1="4" y1="20" x2="22" y2="20" stroke="currentColor" stroke-width="1.3"/><rect x="25" y="16" width="14" height="8" rx="1.5" stroke="currentColor" stroke-width="1.1"/><line x1="42" y1="20" x2="60" y2="20" stroke="currentColor" stroke-width="1.3"/>',
    metrics: '<rect x="4" y="10" width="17" height="20" rx="2" stroke="currentColor" stroke-width="1.3"/><rect x="23.5" y="10" width="17" height="20" rx="2" stroke="currentColor" stroke-width="1.3"/><rect x="43" y="10" width="17" height="20" rx="2" stroke="currentColor" stroke-width="1.3"/><line x1="7" y1="19" x2="15" y2="19" stroke="currentColor" stroke-width="2.2"/>',
    toolbar: '<rect x="4" y="13" width="56" height="14" rx="2" stroke="currentColor" stroke-width="1.2"/><rect x="8" y="16" width="20" height="8" rx="1.5" stroke="currentColor" stroke-width="1"/><rect x="31" y="16" width="10" height="8" rx="4" fill="currentColor" opacity=".2"/><rect x="44" y="16" width="12" height="8" rx="1.5" fill="currentColor"/>',
    list: '<rect x="6" y="7" width="52" height="11" rx="2" stroke="currentColor" stroke-width="1.2"/><rect x="6" y="22" width="52" height="11" rx="2" stroke="currentColor" stroke-width="1.2"/><line x1="10" y1="12.5" x2="36" y2="12.5" stroke="currentColor" stroke-width="1.5"/><line x1="10" y1="27.5" x2="32" y2="27.5" stroke="currentColor" stroke-width="1.5"/>',
    table: '<rect x="5" y="6" width="54" height="28" rx="2" stroke="currentColor" stroke-width="1.3"/><line x1="5" y1="14" x2="59" y2="14" stroke="currentColor" stroke-width="1.2"/><line x1="5" y1="24" x2="59" y2="24" stroke="currentColor" stroke-width="1" opacity=".5"/><line x1="32" y1="6" x2="32" y2="34" stroke="currentColor" stroke-width="1" opacity=".4"/>',
    cards: '<rect x="10" y="5" width="44" height="30" rx="3" stroke="currentColor" stroke-width="1.2"/><rect x="15" y="10" width="34" height="8" rx="1.5" fill="currentColor" opacity=".14"/><rect x="15" y="22" width="34" height="8" rx="1.5" fill="currentColor" opacity=".14"/>',
    timeline: '<line x1="14" y1="8" x2="14" y2="32" stroke="currentColor" stroke-width="1.3"/><circle cx="14" cy="11" r="2.2" fill="currentColor"/><circle cx="14" cy="20" r="2.2" fill="currentColor"/><circle cx="14" cy="29" r="2.2" fill="currentColor"/><line x1="21" y1="11" x2="50" y2="11" stroke="currentColor" stroke-width="1.4"/><line x1="21" y1="20" x2="46" y2="20" stroke="currentColor" stroke-width="1.4"/><line x1="21" y1="29" x2="52" y2="29" stroke="currentColor" stroke-width="1.4"/>',
    profile: '<rect x="6" y="10" width="52" height="20" rx="2.5" stroke="currentColor" stroke-width="1.3"/><circle cx="15" cy="20" r="5" fill="currentColor" opacity=".2"/><line x1="24" y1="17.5" x2="40" y2="17.5" stroke="currentColor" stroke-width="1.8"/><line x1="24" y1="23" x2="46" y2="23" stroke="currentColor" stroke-width="1.2" opacity=".5"/>',
    pricing: '<rect x="6" y="6" width="24" height="28" rx="2" stroke="currentColor" stroke-width="1.2"/><rect x="34" y="6" width="24" height="28" rx="2" stroke="currentColor" stroke-width="1.8"/><rect x="38" y="25" width="16" height="5" rx="1" fill="currentColor"/>',
    form: '<rect x="14" y="5" width="36" height="30" rx="2.5" stroke="currentColor" stroke-width="1.3"/><line x1="20" y1="11" x2="32" y2="11" stroke="currentColor" stroke-width="2"/><rect x="20" y="16" width="24" height="5" rx="1" stroke="currentColor" stroke-width="1"/><rect x="20" y="25" width="24" height="6" rx="1.5" fill="currentColor"/>',
    settings: '<rect x="8" y="6" width="48" height="28" rx="2.5" stroke="currentColor" stroke-width="1.2"/><rect x="14" y="13" width="36" height="6" rx="1" stroke="currentColor" stroke-width="1"/><rect x="38" y="24" width="12" height="5" rx="1" fill="currentColor"/>',
    toggle: '<rect x="6" y="12" width="52" height="16" rx="2.5" stroke="currentColor" stroke-width="1.2"/><line x1="12" y1="18" x2="34" y2="18" stroke="currentColor" stroke-width="1.6"/><rect x="44" y="17" width="9" height="6" rx="3" fill="currentColor"/>',
    field: '<line x1="8" y1="13" x2="22" y2="13" stroke="currentColor" stroke-width="1.5"/><rect x="8" y="18" width="48" height="10" rx="2" stroke="currentColor" stroke-width="1.3"/>',
    tags: '<rect x="6" y="15" width="14" height="10" rx="5" fill="currentColor"/><rect x="24" y="15" width="16" height="10" rx="5" stroke="currentColor" stroke-width="1.2"/><rect x="44" y="15" width="14" height="10" rx="5" stroke="currentColor" stroke-width="1.2" stroke-dasharray="2 2"/>',
    dialog: '<rect x="12" y="9" width="40" height="22" rx="3" stroke="currentColor" stroke-width="1.4"/><line x1="18" y1="16" x2="36" y2="16" stroke="currentColor" stroke-width="1.8"/><rect x="36" y="22" width="11" height="5" rx="1.2" fill="currentColor"/>',
    empty: '<rect x="8" y="6" width="48" height="28" rx="2.5" stroke="currentColor" stroke-width="1.2" stroke-dasharray="3 2"/><circle cx="32" cy="16" r="4" stroke="currentColor" stroke-width="1.2"/><rect x="24" y="25" width="16" height="5" rx="1.5" fill="currentColor"/>',
    drawer: '<rect x="10" y="5" width="44" height="30" rx="2" stroke="currentColor" stroke-width="1.1" opacity=".4"/><rect x="32" y="5" width="22" height="30" rx="2" fill="currentColor" opacity=".12" stroke="currentColor" stroke-width="1.3"/><rect x="36" y="26" width="14" height="5" rx="1" fill="currentColor"/>',
    mobileHeader: '<rect x="12" y="13" width="40" height="14" rx="2" stroke="currentColor" stroke-width="1.3"/><line x1="16" y1="20" x2="21" y2="20" stroke="currentColor" stroke-width="1.4"/><line x1="25" y1="20" x2="39" y2="20" stroke="currentColor" stroke-width="2"/>',
    mobileTabBar: '<rect x="10" y="13" width="44" height="14" rx="2.5" stroke="currentColor" stroke-width="1.3"/><circle cx="19" cy="20" r="2.2" fill="currentColor"/><circle cx="32" cy="20" r="2" stroke="currentColor" stroke-width="1.1"/><circle cx="45" cy="20" r="2" stroke="currentColor" stroke-width="1.1"/>'
  };
  return '<svg viewBox="0 0 64 40" fill="none" aria-hidden="true">' + (specs[preview] ?? specs.cards) + '</svg>';
}

export function insertPattern(pattern, surface, makeId) {
  const p = paletteFor(surface);
  const containerId = makeId();
  const scale = surface.layout === 'free'
    ? Math.min(1, (surface.canvas.width - 20) / pattern.width, (surface.canvas.height - 20) / pattern.height) : 1;
  const resizeFrame = bounds => Object.fromEntries(Object.entries(bounds).map(([key, value]) =>
    [key, Math.round(value * scale)]));
  const width = Math.round(pattern.width * scale);
  const height = Math.round(pattern.height * scale);
  const resolvedStyle = typeof pattern.style === 'function' ? pattern.style(p) : pattern.style;
  const children = typeof pattern.build === 'function' ? pattern.build(p) : (pattern.children ?? []);
  const operations = [{
    op: 'component.add', surfaceId: surface.id, id: containerId, kind: 'group', name: pattern.label,
    frame: frame(Math.max(0, Math.round((surface.canvas.width - width) / 2)),
      Math.max(0, Math.round((surface.canvas.height - height) / 2)), width, height),
    ...(pattern.autoLayout ? { autoLayout: pattern.autoLayout } : {}),
    style: resolvedStyle ?? { ...boxStyle(p), 'border-radius': '16px', 'box-shadow': p.shadow }
  }];

  function emitChildren(nodes, parentId, scaleSelf) {
    for (const { close, children: nested, ...design } of nodes) {
      const id = makeId();
      operations.push({
        op: 'component.add', surfaceId: surface.id, id, parentId, ...design,
        frame: scaleSelf ? resizeFrame(design.frame) : design.frame
      });
      if (close && surface.kind === 'overlay') {
        operations.push({ op: 'action.set', componentId: id, kind: 'closeOverlay', targetId: null });
      }
      if (nested?.length) emitChildren(nested, id, false);
    }
  }
  emitChildren(children, containerId, !pattern.autoLayout);
  return { operations, containerId };
}
